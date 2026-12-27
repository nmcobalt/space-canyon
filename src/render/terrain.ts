import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshLambertMaterial,
  type Object3D,
  Quaternion,
  type ShaderMaterial,
  Vector3,
} from "three";
import { FLOOR, WALL, type Canyon, type Cover } from "../core/canyon";
import { LID_COLS, roofOver, shadeOf, type Lid } from "../core/lid";
import { ROW, SEGMENT } from "../core/course";
import { clamp, hash, hash01, lerp, rng } from "../core/noise";
import type { World } from "../core/world";
import { LIGHT } from "../device";
import { tunnelMeshes } from "./tunnel";
import { drawCamp, drawCrystal, drawLamps, drawPipeline, drawReeds, sandFall } from "./camp";
import { CRYSTALS } from "./planet";
import { LIGHTS, lights, RIVER, rockGeometry } from "./rock";
import { Works } from "./works";

/** Rows in one piece of terrain, and how many pieces stand ahead and behind. */
export const ROWS = 35;
export const LENGTH = ROWS * ROW;
/** A phone sees less far: the haze is thick there anyway. */
const AHEAD = LIGHT ? 7 : 11;
/** So many columns at the outer edges of the plain are not drawn on a phone. */
const BARE = LIGHT ? 3 : 0;
const BEHIND = 2;
/** Around the core, and for somebody who has turned round, more of it stays. */
const BEHIND_AT_CORE = 7;
export const VIEW_AHEAD = AHEAD * LENGTH;
export const VIEW_BEHIND = (BEHIND_AT_CORE + 1) * LENGTH;

/** Hands the shader the place of every point in the world. */
export const WORLD_VERTEX = /* glsl */ `#include <project_vertex>
        vec4 wp4 = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          wp4 = instanceMatrix * wp4;
        #endif
        vWp = (modelMatrix * wp4).xyz;`;

/** Far things melt into exactly the sky behind them. `thick` is how dense the haze is here. */
export const HAZE = (thick: string): string => /* glsl */ `#include <opaque_fragment>
        vec3 ray = vWp - cameraPosition;
        float far = length(ray);
        ray /= far;
        vec3 haze = skyColor(normalize(vec3(ray.x, max(ray.y, 0.03), ray.z)));
        float t = far * (${thick}) / uHaze;
        gl_FragColor.rgb = mix(gl_FragColor.rgb, haze, 1.0 - exp(-t * t * 0.85 - t * 0.28));`;

const grids = new Map<number, BufferAttribute>();
/** The triangles between the points of the rows, the same for every piece of one course. */
const gridIndex = (cols: number): BufferAttribute => {
  const known = grids.get(cols);
  if (known) return known;
  const idx = new Uint16Array(ROWS * (cols - 1 - 2 * BARE) * 6);
  let n = 0;
  for (let r = 0; r < ROWS; r++)
    for (let c = BARE; c < cols - 1 - BARE; c++) {
      const a = r * cols + c;
      const b = a + cols;
      // Alternate the cut so that the facets do not all lean the same way.
      const quad = (r + c) % 2 ? [a, a + 1, b, a + 1, b + 1, b] : [a, a + 1, b + 1, a, b + 1, b];
      for (const q of quad) idx[n++] = q;
    }
  const index = new BufferAttribute(idx, 1);
  grids.set(cols, index);
  return index;
};

const OUT = new Vector3();
const INK = new Color();
const M = new Matrix4();
const Q = new Quaternion();
const P = new Vector3();
const S = new Vector3();
const AXIS = new Vector3();
/** A lump of rock with corners, more block than ball. */
const chunk = (() => {
  const g = new IcosahedronGeometry(1, 0);
  const p = g.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const at = P.fromBufferAttribute(p, i);
    // Every corner comes several times: what it does depends on where it is.
    const k = 0.78 + 0.42 * hash01(Math.round(at.x * 50), Math.round(at.y * 50), Math.round(at.z * 50));
    p.setXYZ(i, Math.max(-0.8, Math.min(0.8, at.x * k * 1.15)), at.y * k, Math.max(-0.75, Math.min(0.75, at.z * k * 1.15)));
  }
  g.computeVertexNormals();
  return g;
})();

/** A plate with uneven sides, its top one metre above the water and its foot below. */
const floe = (() => {
  const pos: number[] = [];
  const at = (n: number, r: number): [number, number] => {
    const k = r * (0.78 + 0.4 * hash01(5, n % 7));
    const a = ((n % 7) / 7 + 0.05 * hash01(6, n % 7)) * Math.PI * 2;
    return [Math.cos(a) * k, Math.sin(a) * k];
  };
  for (let n = 0; n < 7; n++) {
    const [a, b, c, d] = [at(n, 1), at(n + 1, 1), at(n, 1.07), at(n + 1, 1.07)];
    pos.push(0, 1, 0, b[0], 1, b[1], a[0], 1, a[1]);
    pos.push(a[0], 1, a[1], b[0], 1, b[1], d[0], -1, d[1], a[0], 1, a[1], d[0], -1, d[1], c[0], -1, c[1]);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.computeVertexNormals();
  return g;
})();

/** Keeps the course standing around the ship. What stands in it is up to each kind of course. */
export abstract class Terrain {
  readonly group = new Group();
  private pieces = new Map<number, Group>();
  private stretches = new Map<number, Object3D>();

  constructor(
    protected world: World,
    protected material: MeshLambertMaterial,
  ) {}

  /** Small things that only rush past, for piece `k`. */
  protected abstract detail(k: number): Object3D[];
  /** What stands in stretch `k` and can be hit. */
  protected abstract stretch(k: number): Object3D;
  /** Cuts the mouths of the tunnels out of the walls. */
  private dress(g: BufferGeometry, z0: number): void {
    const near = this.world.tunnels.filter((t) => t.near(-z0, LENGTH + 20));
    const pos = g.getAttribute("position");
    const cave = new Float32Array(pos.count).fill(-1);
    const n = { x: 0, y: 0, z: 0 };
    if (near.length) for (let i = 0; i < pos.count; i++) cave[i] = Math.max(-60, ...near.map((t) => t.air(pos.getX(i), pos.getY(i), pos.getZ(i) + z0, n)));
    g.setAttribute("cave", new BufferAttribute(cave, 1));
  }

  /** What else the material wants to know about each point of piece `k`. */
  protected trace(_k: number, _g: BufferGeometry): void {}

  /** The tunnels that belong to stretch `k`, for a group that stands at `z0`. */
  protected tubes(k: number, z0: number): Object3D[] {
    return this.world.tunnels.filter((t) => t.k === k).flatMap((t) => tunnelMeshes(t, this.world, this.material, z0));
  }

  /** Whether something of this size would stand in a tunnel or its mouth. */
  protected inTunnel(x: number, y: number, z: number, size: number): boolean {
    return this.world.tunnels.some((t) => t.near(-z, size) && t.air(x, y, z, OUT) > -size);
  }

  /** What makes the guns before the beginning look at home there: their blocks in the ground, or the rafts they hang on. */
  protected posts(works: Works, k: number): void {
    for (const { base: b, raft } of this.world.gate) {
      if (Math.floor(-b.z / SEGMENT) !== k) continue;
      works.at(b.x, b.y, b.z + k * SEGMENT, b.yaw, () => {
        if (!raft) {
          works.box(0, 0, 0, b.hx, b.hy, b.hz, "#7d766e", 0, 0, 0.82);
          works.box(0, b.hy * 0.4, 0, b.hx * 0.94, 0.25, b.hz * 0.94, "#c98a34");
        } else {
          works.box(0, 0, 0, b.hx, b.hy, b.hz, "#59616b", 0, 0, 0.86);
          for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
            works.pipe([[x * b.hx * 0.95, 0.5, z * b.hz * 0.95], [x * b.hx * 0.95, -1.5, z * b.hz * 0.95]], [0.9, 1.25], "#3a4149", 8);
            works.pipe([[x * b.hx * 0.95, -1.5, z * b.hz * 0.95], [x * b.hx * 0.95, -3.6, z * b.hz * 0.95]], [0.9, 0.1], "#7fd0ff", 8, 3);
          }
        }
        works.box(b.hx * 0.7, b.hy + 0.5, b.hz * 0.7, 0.35, 0.5, 0.35, "#ff3a20", 6, 0.3);
      });
    }
  }

  /** What moves or blinks. `d` is how far the player is. */
  animate(_time: number, _d = 0, _home = false): void {}

  /** Called when there is nothing to build: do a bit of the work for piece `k`, which comes next. */
  protected prepare(_k: number): void {}

  /** Called for every piece that stands: piece `k`, and how many pieces it is away from the player. */
  protected thin(_piece: Group, _away: number): void {}

  private drop(o: Object3D): void {
    this.group.remove(o);
    o.traverse((m) => {
      if (m instanceof InstancedMesh) {
        m.dispose();
        if (m.userData.own) m.geometry.dispose();
      } else if (m instanceof Mesh) m.geometry.dispose();
    });
  }

  /** Call every frame. Builds at most `budget` pieces, nearest first. */
  update(d: number, budget = 1, back = false): void {
    const at = Math.floor(d / LENGTH);
    // At its beginning one looks out into the open.
    const behind = back || d < 700 || d > this.world.course.length - 700 ? BEHIND_AT_CORE : BEHIND;
    for (let k = at - behind; k <= at + AHEAD && budget > 0; k++) {
      if (this.pieces.has(k) || (k + 1) * LENGTH <= this.world.course.back) continue;
      const g = this.build(k);
      this.pieces.set(k, g);
      this.group.add(g);
      budget--;
    }
    if (budget > 0) this.prepare(at + AHEAD + 1);
    for (const [k, g] of this.pieces) {
      if (k >= at - behind - 1 && k <= at + AHEAD + 1) {
        this.thin(g, Math.max(Math.abs(d / LENGTH - k - 0.5) - 0.5, 0));
        continue;
      }
      this.drop(g);
      this.pieces.delete(k);
    }
    const s0 = Math.floor((d - behind * LENGTH) / SEGMENT);
    const s1 = Math.floor((d + VIEW_AHEAD) / SEGMENT);
    for (let k = s0; k <= s1; k++) {
      if (this.stretches.has(k)) continue;
      const o = this.stretch(k);
      this.stretches.set(k, o);
      this.group.add(o);
    }
    for (const [k, o] of this.stretches) {
      if (k >= s0 - 1 && k <= s1 + 1) continue;
      this.drop(o);
      this.stretches.delete(k);
    }
  }

  dispose(): void {
    this.update(-1e7, 0);
  }

  private build(k: number): Group {
    const { course } = this.world;
    const { cols } = course;
    const z0 = -k * LENGTH;
    const pos = new Float32Array((ROWS + 1) * cols * 3);
    let n = 0;
    for (let r = 0; r <= ROWS; r++) {
      // Where the ground ends, so does the mesh.
      const i = Math.max(k * ROWS + r, course.back / ROW);
      const row = course.row(i);
      for (let c = 0; c < cols; c++) {
        pos[n++] = row.x[c]!;
        pos[n++] = row.y[c]!;
        pos[n++] = (k * ROWS - i) * ROW;
      }
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(pos, 3));
    g.setIndex(gridIndex(cols));
    g.computeVertexNormals();
    this.dress(g, z0);
    this.trace(k, g);
    const mesh = new Mesh(g, this.material);
    mesh.castShadow = mesh.receiveShadow = true;
    const piece = new Group();
    piece.position.z = z0;
    piece.add(mesh, ...this.detail(k));
    return piece;
  }
}

export class RockTerrain extends Terrain {
  private get canyon(): Canyon {
    return this.world.course as Canyon;
  }

  protected override trace(k: number, g: BufferGeometry): void {
    const course = this.canyon;
    const { material } = course;
    const { cols } = course;
    const trace = new Float32Array((ROWS + 1) * cols * 3);
    const inner = (cols - 1) / 2;
    for (let r = 0; r <= ROWS; r++) {
      const { x, y } = course.row(k * ROWS + r);
      const d = (k * ROWS + r) * ROW;
      const stretch = Math.hypot(1, course.slope(d));
      // The river, or all of the sea between the walls.
      const { half, off } = material === "ice" ? { half: course.halfWidth(d), off: 0 } : course.river(d);
      const mid = course.centre(d) + off * stretch;
      const shade = shadeOf(this.covers, d);
      for (let c = 0; c < cols; c++) {
        const [a, b] = [Math.max(0, c - 1), Math.min(cols - 1, c + 1)];
        const [ex, ey] = [x[b]! - x[a]!, y[b]! - y[a]!];
        // How far the middle between its neighbours lies out in the air.
        const deep = ((x[a]! + x[b]!) / 2 - x[c]!) * -ey + ((y[a]! + y[b]!) / 2 - y[c]!) * ex;
        trace.set([material === "moon" ? 0 : RIVER + (x[c]! - mid) / (half * stretch), clamp((deep / (ex * ex + ey * ey || 1)) * 3.4, 0, 1), shade && Math.abs(c - inner) <= FLOOR + WALL && y[c]! < course.floor(d) + roofOver(course, d, x[c]!) + 6 ? shade : 0], (r * cols + c) * 3);
      }
    }
    g.setAttribute("trace", new BufferAttribute(trace, 3));
  }

  private covers: Cover[];

  /** Tells the points of rocks under a roof that they stand in the dark. */
  private dim(g: BufferGeometry, z0: number): BufferGeometry {
    const pos = g.getAttribute("position");
    const trace = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) trace[i * 3 + 2] = shadeOf(this.covers, -pos.getZ(i) - z0);
    g.setAttribute("trace", new BufferAttribute(trace, 3));
    return g;
  }

  /** The part of a roof that lies over stretch `k`: seen from below, from above, and from both ends. */
  private lid(lid: Lid, k: number): Mesh | undefined {
    const [from, to] = [Math.max(lid.first, (k * SEGMENT) / ROW), Math.min(lid.last, ((k + 1) * SEGMENT) / ROW)];
    if (from >= to) return undefined;
    const pos: number[] = [];
    const trace: number[] = [];
    const index: number[] = [];
    for (let i = from; i <= to; i++) {
      const { x, y } = lid.row(i);
      const shade = shadeOf(this.covers, i * ROW);
      for (let c = 0; c < LID_COLS; c++) {
        pos.push(x[c]!, y[c]!, k * SEGMENT - i * ROW);
        trace.push(0, 0, c < LID_COLS / 2 - 1 || c === LID_COLS - 1 ? shade : 0);
        if (i === from || c === LID_COLS - 1) continue;
        const a = (i - from - 1) * LID_COLS + c;
        const b = a + LID_COLS;
        index.push(...((i + c) % 2 ? [a, a + 1, b, a + 1, b + 1, b] : [a, a + 1, b + 1, a, b + 1, b]));
      }
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute("trace", new BufferAttribute(new Float32Array(trace), 3));
    g.setAttribute("cave", new BufferAttribute(new Float32Array(pos.length / 3).fill(-1), 1));
    g.setIndex(index);
    g.computeVertexNormals();
    const mesh = new Mesh(g, this.material);
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  }

  constructor(
    world: World,
    material: MeshLambertMaterial,
    private works: MeshLambertMaterial,
    private sand: ShaderMaterial,
  ) {
    super(world, material);
    this.covers = this.canyon.covers;
    const [a, b] = this.covers;
    lights.uCover.value.set(a?.from ?? 1e6, a?.to ?? 1e6, b?.from ?? 1e6, b?.to ?? 1e6);
  }

  /** On a phone the small things come up when they are near. */
  protected override thin(piece: Group, away: number): void {
    if (LIGHT) piece.children.forEach((o, i) => (o.visible = !i || away < 2.5));
  }

  protected stretch(k: number): Object3D {
    const { world, material } = this;
    const course = this.canyon;
    const ice = course.material === "ice";
    const cave = course.material === "cave";
    const dripped = cave || course.material === "desert";
    const z0 = -k * SEGMENT;
    const all = new Group();
    all.position.z = z0;
    const { rocks, rim, camp, crystals } = world.partsIn(k);
    const under = course.segment(k) === "cover";
    for (const lid of world.lids) {
      const mesh = this.lid(lid, k);
      if (mesh) all.add(mesh);
    }
    const solid = (g: BufferGeometry): void => {
      const mesh = new Mesh(under ? this.dim(g, z0) : g, material);
      mesh.castShadow = mesh.receiveShadow = true;
      all.add(mesh);
    };
    if (rocks.length) solid(ice ? rockGeometry(rocks, hash(world.seed, k, 5), z0, 7, 9, false) : rockGeometry(rocks, hash(world.seed, k, 5), z0, 11, 3.4, dripped));
    if (rim.length) solid(ice ? rockGeometry(rim, hash(world.seed, k, 6), z0, 6, 9, false) : rockGeometry(rim, hash(world.seed, k, 6), z0, course.material === "cave" ? 6 : 8, 4.4, dripped));
    for (const o of this.tubes(k, z0)) all.add(o);

    // Chunks that broke off, around the foot of everything that stands on the ground.
    const rand = rng(hash(world.seed, k, 78));
    const feet = rocks.flatMap((r) => [r[0]!, ...(r.length > 4 ? [{ ax: r.at(-1)!.bx, ay: r.at(-1)!.by, az: r.at(-1)!.bz, ar: r.at(-1)!.br }] : [])]);
    if (feet.length) {
      const EACH = 14;
      const chunks = new InstancedMesh(chunk, material, feet.length * EACH);
      feet.forEach((f, i) => {
        for (let n = 0; n < EACH; n++) {
          const a = rand() * Math.PI * 2;
          const far = f.ar * lerp(0.95, 1.9, rand() ** 1.6);
          const [x, z] = [f.ax + Math.cos(a) * far, f.az + Math.sin(a) * far];
          const size = lerp(0.5, 2.1, rand() ** 2);
          this.lay(chunks, i * EACH + n, x, course.ground(x, course.floor(-z) + 30, z), z - z0, size, rand);
        }
      });
      chunks.castShadow = chunks.receiveShadow = true;
      all.add(chunks);
    }

    const kind = course.segment(k);
    const free = (x: number, y: number, z: number): boolean => !this.inTunnel(x, y, z, 7);
    const works = new Works();
    this.posts(works, k);
    for (const c of crystals) drawCrystal(works, c, z0);
    for (const thing of camp) drawCamp(works, thing, z0, world.seed);
    if (kind === "slot" || (under && !ice)) drawLamps(works, course, k, z0, free);
    // The pipeline comes up for a few stretches, then runs under the sand.
    else if (!ice && !cave && k >= 0 && k < course.last - 1 && hash01(world.seed + 86, k >> 1) < 0.55) drawPipeline(works, course, k, z0, world.seed, free);
    if (!works.empty) all.add(works.mesh(this.works));

    if (course.material !== "moon" && !cave && kind !== "slot" && !under && k >= 0 && k < course.last - 1 && rand() < 0.6) {
      const d = (k + lerp(0.1, 0.85, rand())) * SEGMENT;
      const side = rand() < 0.5 ? -1 : 1;
      const p = course.perch(d, side, FLOOR + 3);
      if (free(p.x, p.y, -p.d)) all.add(sandFall(course, d, side, 1 + Math.floor(rand() * 2), z0, this.sand));
    }
    return all;
  }

  /** In a cave: hands the rock the crystals that are near enough to light it. */
  override animate(time: number, d = 0, home = false): void {
    if (this.canyon.material !== "cave" && !this.covers.some((c) => d > c.from - 1000 && d < c.to + 100)) return;
    let i = 0;
    // The core lights up its hall as long as it stands.
    const { core, course } = this.world;
    if (course.sealed && core.alive && d > course.length - 1500) {
      lights.uLight.value[i]!.set(core.pos.x, core.pos.y + 30, core.pos.z, 46 * clamp((d - course.length + 1500) / 300, 0, 1));
      lights.uTint.value[i++]!.set(0.55, 0.8, 1);
    }
    const behind = d > course.length - 700 ? 500 : 90;
    const way = home ? -1 : 1;
    const [first, end] = home ? [d + behind, d - 900] : [d - behind, d + 900];
    for (let k = Math.floor(first / SEGMENT); i < LIGHTS && (k - Math.floor(end / SEGMENT)) * way <= 0; k += way) {
      if (k < 0 || k > this.canyon.last + 1) continue;
      for (const c of [...this.world.partsIn(k).crystals].sort((a, b) => (b.z - a.z) * way)) {
        const ahead = (-c.z - d) * way;
        if (ahead < -behind || i >= LIGHTS) continue;
        // The farthest ones fade in, or their light would jump on.
        const fade = clamp((ahead + behind) / 40, 0, 1) * clamp((880 - ahead) / 200, 0, 1);
        const beat = 0.9 + 0.1 * Math.sin(time * 1.3 + c.x);
        lights.uLight.value[i]!.set(c.x + c.up.x * c.size, c.y + c.up.y * c.size, c.z + c.up.z * c.size, fade * beat * c.size * 1.5);
        INK.set(CRYSTALS[c.hue]!);
        lights.uTint.value[i++]!.set(INK.r, INK.g, INK.b);
      }
    }
    for (; i < LIGHTS; i++) lights.uLight.value[i]!.w = 0;
  }

  private lay(to: InstancedMesh, i: number, x: number, y: number, z: number, size: number, rand: () => number): void {
    S.set(size * (0.8 + rand() * 0.7), size * (0.55 + rand() * 0.6), size * (0.8 + rand() * 0.7));
    Q.setFromAxisAngle(AXIS.set(rand() - 0.5, 1, rand() - 0.5).normalize(), rand() * 6.3);
    to.setMatrixAt(i, M.compose(P.set(x, y, z), Q, S));
  }

  /** Flat pieces of ice that drift on the sea, small ones around the big ones. */
  private floes(k: number, rand: () => number): Object3D {
    const course = this.canyon;
    const mesh = new InstancedMesh(floe, this.material, 74);
    let [bx, bd, big] = [0, 0, 0];
    for (let i = 0; i < mesh.count; i++) {
      const lead = i % 7 === 0;
      const size = lead ? lerp(3.4, 8.5, rand() ** 1.5) : lerp(0.7, 2.6, rand() ** 1.6);
      let d = (k + rand()) * LENGTH;
      let x = (rand() * 2 - 1) * 0.92;
      if (lead) [bx, bd, big] = [x, d, size];
      else {
        const a = rand() * Math.PI * 2;
        const far = big + size + rand() ** 2 * 12;
        d = clamp(bd + Math.cos(a) * far, k * LENGTH, (k + 1) * LENGTH);
        x = clamp(bx + (Math.sin(a) * far) / course.halfWidth(d), -0.96, 0.96);
      }
      const at = course.centre(d) + x * course.halfWidth(d) * Math.hypot(1, course.slope(d));
      Q.setFromAxisAngle(AXIS.set(0, 1, 0), rand() * 6.3);
      S.set(size * (0.8 + rand() * 0.5), 0.35 + size * 0.07, size * (0.8 + rand() * 0.5));
      mesh.setMatrixAt(i, M.compose(P.set(at, course.floor(d), k * LENGTH - d), Q, S));
    }
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  }

  protected detail(k: number): Object3D[] {
    const { seed } = this.world;
    const course = this.canyon;
    const { material } = course;
    // Loose stones on the floor and the ledges, most of them where the wall meets the ground: only there to rush past.
    const rand = rng(hash(seed, k, 77));
    const stones = new InstancedMesh(chunk, this.material, 250);
    const mid = (course.cols - 1) / 2;
    // They lie in heaps.
    const heaps = Array.from({ length: 7 }, () => ({ r: rand() * ROWS, s: rand() < 0.5 ? -1 : 1 }));
    for (let i = 0; i < stones.count; i++) {
      const what = rand();
      let r = Math.floor(rand() * ROWS);
      let c = mid - FLOOR + Math.floor(rand() * FLOOR * 2);
      let size = 0.35 + rand() ** 3 * 1.9;
      if (what < 0.45) {
        const heap = heaps[i % heaps.length]!;
        const off = (rand() + rand() - 1) * 4.5;
        r = clamp(Math.floor(heap.r + off), 0, ROWS - 1);
        c = heap.s > 0 ? mid + FLOOR - 1 : mid - FLOOR;
        size = 0.4 + rand() ** 2 * 2.2 * (1 - Math.abs(off) / 6);
      } else if (what < 0.72) {
        // On one of the ledges.
        const n = FLOOR + 5 * (1 + Math.floor(rand() * 4));
        c = rand() < 0.5 ? mid - n : mid + n - 1;
      }
      // On the sea there are floes instead.
      if (material === "ice" && c >= mid - FLOOR && c < mid + FLOOR) size = 0;
      const row = course.row(k * ROWS + r);
      const t = rand();
      const [x, y, z] = [row.x[c]! + (row.x[c + 1]! - row.x[c]!) * t, row.y[c]! + (row.y[c + 1]! - row.y[c]!) * t, -r * ROW];
      // Not in the air where a tunnel opens.
      this.lay(stones, i, x, y, z, this.inTunnel(x, y, z - k * LENGTH, size) ? 0 : size, rand);
    }
    stones.receiveShadow = true;
    const out: Object3D[] = [stones];
    if (material === "ice") out.push(this.floes(k, rand));
    if (material === "desert") {
      const reeds = new Works();
      drawReeds(reeds, course, k * LENGTH, LENGTH, (x, y, z) => !this.inTunnel(x, y, z, 1));
      if (!reeds.empty) {
        const mesh = reeds.mesh(this.works);
        mesh.castShadow = false;
        out.push(mesh);
      }
    }
    return out;
  }
}

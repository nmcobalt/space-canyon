import {
  AdditiveBlending,
  BackSide,
  BufferAttribute,
  BufferGeometry,
  Data3DTexture,
  DirectionalLight,
  DoubleSide,
  Group,
  HemisphereLight,
  LinearFilter,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PointLight,
  RedFormat,
  ShaderMaterial,
  SphereGeometry,
  Color,
  Quaternion,
  Vector3,
  type Material,
} from "three";
import { clamp, ease } from "../core/noise";
import type { Craft } from "../core/flight";
import type { Hunt } from "../core/hunt";
import type { Rwr } from "../core/rwr";
import type { ShipId } from "../core/data";
import { buildCabin, CABINS } from "./cabins";
import { LAMPS, type Kit, type LampKind, type Limb, type Reading } from "./kit";
import { Labels } from "./labels";
import { NOISE_GLSL, SKY_GLSL, type Look, type LookUniforms } from "./planet";
import { LIGHT } from "../device";
import { Screens, SPLIT, type Shown } from "./screens";

/** The box around the cockpit in which it is known what is solid, in cells of 3.5 cm: for the shade in the corners. */
const CELL = 0.035;
const LOW = new Vector3(-2, -1.6, -1.9);
const NX = 114;
const NY = 88;
const NZ = 86;

/** How solid the surroundings of every cell are, softened. */
const crowd = (parts: BufferGeometry[]): Uint8Array<ArrayBuffer> => {
  let from = new Float32Array(NX * NY * NZ);
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
  for (const g of parts) {
    const p = g.getAttribute("position");
    for (let i = 0; i < p.count; i += 3) {
      a.fromBufferAttribute(p, i).sub(LOW).divideScalar(CELL);
      b.fromBufferAttribute(p, i + 1).sub(LOW).divideScalar(CELL);
      c.fromBufferAttribute(p, i + 2).sub(LOW).divideScalar(CELL);
      const n = Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) * 1.6));
      for (let u = 0; u <= n; u++)
        for (let v = 0; v <= n - u; v++) {
          const [s, t] = [u / n, v / n];
          const x = Math.floor(a.x + (b.x - a.x) * s + (c.x - a.x) * t);
          const y = Math.floor(a.y + (b.y - a.y) * s + (c.y - a.y) * t);
          const z = Math.floor(a.z + (b.z - a.z) * s + (c.z - a.z) * t);
          if (x >= 0 && y >= 0 && z >= 0 && x < NX && y < NY && z < NZ) from[x + NX * (y + NY * z)] = 1;
        }
    }
  }
  // Softened along each axis in turn, twice.
  for (const step of [1, NX, NX * NY, 1, NX, NX * NY]) {
    const to = new Float32Array(from.length);
    for (let i = step; i < from.length - step; i++) to[i] = (from[i - step]! + from[i]! * 2 + from[i + step]!) / 4;
    from = to;
  }
  return Uint8Array.from(from, (v) => Math.min(255, v * 255));
};

/** What it takes to know how the ship is doing. */
export interface Mood {
  f: Craft;
  hunt: Pick<Hunt, "lock">;
  rwr: Pick<Rwr, "contacts" | "threat">;
  /** In a canyon: who is about. */
  fight?: Shown["fight"];
  /** 0 .. 1: above the edge or flying back. */
  back: number;
  /** In a tunnel. */
  inside: boolean;
  /** 0 .. 1: how much of the sun reaches the ship. */
  sun: number;
}

interface Hand {
  mesh: Mesh;
  reading: Reading;
  now: number;
}

/** The inside of the cockpit: what `cabins.ts` built, its light, and everything in it that moves or burns. */
export class Interior {
  readonly group = new Group();
  readonly lights = new Group();
  /**
   * The same solid pieces for the scene of the world, seen by nobody: they stand in front of everything there, so that
   * no light is worked out for rock behind the dash.
   */
  readonly mask = new Mesh(
    new BufferGeometry(),
    new ShaderMaterial({
      colorWrite: false,
      side: DoubleSide,
      vertexShader: "void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = -gl_Position.w; }",
      fragmentShader: "void main() { gl_FragColor = vec4(0.0); }",
    }),
  );
  /** Only the depth, drawn first: after that each pixel of the cabin is lit once, however many pieces lie behind it. */
  private readonly first = new MeshBasicMaterial({ colorWrite: false, side: DoubleSide });
  private readonly screens = new Screens();
  private readonly sun = new DirectionalLight("#fff", 4);
  private readonly fill = new HemisphereLight("#fff", "#888", 1.5);
  /** Light from the screens and the edge of the dash, and what flashes: the own guns, hits, alarms. */
  private readonly glow = new PointLight("#7dffe0", 0.5, 2.4, 1.6);
  private readonly flash = new PointLight("#fff", 0, 4, 1.4);
  private readonly solid: MeshStandardMaterial;
  private readonly moving: MeshStandardMaterial;
  private readonly printed: MeshStandardMaterial;
  private readonly lamp: ShaderMaterial;
  private readonly page: ShaderMaterial;
  private readonly glass: ShaderMaterial;
  private readonly pointer = new MeshBasicMaterial({ color: new Color("#ff8a3c").multiplyScalar(1.5) });
  private readonly occ = { value: null as Data3DTexture | null };
  private readonly burn = LAMPS.map(() => 0);
  private readonly pane: Mesh;
  private labels?: Labels;
  private built: BufferGeometry[] = [];
  /** Where each point is in a window of 16:9, and which way it looks. */
  private rest = new Map<BufferGeometry, { pos: Float32Array; normal: Float32Array }>();
  private places: { o: Group; at: Vector3; spot: number }[] = [];
  private spots: Kit["spots"] = [];
  private hands: Hand[] = [];
  private limbs = new Map<Limb, Group>();
  private ship = "";
  private wide = 0;
  private wanted = 0;
  private still = 0;
  private alarm = 0;
  private struck = 0;
  private fired = 0;
  private bolts = 0;
  private swing = { x: 0, z: 0, vx: 0, vz: 0 };
  private push = 0;
  private v = new Vector3();
  private q = new Quaternion();

  constructor(look: LookUniforms) {
    this.solid = this.surface(look, true);
    this.moving = this.surface(look, false);
    this.printed = new MeshStandardMaterial({ transparent: true, depthWrite: false, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, emissive: "#ffffff", emissiveIntensity: 0.1 });
    this.lamp = new ShaderMaterial({
      uniforms: { uBurn: { value: this.burn }, uTime: { value: 0 } },
      side: DoubleSide,
      vertexShader: /* glsl */ `
        attribute vec4 fin;
        uniform float uBurn[${LAMPS.length}], uTime;
        varying vec3 vC;
        void main() {
          float on = uBurn[int(fin.z + 0.5)];
          if (fin.z > 0.5 && fin.z < 1.5) on *= step(0.35, fract(uTime * (0.5 + fin.x * 0.7) + fin.x * 7.0));
          vC = color * (0.05 + 0.95 * on);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: "varying vec3 vC; void main() { gl_FragColor = vec4(vC, 1.0); }",
      vertexColors: true,
    });
    this.page = new ShaderMaterial({
      uniforms: { map: { value: this.screens.texture }, uOn: { value: 1 } },
      side: DoubleSide,
      vertexShader: "varying vec2 vUv; varying vec3 vN, vE; void main() { vUv = uv; vec4 p = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vE = -p.xyz; gl_Position = projectionMatrix * p; }",
      fragmentShader: /* glsl */ `
        uniform sampler2D map; uniform float uOn; varying vec2 vUv; varying vec3 vN, vE;
        void main() {
          vec3 c = pow(texture2D(map, vUv).rgb, vec3(2.2));
          float cut = ${SPLIT.toFixed(5)};
          vec2 e = abs(vec2(vUv.x < cut ? vUv.x / cut : (vUv.x - cut) / (1.0 - cut), vUv.y) - 0.5) * 2.0;
          // Lines of the tube, seen only from close by, and dark corners.
          float row = vUv.y * 240.0;
          c *= 1.0 - 0.22 * step(0.5, fract(row)) * (1.0 - smoothstep(0.3, 0.8, fwidth(row)));
          c *= 1.0 - 0.3 * pow(max(e.x, e.y), 14.0);
          float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vE))), 3.0);
          gl_FragColor = vec4(c * 1.5 * uOn + vec3(0.012, 0.02, 0.024) + rim * 0.12, 1.0);
        }`,
    });
    // The windows: nothing to see, until the sun stands in them and finds every scratch.
    this.glass = new ShaderMaterial({
      uniforms: { uTo: { value: new Vector3(0, 0, -1) }, uStar: look.uStar, uSunny: { value: 1 } },
      side: BackSide,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      vertexShader: "varying vec3 vP; void main() { vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: /* glsl */ `
        varying vec3 vP;
        uniform vec3 uTo, uStar; uniform float uSunny;
        ${NOISE_GLSL}
        // Short scratches, one in each cell. One shines only where it runs around the sun.
        float scratches(vec2 p, vec2 to, float salt) {
          vec2 cell = floor(p), q = fract(p) - 0.5;
          float a = hash31(vec3(cell, salt)) * 3.1416;
          vec2 along = vec2(cos(a), sin(a));
          q += (vec2(hash31(vec3(cell, salt + 1.0)), hash31(vec3(cell, salt + 2.0))) - 0.5) * 0.5;
          float off = abs(q.x * along.y - q.y * along.x), far = abs(dot(q, along));
          float px = fwidth(p.x) + fwidth(p.y);
          float line = (1.0 - smoothstep(0.0, px * 0.8, off)) * (1.0 - smoothstep(0.18, 0.34, far));
          return line * pow(1.0 - abs(dot(along, to)), 5.0);
        }
        void main() {
          vec3 d = normalize(vP);
          float s = dot(d, uTo);
          if (s < 0.3 || uSunny < 0.02) discard;
          // The same window whichever way the sun moves: the scratches are fixed to the glass.
          vec3 g = abs(d.x) > abs(d.z) ? vec3(d.yz / abs(d.x), 0.0) : vec3(d.xy / abs(d.z), 1.0);
          vec2 way = normalize(abs(d.x) > abs(d.z) ? uTo.yz / max(0.2, abs(uTo.x)) - g.xy : uTo.xy / max(0.2, abs(uTo.z)) - g.xy + 1e-5);
          float mark = scratches(g.xy * 9.0, way, g.z) + scratches(g.xy * 15.0 + 7.3, way, g.z + 5.0) * 0.7 + scratches(g.xy * 23.0 + 3.1, way, g.z + 9.0) * 0.5;
          // Specks of dust, round and small, on a pane that is nowhere quite clean.
          vec2 cell = floor(g.xy * 34.0), q = fract(g.xy * 34.0) - 0.5 - 0.6 * (vec2(hash31(vec3(cell, 1.0)), hash31(vec3(cell, 2.0))) - 0.5);
          float dust = smoothstep(0.09, 0.02, length(q)) * step(0.72, hash31(vec3(cell, g.z + 3.0))) * 0.3 + vnoise(vec3(g.xy * 5.0, 3.0)) * 0.05;
          float near = pow(smoothstep(0.3, 1.0, s), 3.0);
          gl_FragColor = vec4(uStar * (mark * 0.3 * near + dust * 0.16 * near) * uSunny, 1.0);
        }`,
    });
    this.pane = new Mesh(new SphereGeometry(2.3, 32, 20), this.glass);
    this.pane.frustumCulled = false;
    this.pane.renderOrder = 5;
    this.group.add(this.pane);
    this.mask.renderOrder = -20;
    this.mask.frustumCulled = false;

    this.sun.castShadow = true;
    this.sun.shadow.mapSize.setScalar(LIGHT ? 768 : 1536);
    const c = this.sun.shadow.camera;
    c.left = c.bottom = -2;
    c.right = c.top = 2;
    c.near = 0.5;
    c.far = 8;
    this.sun.shadow.bias = -0.0008;
    this.sun.shadow.normalBias = 0.006;
    this.lights.add(this.sun, this.sun.target, this.fill);
    this.glow.position.set(0, -0.2, -0.58);
    this.flash.position.set(0, 0.35, -1.1);
    this.group.add(this.glow, this.flash);
  }

  /** What every solid piece is made of: paint that is gone at the edges, leather, carbon, warning stripes. */
  private surface(look: LookUniforms, shaded: boolean): MeshStandardMaterial {
    const m = new MeshStandardMaterial({ vertexColors: true, side: DoubleSide });
    m.customProgramCacheKey = () => `cabin-${shaded}`;
    m.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, look, { uOcc: this.occ });
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nattribute vec4 fin;\nvarying vec4 vFin;\nvarying vec3 vAt, vFace;")
        .replace("#include <project_vertex>", "#include <project_vertex>\nvFin = fin; vAt = position; vFace = normal;");
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          `#include <common>
          varying vec4 vFin;
          varying vec3 vAt, vFace;
          uniform highp sampler3D uOcc;
          ${SKY_GLSL}
          ${NOISE_GLSL}
          float solidAt(vec3 p) { return texture(uOcc, (p - vec3(${LOW.toArray().map((v) => v.toFixed(3)).join(", ")})) / vec3(${(NX * CELL).toFixed(3)}, ${(NY * CELL).toFixed(3)}, ${(NZ * CELL).toFixed(3)})).r; }`,
        )
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
          float rough = vFin.x, metal = vFin.y, weave = vFin.w;
          vec3 an = abs(vFace);
          vec2 flat2 = an.y > an.x && an.y > an.z ? vAt.xz : an.x > an.z ? vAt.zy : vAt.xy;
          // Fine patterns fade where they are smaller than a pixel.
          float px = max(fwidth(flat2.x), fwidth(flat2.y));
          float fine = vnoise(vAt * 260.0), coarse = vnoise(vAt * 34.0);
          float bump = 0.0;
          if (weave > 0.5 && weave < 1.5) {
            float near = 1.0 - smoothstep(0.0012, 0.004, px);
            diffuseColor.rgb *= 0.86 + 0.28 * mix(0.5, fine, near);
            bump = fine * 0.0011 * near;
          } else if (weave > 1.5 && weave < 2.5) {
            vec2 q = flat2 * 90.0;
            float over = mod(floor(q.x) + floor(q.y), 2.0);
            float near = 1.0 - smoothstep(0.003, 0.009, px);
            diffuseColor.rgb *= mix(1.0, 0.72 + 0.56 * over, near);
            rough = mix(rough, over > 0.5 ? 0.26 : 0.5, near);
          } else if (weave > 2.5 && weave < 3.5) {
            float w = fract((vAt.x + vAt.y * 0.8 + vAt.z * 0.6) * 16.0);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012), smoothstep(0.5 - px * 16.0, 0.5 + px * 16.0, abs(w - 0.5) * 2.0));
          } else if (weave > 3.5) {
            diffuseColor.rgb *= 0.9 + 0.2 * vnoise(vec3(flat2.x * 30.0, flat2.y * 900.0, 1.0));
          }
          // Grime, and paint that has gone: most of it at the edges, some in scratches on the faces.
          diffuseColor.rgb *= 0.84 + 0.26 * coarse;
          float gone = vFin.z > 0.0
            ? smoothstep(0.62 - 0.5 * vFin.z, 0.8 - 0.42 * vFin.z, coarse * 0.6 + fine * 0.5) * min(1.0, vFin.z * 1.6)
            : smoothstep(0.80, 0.86, vnoise(vec3(flat2 * vec2(26.0, 210.0), 7.0)) * 0.6 + coarse * 0.45) * -vFin.z * 0.3;
          vec3 bare = mix(diffuseColor.rgb * 1.7 + 0.06, vec3(0.42, 0.41, 0.39), 0.65);
          diffuseColor.rgb = mix(diffuseColor.rgb, bare, gone);
          rough = mix(rough, 0.38, gone);
          metal = mix(metal, 0.45, gone);`,
        )
        .replace("#include <roughnessmap_fragment>", "float roughnessFactor = clamp(rough + (coarse - 0.5) * 0.16, 0.08, 1.0);")
        .replace("#include <metalnessmap_fragment>", "float metalnessFactor = metal;")
        .replace(
          "#include <normal_fragment_maps>",
          `if (bump > 0.0) {
            vec3 dx = dFdx(vViewPosition), dy = dFdy(vViewPosition);
            vec3 r1 = cross(dy, normal), r2 = cross(normal, dx);
            float det = dot(dx, r1) * faceDirection;
            normal = normalize(abs(det) * normal - sign(det) * (dFdx(bump) * r1 + dFdy(bump) * r2));
          }`,
        )
        .replace(
          "#include <aomap_fragment>",
          `vec3 out3 = vFace * faceDirection;
          ${
            shaded
              ? `float crowded = solidAt(vAt + out3 * 0.05) * 0.9 + solidAt(vAt + out3 * 0.1) * 1.1 + solidAt(vAt + out3 * 0.2) * 1.2;
          float open = clamp(1.18 - crowded * 0.95, 0.2, 1.0);
          // Below the windows there is less and less sky.
          open *= mix(0.6, 1.0, smoothstep(-1.3, -0.35, vAt.y));`
              : "float open = 0.75;"
          }
          reflectedLight.indirectDiffuse *= open;
          reflectedLight.directDiffuse *= mix(0.55, 1.0, open);
          reflectedLight.directSpecular *= mix(0.4, 1.0, open);
          // The sky and the ground mirrored in whatever shines.
          vec3 eye = normalize(vViewPosition);
          vec3 back = inverseTransformDirection(reflect(-eye, normal), viewMatrix);
          vec3 seen = mix(uSand * 0.35, skyColor(vec3(back.x, max(back.y, 0.0), back.z)), smoothstep(-0.25 - roughnessFactor, 0.25 + roughnessFactor * 0.5, back.y));
          float grazing = pow(1.0 - max(dot(normal, eye), 0.0), 5.0);
          vec3 base = mix(vec3(0.04), diffuseColor.rgb, metalnessFactor);
          reflectedLight.indirectSpecular += seen * (base + (1.0 - base) * grazing * (1.0 - roughnessFactor)) * (1.0 - roughnessFactor * 0.7) * open * open * uOpen;
          // Weak light stays as it is, and strong light comes near the limit but never over it.
          vec3 shine = reflectedLight.directSpecular + reflectedLight.indirectSpecular;
          float held = 1.0 / (1.0 + max(shine.r, max(shine.g, shine.b)) / uGlint);
          reflectedLight.directSpecular *= held;
          reflectedLight.indirectSpecular *= held;`,
        )
        .replace("uniform highp sampler3D uOcc;", "uniform highp sampler3D uOcc;\nuniform float uOpen, uGlint;\nuniform vec3 uSand;");
      shader.uniforms.uOpen = this.open;
      shader.uniforms.uGlint = this.glint;
    };
    return m;
  }
  /** How much of the sky there is to mirror. */
  private readonly open = { value: 1 };
  /** How bright metal may shine. */
  private readonly glint = { value: 1e6 };

  setShip(ship: ShipId, bolts: readonly number[]): void {
    this.flash.userData.gun = new Color(...(bolts as [number, number, number])).multiplyScalar(0.3);
    if (this.ship === ship) return;
    this.ship = ship;
    for (const o of [...this.group.children]) if (o !== this.glow && o !== this.flash && o !== this.pane) this.group.remove(o);
    for (const g of this.built) g.dispose();
    this.labels?.texture.dispose();
    this.built = [];
    this.rest.clear();
    this.places = [];
    this.hands = [];
    this.limbs.clear();
    const { ink, glow, round, glint } = CABINS[ship];
    this.glint.value = glint ?? 1e6;
    this.screens.fit(ship, ink, round);
    this.glow.color.set(glow).lerp(new Color(ink), 0.4);
    this.labels = new Labels();
    const kit = buildCabin(ship, this.labels);
    this.printed.map = this.printed.emissiveMap = this.labels.texture;
    this.printed.needsUpdate = true;

    const add = (g: BufferGeometry, m: Material, to: Group = this.group): Mesh => {
      const mesh = new Mesh(g, m);
      mesh.frustumCulled = false;
      to.add(mesh);
      this.built.push(g);
      return mesh;
    };
    const solid = (g: BufferGeometry, m: Material, to?: Group): void => {
      const mesh = add(g, m, to);
      mesh.castShadow = mesh.receiveShadow = true;
    };
    const stretch = (g: BufferGeometry): BufferGeometry => {
      const copy = (name: string): Float32Array => (g.getAttribute(name).array as Float32Array).slice();
      this.rest.set(g, { pos: copy("position"), normal: copy("normal") });
      return g;
    };
    this.spots = kit.spots;
    // What moves by itself stands in a seat, and only the seat follows the window.
    const seat = (at: Matrix4, spot: number): Group => {
      const o = new Group();
      const inner = new Group();
      at.decompose(o.position, inner.quaternion, inner.scale);
      this.places.push({ o, at: o.position.clone(), spot });
      this.group.add(o.add(inner));
      return inner;
    };
    const body = stretch(kit.body.geometry());
    solid(body, this.solid);
    add(body, this.first).renderOrder = -1;
    this.mask.geometry = body;
    add(stretch(kit.lamps.geometry()), this.lamp);
    add(stretch(kit.labels.geometry()), this.printed).receiveShadow = true;
    add(stretch(kit.screens.geometry()), this.page);
    for (const [name, { at, spot, body }] of kit.limbs) {
      const limb = seat(at, spot);
      solid(body.geometry(), this.moving, limb);
      this.limbs.set(name, limb);
    }
    this.needles(kit, add, seat);
    this.fit(this.wanted || 1);
  }

  private needles(kit: Kit, add: (g: BufferGeometry, m: Material, to?: Group) => Mesh, seat: (at: Matrix4, spot: number) => Group): void {
    for (const { at, spot, reading, r } of kit.needles) {
      const g = new BufferGeometry();
      const [w, l, t] = [r * 0.045, r * 0.82, r * 0.24];
      // A long thin kite with a ridge.
      const p = [[-w, 0, 0], [0, -t, 0], [w, 0, 0], [0, l, 0], [0, 0, 0.002]] as const;
      g.setAttribute("position", new BufferAttribute(new Float32Array([0, 1, 4, 1, 2, 4, 2, 3, 4, 3, 0, 4].flatMap((i) => [...p[i]!])), 3));
      this.hands.push({ mesh: add(g, this.pointer, seat(at, spot)), reading, now: 0 });
    }
  }

  /**
   * Moves the sides out in a wide window and in for a narrow one. The middle and the instruments keep their shape: they
   * go where the panel under them goes, and turn as it turns.
   */
  private fit(k: number): void {
    this.wide = k;
    const side = Math.max(0.25, (1.5 * k - 0.5) / 1);
    const out = (x: number): number => (Math.abs(x) < 0.5 ? x : Math.sign(x) * (0.5 + (Math.abs(x) - 0.5) * side));
    const v = this.v;
    const lean = (n: Vector3, x: number): Vector3 => n.setX(Math.abs(x) < 0.5 ? n.x : n.x / side).normalize();
    const moves = this.spots.map(({ at, out: n }) => ({ at, x: out(at.x), turn: new Quaternion().setFromUnitVectors(n, lean(v.copy(n), at.x)) }));
    for (const [g, { pos, normal }] of this.rest) {
      const p = g.getAttribute("position") as BufferAttribute;
      const n = g.getAttribute("normal") as BufferAttribute;
      const spot = g.userData.spot as Int16Array;
      for (let i = 0; i < p.count; i++) {
        const move = moves[spot[i]!];
        v.fromArray(pos, i * 3);
        const { x } = v;
        if (move) v.sub(move.at).applyQuaternion(move.turn).add(move.at).setX(v.x + move.x - move.at.x);
        else v.x = out(x);
        p.setXYZ(i, v.x, v.y, v.z);
        v.fromArray(normal, i * 3);
        if (move) v.applyQuaternion(move.turn);
        else lean(v, x);
        n.setXYZ(i, v.x, v.y, v.z);
      }
      p.needsUpdate = n.needsUpdate = true;
    }
    for (const { o, at, spot } of this.places) {
      const move = moves[spot];
      o.position.copy(at);
      if (!move) o.position.x = out(at.x);
      else {
        o.position.sub(move.at).applyQuaternion(move.turn).add(move.at);
        o.position.x += move.x - move.at.x;
        o.quaternion.copy(move.turn);
      }
    }
    const cells = new Data3DTexture(crowd([this.built[0]!]), NX, NY, NZ);
    cells.format = RedFormat;
    cells.minFilter = cells.magFilter = LinearFilter;
    cells.unpackAlignment = 1;
    cells.needsUpdate = true;
    this.occ.value?.dispose();
    this.occ.value = cells;
  }

  light(look: Look): void {
    this.sun.color.set(look.sun);
    this.sun.userData.power = look.sunPower;
    this.fill.color.set(look.fill);
    this.fill.groundColor.set(look.bounce);
  }

  /** `dir` points from the pilot to what was hit. */
  hit(dir: Vector3, power: number, shield: boolean): void {
    this.screens.hit(dir);
    this.struck = Math.min(1.5, power);
    this.flash.userData.hit = shield ? "#4fc4ff" : "#ff7a30";
  }

  /** `sun` points to the sun in the world, `quat` is how the ship lies there. */
  update(dt: number, time: number, aspect: number, on: boolean, sunDir: Vector3, quat: Quaternion, mood: Mood): void {
    const { f, hunt, rwr, back, inside, sun } = mood;
    // The window has a new shape: wait until it keeps it.
    const k = Math.max(0.9, aspect / 1.78);
    this.still = Math.abs(k - this.wanted) > 0.002 ? 0 : this.still + dt;
    this.wanted = k;
    if (Math.abs(k - this.wide) > 0.002 && (this.still > 0.2 || !this.wide)) this.fit(k);

    this.sun.position.copy(sunDir).multiplyScalar(4);
    this.glass.uniforms.uTo!.value.copy(sunDir).applyQuaternion(this.q.copy(quat).invert());
    this.glass.uniforms.uSunny!.value = sun;
    this.sun.intensity = (this.sun.userData.power as number) * sun * 0.95;
    this.fill.intensity = inside ? 0.7 : 2.1 + 0.5 * sun;
    this.open.value = inside ? 0.12 : 0.55 + 0.45 * sun;
    // Printed words shine a little by themselves when it is dark.
    this.printed.emissiveIntensity = 0.1 + 0.16 * (1 - sun);

    const { ship, shield } = f.loadout;
    const part = f.shield / shield.capacity;
    const blink = Math.sin(time * 14) > -0.3 ? 1 : 0.15;
    const set = (kind: LampKind, v: number): void => void (this.burn[LAMPS.indexOf(kind)] = on ? v : 0);
    set("on", 1);
    set("blink", 1);
    set("noShield", part <= 0 ? blink : part < 0.3 ? 0.7 : 0);
    set("hull", f.hull < ship.hull * 0.4 ? blink : f.hull < ship.hull ? 0.8 : 0);
    set("hot", f.guns.jammed ? blink : f.guns.heat > 0.7 ? 0.7 : 0);
    set("lock", rwr.threat > 2 ? blink : rwr.threat > 1 ? 1 : 0);
    set("missile", [...rwr.contacts.values()].some((c) => c.kind === "missile") ? blink : 0);
    set("rock", f.clearance < 11 ? 1 : 0);
    set("boost", f.boosting ? 1 : 0);
    set("back", back > 0 ? blink : 0);
    set("tunnel", inside ? 1 : 0);
    set("ready", f.guns.jammed ? 0 : 1);
    set("charge", f.calm > shield.delay && part < 1 ? 1 : 0);
    this.lamp.uniforms.uTime!.value = time;
    this.page.uniforms.uOn!.value = on ? 1 : 0.1;

    // Light that comes and goes.
    this.alarm += ((hunt.lock > 0.35 || back > 0 ? 1 : 0) - this.alarm) * ease(dt, 0.15);
    this.struck = Math.max(0, this.struck - dt * 4);
    this.bolts = f.guns.bolts.length < this.bolts ? f.guns.bolts.length : this.bolts;
    if (f.guns.bolts.length > this.bolts) {
      this.bolts = f.guns.bolts.length;
      this.fired = 1;
    }
    this.fired *= Math.exp(-dt * 22);
    const { flash } = this;
    if (this.struck > 0.02) {
      flash.color.set(flash.userData.hit as string);
      flash.intensity = this.struck * 5;
    } else if (this.alarm > 0.3 && on) {
      flash.color.set("#ff2a18");
      flash.intensity = this.alarm * (0.35 + 0.35 * Math.sin(time * 14));
    } else {
      flash.color.copy((flash.userData.gun as Color | undefined) ?? flash.color);
      flash.intensity = this.fired * 0.8;
    }
    this.glow.intensity = on ? 0.7 : 0.08;

    this.screens.update(dt, { time, f, hunt, rwr, fight: mood.fight });
    const read: Record<Reading, number> = {
      speed: (f.speed * 3.6) / 1200,
      height: f.altitude / 160,
      boost: f.boostFuel,
      heat: f.guns.heat,
      shield: part,
      hull: f.hull / ship.hull,
    };
    for (const h of this.hands) {
      h.now += (clamp(read[h.reading], 0, 1.02) - h.now) * ease(dt, 0.09);
      // With a tremble from the engine.
      const shake = Math.sin(time * 61 + h.mesh.id) * 0.0025 * (1 + f.rush * 2);
      h.mesh.rotation.z = ((135 - 270 * (h.now + shake)) * Math.PI) / 180;
    }
    this.move(dt, f, quat);
  }

  /** The hands of nobody: stick, throttle, and what hangs from the roof. */
  private move(dt: number, f: Craft, quat: Quaternion): void {
    const { ship } = f.loadout;
    const stick = this.limbs.get("stick");
    if (stick) {
      const x = clamp(f.pitchSpeed / ship.pitchRate, -1, 1) * 0.24;
      const z = clamp((f.rollSpeed * 0.7) / ship.rollRate - (f.yawSpeed * 0.6) / ship.yawRate, -1, 1);
      stick.rotation.set(x, 0, -z * 0.24);
    }
    const lever = this.limbs.get("throttle");
    if (lever) {
      const want = f.boosting ? 1 : clamp((f.speed - ship.slow) / (ship.fast - ship.slow), 0, 1) * 0.85;
      this.push += (want - this.push) * ease(dt, 0.12);
      lever.rotation.x = 0.42 - this.push * 0.95;
    }
    const charm = this.limbs.get("charm");
    if (charm && dt > 0) {
      // Hangs towards the real ground, and the ship swings around it.
      const down = this.v.set(0, -1, 0).applyQuaternion(this.q.copy(quat).invert());
      const s = this.swing;
      const step = Math.min(dt, 1 / 30);
      const ax = down.x * 24 - f.yawSpeed * 5;
      const az = down.z * 24 + (f.boosting ? 9 : 0);
      // It cannot swing through the roof: past a point it just hangs aside.
      s.vx += (clamp(ax, -20, 20) - s.x * 24 - s.vx * 1.6) * step;
      s.vz += (clamp(az, -20, 20) - s.z * 24 - s.vz * 1.6) * step;
      s.x = clamp(s.x + s.vx * step, -1.1, 1.1);
      s.z = clamp(s.z + s.vz * step, -1.1, 1.1);
      charm.rotation.set(-s.z, 0, s.x);
    }
  }
}

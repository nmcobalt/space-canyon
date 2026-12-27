import { BufferAttribute, BufferGeometry, DoubleSide, Mesh, ShaderMaterial, Vector3 } from "three";
import type { CampThing } from "../core/camps";
import { FLOOR, WALL, type Canyon } from "../core/canyon";
import { SEGMENT, type Course } from "../core/course";
import { hash, lerp, rng } from "../core/noise";
import type { Crystal } from "../core/cave";
import { CRYSTALS, NOISE_GLSL, SKY_GLSL, type LookUniforms } from "./planet";
import type { Works } from "./works";

const PALE = "#c9bda6";
const RUST = "#8b4a2b";
const OCHRE = "#c98f34";
const DARK = "#38322f";
const TEAL = "#4b857d";
const STEEL = "#8d8a85";
/** Lamps that people left on: warm, never the colour of a shot. */
const LAMP = "#ffc070";
const RED = "#ff3a20";

/** Draws one thing of a camp inside the box that can be hit. Its x points to the right, whatever side it stands on. */
export const drawCamp = (w: Works, { kind, box, side }: CampThing, z0: number, salt: number): void => {
  const rand = rng(hash(salt, Math.round(box.z)));
  const { hx, hy, hz } = box;
  // Towards the open canyon.
  const out = -side;
  w.at(box.x, box.y, box.z - z0, box.yaw, () => {
    if (kind === "cabin") {
      const paint = rand() < 0.5 ? PALE : rand() < 0.5 ? TEAL : OCHRE;
      for (const x of [-1, 1]) for (const z of [-1, 1]) w.box(x * hx * 0.8, -hy * 0.8, z * hz * 0.8, 0.16, hy * 0.2 + 0.4, 0.16, DARK);
      w.box(0, -0.05, 0, hx * 0.9, hy * 0.62, hz * 0.92, paint);
      w.box(0, hy * 0.62, 0, hx, 0.12, hz, RUST);
      w.box(0, -hy * 0.62, 0, hx, 0.09, hz, DARK);
      // Ribs, a row of windows, a door.
      for (let i = 0; i <= 4; i++) w.box(out * hx * 0.92, 0, lerp(-hz, hz, i / 4) * 0.9, 0.07, hy * 0.62, 0.09, RUST);
      for (let i = 0; i < 3; i++) w.box(out * hx * 0.915, 0.25, lerp(-hz, hz, (i + 0.5) / 4) * 0.9, 0.03, 0.42, 0.52, rand() < 0.75 ? LAMP : DARK, rand() < 0.75 ? 1.9 : 0);
      w.box(out * hx * 0.915, -0.25, hz * 0.68, 0.04, 0.8, 0.45, DARK);
      w.box(-out * hx * 0.3, hy * 0.62 + 0.4, -hz * 0.35, 0.6, 0.35, 0.8, STEEL);
      w.pipe([[hx * 0.4, hy * 0.6, hz * 0.5], [hx * 0.4, hy * 0.98, hz * 0.5]], 0.14, DARK, 5);
    } else if (kind === "tank") {
      const paint = rand() < 0.5 ? PALE : OCHRE;
      const r = hx * 0.86;
      w.pipe([[0, 0.1, -hz], [0, 0.1, -hz * 0.86], [0, 0.1, hz * 0.86], [0, 0.1, hz]], [r * 0.55, r, r, r * 0.55], paint, 9);
      for (const z of [-0.6, 0, 0.6]) w.pipe([[0, 0.1, z * hz - 0.12], [0, 0.1, z * hz + 0.12]], r * 1.06, RUST, 9);
      for (const z of [-0.6, 0.6]) w.box(0, -hy * 0.7, z * hz, hx * 0.7, hy * 0.35, 0.2, DARK);
      w.pipe([[0, hy * 0.7, hz * 0.3], [0, hy * 0.98, hz * 0.3]], 0.3, STEEL, 6);
      w.pipe([[out * r * 0.7, -0.6, -hz * 0.3], [out * hx * 0.95, -0.7, -hz * 0.3], [out * hx * 0.95, -hy, -hz * 0.3]], 0.13, RUST, 5);
    } else if (kind === "crates") {
      const paints = [RUST, TEAL, OCHRE, PALE, DARK];
      for (let i = 0; i < 6; i++) {
        const s = lerp(0.42, 0.72, rand());
        const high = i > 3 ? 0 : -hy * 0.5;
        w.box(lerp(-hx + s, hx - s, rand()), high, lerp(-hz + s, hz - s, rand()), s, hy * 0.5, s, paints[Math.floor(rand() * 5)]!);
      }
      w.pipe([[out * hx * 0.7, -hy, -hz * 0.8], [out * hx * 0.7, hy * 0.9, -hz * 0.8]], 0.07, DARK, 4);
      w.box(out * hx * 0.7, hy * 0.9, -hz * 0.8, 0.22, 0.14, 0.22, LAMP, 2.6);
    } else {
      const legs: [number, number][] = [[-1, -1], [1, -1], [0, 1]];
      const wide = (y: number): number => lerp(hx, 0.18, (y + hy) / (2 * hy));
      for (const [x, z] of legs) w.pipe([[x * hx, -hy, z * hx], [x * 0.18, hy * 0.92, z * 0.18]], 0.075, STEEL, 4);
      for (let i = 1; i < 7; i++) {
        const y = lerp(-hy, hy, i / 7);
        const r = wide(y);
        w.pipe([...legs, legs[0]!].map(([x, z]) => [x * r, y, z * r] as const), 0.045, STEEL, 3);
      }
      w.dish(out * 0.35, hy * 0.45, 0, 0.62, [out, 0.35, rand() - 0.5], PALE);
      w.box(-out * 0.2, hy * 0.2, 0, 0.3, 0.4, 0.3, OCHRE);
      w.box(0, hy * 0.95, 0, 0.24, 0.24, 0.24, RED, 6, 0.1 + rand() * 0.9);
    }
  });
};

/** A pipeline along the foot of one wall, on trestles. It goes into the ground wherever `free` says that it cannot pass. */
export const drawPipeline = (w: Works, course: Course, k: number, z0: number, salt: number, free: (x: number, y: number, z: number) => boolean): void => {
  const side = hash(salt, 3) % 2 ? 1 : -1;
  const spot = (d: number): { x: number; y: number; d: number } => {
    const a = course.perch(d, side, FLOOR - 1);
    const b = course.perch(d, side, FLOOR);
    return { x: a.x + (b.x - a.x) * 0.72, y: a.y + (b.y - a.y) * 0.72 + 1.7, d: a.d };
  };
  let run: [number, number, number][] = [];
  const end = (): void => {
    if (run.length > 3) {
      const [a, b] = [run[0]!, run.at(-1)!];
      for (const [y, r] of [[0, 0.72], [1.15, 0.3]] as const) {
        const line = run.map(([x, h, z]) => [x + side * y * 0.7, h + y, z] as const);
        w.pipe([[a[0] + side * y * 0.7, a[1] - 5, a[2] + 1.5], ...line, [b[0] + side * y * 0.7, b[1] - 5, b[2] - 1.5]], r, y ? PALE : RUST, y ? 5 : 8);
      }
      run.forEach(([x, y, z], i) => {
        w.pipe([[x, y, z - 0.16], [x, y, z + 0.16]], 0.92, STEEL, 8);
        w.box(x, y - 2, z, 0.2, 1.9, 0.2, DARK);
        w.box(x, y - 0.75, z, 0.95, 0.12, 0.25, DARK);
        if (i % 5 !== 2) return;
        w.box(x, y + 1, z, 0.6, 0.55, 0.9, OCHRE);
        w.box(x - side * 0.62, y + 1.1, z, 0.06, 0.2, 0.3, LAMP, 2.6);
      });
    }
    run = [];
  };
  for (let d = k * SEGMENT; d <= (k + 1) * SEGMENT; d += 12) {
    const p = spot(d);
    if (free(p.x, p.y, -p.d) && Math.abs(p.x - course.centre(p.d)) < 200) run.push([p.x, p.y, -p.d - z0]);
    else end();
  }
  end();
};

/** Small lamps on posts along both ledges, where the canyon is so narrow that it gets dark. */
export const drawLamps = (w: Works, course: Course, k: number, z0: number, free: (x: number, y: number, z: number) => boolean): void => {
  for (let d = k * SEGMENT + 40; d < (k + 1) * SEGMENT - 30; d += 36)
    for (const side of [-1, 1]) {
      const p = course.perch(d + (side > 0 ? 18 : 0), side, FLOOR + 4);
      if (!free(p.x, p.y, -p.d)) continue;
      const z = -p.d - z0;
      const x = p.x + side * 0.6;
      w.pipe([[x, p.y - 1.5, z], [x, p.y + 1.5, z], [x - side * 1, p.y + 1.9, z]], 0.1, DARK, 4);
      w.box(x - side * 1, p.y + 1.7, z, 0.34, 0.16, 0.34, LAMP, 3.4);
    }
};

/** A bunch of crystals: one tall, the others round it, leaning out. */
export const drawCrystal = (w: Works, c: Crystal, z0: number): void => {
  const rand = rng(hash(Math.round(c.x * 10), Math.round(c.z * 10)));
  const up = new Vector3(c.up.x, c.up.y, c.up.z);
  const color = CRYSTALS[c.hue]!;
  const u = new Vector3().crossVectors(up, new Vector3(0.3, 0.2, 1)).normalize();
  const v = new Vector3().crossVectors(up, u);
  const count = 5 + Math.floor(rand() * 4);
  for (let i = 0; i < count; i++) {
    const a = (i / Math.max(1, count - 1)) * Math.PI * 2 + rand();
    const out = i ? 0.25 + rand() * 0.3 : 0;
    const long = c.size * (i ? lerp(0.4, 0.85, rand()) : 1.15);
    const r = c.size * (i ? lerp(0.08, 0.14, rand()) : 0.17);
    const to = up.clone().addScaledVector(u, Math.cos(a) * out * 1.6).addScaledVector(v, Math.sin(a) * out * 1.6).normalize();
    const foot = new Vector3(c.x, c.y, c.z - z0).addScaledVector(u, Math.cos(a) * out * c.size * 0.8).addScaledVector(v, Math.sin(a) * out * c.size * 0.8);
    const at = (f: number): [number, number, number] => [foot.x + to.x * f, foot.y + to.y * f, foot.z + to.z * f];
    w.pipe([at(-c.size * 0.3), at(long * 0.8), at(long)], [r, r * 0.95, r * 0.1], color, 5, 0.55 + 0.7 * rand());
  }
};

/** Tufts of dry reed along the river: the only green there is. */
export const drawReeds = (w: Works, canyon: Canyon, from: number, long: number, free: (x: number, y: number, z: number) => boolean): void => {
  const rand = rng(hash(canyon.seed, Math.round(from), 41));
  for (let i = 0; i < 46; i++) {
    // They stand together where one has found water.
    const d = from + ((Math.floor(rand() * 9) + rand() * 0.45) / 9) * long;
    const side = rand() < 0.5 ? -1 : 1;
    const { half, off } = canyon.river(d);
    const x = canyon.centre(d) + (off + side * (half + 0.9 + rand() ** 2 * 4)) * Math.hypot(1, canyon.slope(d));
    const y = canyon.ground(x, canyon.floor(d) + 20, -d) - 0.15;
    if (!free(x, y, -d)) continue;
    const h = 0.8 + rand() * 1.5;
    const paint = rand() < 0.5 ? "#6d7a3c" : rand() < 0.6 ? "#8a8744" : "#4f6a3d";
    for (let n = 0; n < 5; n++) {
      const a = n * 1.26 + rand();
      const out = h * (0.25 + rand() * 0.4);
      const [c, s] = [Math.cos(a), Math.sin(a)];
      w.pipe([[x + c * 0.12, y, from - d + s * 0.12], [x + c * out * 0.4, y + h * 0.65, from - d + s * out * 0.4], [x + c * out, y + h * (0.8 + rand() * 0.4), from - d + s * out]], [0.13, 0.09, 0.01], paint, 3);
    }
  }
};

/** Sand that trickles down a wall, from the edge over every ledge to the ground. */
export const sandMaterial = (look: LookUniforms, time: { value: number }): ShaderMaterial =>
  new ShaderMaterial({
    uniforms: { ...look, uTime: time },
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    vertexShader: "attribute vec2 run; varying vec2 vRun; varying vec3 vWp; void main() { vRun = run; vWp = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vWp, 1.0); }",
    fragmentShader: /* glsl */ `
      varying vec2 vRun; varying vec3 vWp;
      uniform vec3 uSand; uniform float uTime, uHaze;
      ${SKY_GLSL}
      ${NOISE_GLSL}
      void main() {
        float far = length(vWp - cameraPosition);
        float thread = vnoise(vec3(vRun.x * 9.0, vRun.y * 0.05 - uTime * 0.9, 1.0)) * 0.6 + vnoise(vec3(vRun.x * 26.0, vRun.y * 0.16 - uTime * 2.6, 2.0)) * 0.4;
        float edge = smoothstep(0.0, 0.4, vRun.x) * smoothstep(1.0, 0.6, vRun.x);
        float a = smoothstep(0.38, 0.75, thread + edge * 0.18) * edge * 0.75 * exp(-far / uHaze * 1.6);
        vec3 c = uSand * (0.85 + 0.5 * thread) + uHorizon * 0.12;
        gl_FragColor = vec4(c, a);
      }`,
  });

/** Where it falls: down the wall of `side` at `d`, as wide as `rows` rows. */
export const sandFall = (course: Course, d: number, side: number, rows: number, z0: number, material: ShaderMaterial): Mesh => {
  const pos: number[] = [];
  const run: number[] = [];
  const index: number[] = [];
  const TOP = FLOOR + WALL + 1;
  const FOOT = FLOOR - 1;
  let gone = 0;
  for (let c = TOP; c >= FOOT; c--) {
    const here = course.perch(d, side, c);
    const next = course.perch(d, side, Math.max(FOOT, c - 1));
    for (let r = 0; r <= rows; r++) {
      const p = course.perch(d + r * 6, side, c);
      pos.push(p.x - side * 0.7, p.y + 0.5, -p.d - z0);
      run.push(r / rows, gone);
      if (r === rows || c === FOOT) continue;
      const a = (TOP - c) * (rows + 1) + r;
      index.push(a, a + 1, a + rows + 1, a + 1, a + rows + 2, a + rows + 1);
    }
    gone += Math.hypot(here.x - next.x, here.y - next.y);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute("run", new BufferAttribute(new Float32Array(run), 2));
  g.setIndex(index);
  return new Mesh(g, material);
};

import { BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, Euler, Matrix4, Quaternion, ShapeUtils, Vector2, Vector3, type ColorRepresentation } from "three";
import { rng } from "../core/noise";
import type { Labels } from "./labels";
import type { Page } from "./screens";

export type P = [number, number, number];
export type Flat = [number, number][];

/** What a part is made of. `wear`: how much paint is gone from its edges. */
export interface Skin {
  color: ColorRepresentation;
  rough: number;
  metal: number;
  wear: number;
  /** 0 paint, 1 leather, 2 woven carbon, 3 warning stripes, 4 brushed metal. */
  weave: number;
}
export const skin = (color: ColorRepresentation, rough = 0.6, metal = 0.1, wear = 0.4, weave = 0): Skin => ({ color, rough, metal, wear, weave });

/** What makes a lamp burn. The first two need no reason. */
export const LAMPS = ["on", "blink", "noShield", "hull", "hot", "lock", "rock", "boost", "back", "tunnel", "missile", "ready", "charge"] as const;
export type LampKind = (typeof LAMPS)[number];

/** What a needle can show, 0 .. 1. */
export type Reading = "speed" | "height" | "boost" | "heat" | "shield" | "hull";

/** The parts of a cockpit that move by themselves. */
export type Limb = "stick" | "throttle" | "charm";

export interface Needle {
  at: Matrix4;
  spot: number;
  reading: Reading;
  r: number;
}

/** Triangles, and what the shader wants to know about each of their points. */
export class Heap {
  pos: number[] = [];
  normal: number[] = [];
  color: number[] = [];
  /** Roughness, metal, wear on this face, weave. */
  fin: number[] = [];
  /** Which of the kit's `spots` it stands on: in a wide window it moves and turns with it as one. -1: it is stretched. */
  spot: number[] = [];

  geometry(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute("normal", new BufferAttribute(new Float32Array(this.normal), 3));
    g.setAttribute("color", new BufferAttribute(new Float32Array(this.color), 3));
    g.setAttribute("fin", new BufferAttribute(new Float32Array(this.fin), 4));
    g.userData.spot = new Int16Array(this.spot);
    return g;
  }
}

/** A flat piece with a texture on it. */
class Cards {
  pos: number[] = [];
  normal: number[] = [];
  uv: number[] = [];
  spot: number[] = [];

  geometry(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute("normal", new BufferAttribute(new Float32Array(this.normal), 3));
    g.setAttribute("uv", new BufferAttribute(new Float32Array(this.uv), 2));
    g.userData.spot = new Int16Array(this.spot);
    return g;
  }
}

const rect = (w: number, h: number, cut = 0): Flat => {
  const [x, y, c] = [w / 2, h / 2, Math.min(cut, w / 2.01, h / 2.01)];
  if (!c) return [[-x, -y], [x, -y], [x, y], [-x, y]];
  return [[-x + c, -y], [x - c, -y], [x, -y + c], [x, y - c], [x - c, y], [-x + c, y], [-x, y - c], [-x, -y + c]];
};

/** The outline again, `by` metres farther in. Counter-clockwise. */
const inset = (o: Flat, by: number): Flat =>
  o.map((p, i) => {
    const a = o[(i + o.length - 1) % o.length]!;
    const b = o[(i + 1) % o.length]!;
    const l1 = Math.hypot(p[0] - a[0], p[1] - a[1]);
    const l2 = Math.hypot(b[0] - p[0], b[1] - p[1]);
    const n1 = [(p[1] - a[1]) / l1, -(p[0] - a[0]) / l1] as const;
    const n2 = [(b[1] - p[1]) / l2, -(b[0] - p[0]) / l2] as const;
    const k = by / Math.max(0.3, 1 + n1[0] * n2[0] + n1[1] * n2[1]);
    return [p[0] - (n1[0] + n2[0]) * k, p[1] - (n1[1] + n2[1]) * k];
  });

/** Words for the small plates beside the switches. */
const WORDS = ["PUMP A", "PUMP B", "HEAT EX", "VANE", "GYRO", "TRIM", "NAV LT", "CABIN", "SCRUB", "BUS 1", "BUS 2", "IGN", "PURGE", "COIL", "FLUX", "LATCH", "COMMS", "XPDR", "DE-ICE", "AUX", "DAMP", "SEAL", "VENT", "MAST", "FEED", "DRAIN", "ARM", "TEST", "O2", "COOL"];

export const METAL = skin("#8d8f94", 0.38, 0.75, 0.2, 4);
export const BLACK = skin("#26282d", 0.55, 0.1, 0.45);
export const RUBBER = skin("#15161a", 0.92, 0, 0);

/**
 * Builds the inside of a cockpit, and the pieces on the outside of a ship, out of many small solid pieces, and keeps them in a few big heaps, so that all of it
 * is a handful of draws. Pieces stand on the local plane: x right, y up, z out of the panel.
 */
export class Kit {
  readonly body = new Heap();
  /** The parts that move, around their own pivots. */
  readonly limbs = new Map<Limb, { at: Matrix4; spot: number; body: Heap }>();
  /** Lamps: colour above 1 glows, and `fin` says what makes them burn. */
  readonly lamps = new Heap();
  readonly labels = new Cards();
  readonly screens = new Cards();
  readonly needles: Needle[] = [];
  /** Where the pieces that keep their shape are fixed, and which way their panel looks. */
  readonly spots: { at: Vector3; out: Vector3 }[] = [];
  readonly rand: () => number;
  protected m = new Matrix4();
  protected solid = this.body;
  private spot = -1;
  private c = new Color();
  private word = 0;

  constructor(
    private sheetOf: Labels,
    seed: number,
  ) {
    this.rand = rng(seed);
    this.word = Math.floor(this.rand() * WORDS.length);
  }

  /** Everything built in `make` stands at this place, turned by these angles (degrees, first x, then y, then z). */
  at(x: number, y: number, z: number, rx: number, ry: number, rz: number, make: () => void): void {
    const d = Math.PI / 180;
    this.within(new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler(rx * d, ry * d, rz * d, "YXZ")), new Vector3(1, 1, 1)), make);
  }

  protected within(m: Matrix4, make: () => void): void {
    const was = this.m;
    this.m = was.clone().multiply(m);
    make();
    this.m = was;
  }

  /** On a panel that hangs from the line `a`-`b` down to `c`: x runs along the line from its middle, y up, z towards the pilot. */
  panel(a: P, b: P, c: P, make: (width: number, height: number) => void): void {
    const [p, q, r] = [new Vector3(...a), new Vector3(...b), new Vector3(...c)];
    const x = q.clone().sub(p);
    const width = x.length();
    x.normalize();
    const mid = p.clone().add(q).multiplyScalar(0.5);
    const y = mid.clone().sub(r);
    y.addScaledVector(x, -y.dot(x));
    const height = y.length();
    y.normalize();
    this.within(new Matrix4().makeBasis(x, y, new Vector3().crossVectors(x, y)).setPosition(mid), () => make(width, height));
  }

  /** The same on both sides: `make` gets -1 for the left one and 1 for the right one. */
  both(make: (s: number) => void): void {
    make(-1);
    make(1);
  }

  /** What is built in `make` keeps its shape in a wide window. */
  whole(make: () => void): void {
    if (this.spot >= 0) return make();
    const e = this.m.elements;
    this.spot = this.spots.push({ at: new Vector3(e[12], e[13], e[14]), out: new Vector3(e[8], e[9], e[10]).normalize() }) - 1;
    make();
    this.spot = -1;
  }

  /** What is built in `make` moves by itself, around this place. */
  limb(name: Limb, make: () => void): void {
    const heap = new Heap();
    this.limbs.set(name, { at: this.m.clone(), spot: this.spot, body: heap });
    const was = this.m;
    this.m = new Matrix4();
    this.solid = heap;
    make();
    this.solid = this.body;
    this.m = was;
  }

  protected tri(a: Vector3, b: Vector3, c: Vector3, s: Skin, edge: boolean, heap = this.solid, bright?: Color, burn = 0): void {
    let [p, q, r] = [a, b, c].map((v) => v.clone().applyMatrix4(this.m)) as [Vector3, Vector3, Vector3];
    // In a mirror the outside would become the inside.
    if (this.m.determinant() < 0) [q, r] = [r, q];
    const n = q.clone().sub(p).cross(r.clone().sub(p));
    if (n.lengthSq() < 1e-16) return;
    n.normalize();
    const color = bright ?? this.c.set(s.color);
    for (const v of [p, q, r]) {
      heap.pos.push(v.x, v.y, v.z);
      heap.normal.push(n.x, n.y, n.z);
      heap.color.push(color.r, color.g, color.b);
      heap.fin.push(s.rough, s.metal, bright ? burn : edge ? s.wear : -s.wear, s.weave);
      heap.spot.push(this.spot);
    }
  }

  protected quad(a: Vector3, b: Vector3, c: Vector3, d: Vector3, s: Skin, edge = false): void {
    this.tri(a, b, c, s, edge);
    this.tri(a, c, d, s, edge);
  }

  /** An outline pulled out of the panel, from `z0` to `z1`, with the front edge bevelled. */
  prism(o: Flat, z0: number, z1: number, s: Skin, bevel = 0.003): void {
    const v = (p: readonly [number, number], z: number): Vector3 => new Vector3(p[0], p[1], z);
    const small = inset(o, bevel);
    const zb = z1 - bevel;
    o.forEach((p, i) => {
      const j = (i + 1) % o.length;
      const q = o[j]!;
      const corner = Math.hypot(q[0] - p[0], q[1] - p[1]) < 0.012;
      this.quad(v(p, z0), v(q, z0), v(q, zb), v(p, zb), s, corner);
      this.quad(v(p, zb), v(q, zb), v(small[j]!, z1), v(small[i]!, z1), s, true);
    });
    for (const [a, b, c] of ShapeUtils.triangulateShape(small.map(([x, y]) => new Vector2(x, y)), []) as [number, number, number][]) this.tri(v(small[a]!, z1), v(small[b]!, z1), v(small[c]!, z1), s, false);
  }

  /** A box that stands on the panel around x, y. */
  box(x: number, y: number, w: number, h: number, d: number, s: Skin, bevel = 0.003, cut = 0, z = 0): void {
    this.prism(rect(w, h, cut).map(([a, b]) => [a + x, b + y]), z, z + d, s, bevel);
  }

  /** A turned piece around x, y: radius and height of each step, from the panel up. */
  lathe(x: number, y: number, steps: Flat, s: Skin, sides = 12, cap = true): void {
    const p = (r: number, z: number, i: number): Vector3 => new Vector3(x + Math.cos((i / sides) * Math.PI * 2) * r, y + Math.sin((i / sides) * Math.PI * 2) * r, z);
    steps.forEach(([r, z], k) => {
      const next = steps[k + 1];
      for (let i = 0; i < sides; i++) {
        if (next) this.quad(p(r, z, i), p(r, z, i + 1), p(next[0], next[1], i + 1), p(next[0], next[1], i), s, Math.hypot(next[0] - r, next[1] - z) < 0.005);
        else if (cap && r > 0) this.tri(new Vector3(x, y, z), p(r, z, i), p(r, z, i + 1), s, false);
      }
    });
  }

  /** A bar with a shape of w x h that follows these points. Its wide side looks at the pilot, or away from `up`. */
  bar(points: P[], w: number, h: number, s: Skin, cut = 0.008, up?: P): void {
    const o = rect(w, h, cut);
    const ps = points.map((p) => new Vector3(...p));
    const rings = ps.map((p, i) => {
      const before = ps[Math.max(0, i - 1)]!;
      const after = ps[Math.min(ps.length - 1, i + 1)]!;
      const t1 = p.clone().sub(before).normalize();
      const t2 = after.clone().sub(p).normalize();
      const t = t1.add(t2).normalize();
      const y = up ? new Vector3(...up) : p.clone().normalize();
      y.addScaledVector(t, -y.dot(t)).normalize();
      const x = new Vector3().crossVectors(y, t);
      return o.map(([a, b]) => p.clone().addScaledVector(x, a).addScaledVector(y, b));
    });
    rings.forEach((ring, i) => {
      const next = rings[i + 1];
      if (next) o.forEach((p, j) => {
        const k = (j + 1) % o.length;
        const q = o[k]!;
        this.quad(ring[j]!, ring[k]!, next[k]!, next[j]!, s, Math.hypot(q[0] - p[0], q[1] - p[1]) < cut * 1.6);
      });
      if (i === 0 || !next) for (let j = 1; j < ring.length - 1; j++) this.tri(ring[0]!, ring[j]!, ring[j + 1]!, s, false);
    });
  }

  /** A pipe or a cable through these points. */
  pipe(points: P[], r: number, s: Skin, sides = 6, steps = 5): void {
    const curve = new CatmullRomCurve3(points.map((p) => new Vector3(...p)), false, "centripetal");
    const n = points.length > 2 ? (points.length - 1) * steps : 1;
    const x = new Vector3();
    const y = new Vector3(0.3, 1, 0.2).normalize();
    let last: Vector3[] | undefined;
    for (let i = 0; i <= n; i++) {
      const p = curve.getPoint(i / n);
      const t = curve.getTangent(i / n);
      if (Math.abs(y.dot(t)) > 0.95) y.set(1, 0.1, 0.3).normalize();
      y.addScaledVector(t, -y.dot(t)).normalize();
      x.crossVectors(y, t);
      const ring = Array.from({ length: sides }, (_, j) => {
        const a = (j / sides) * Math.PI * 2;
        return p.clone().addScaledVector(x, Math.cos(a) * r).addScaledVector(y, Math.sin(a) * r);
      });
      if (last) for (let j = 0; j < sides; j++) this.quad(last[j]!, last[(j + 1) % sides]!, ring[(j + 1) % sides]!, ring[j]!, s);
      last = ring;
    }
  }

  /** A skin stretched between rows of points. */
  sheet(rows: P[][], s: Skin): void {
    const v = rows.map((row) => row.map((p) => new Vector3(...p)));
    for (let i = 0; i + 1 < v.length; i++) for (let j = 0; j + 1 < v[i]!.length; j++) this.quad(v[i]![j]!, v[i]![j + 1]!, v[i + 1]![j + 1]!, v[i + 1]![j]!, s);
  }

  /** Something that shines, flat on the panel. */
  lamp(x: number, y: number, w: number, h: number, color: ColorRepresentation, power = 1.6, kind: LampKind = "on", d = 0.003, z = 0): void {
    const bright = new Color(color).multiplyScalar(power);
    const o = rect(w, h, Math.min(w, h) * 0.2);
    const top = o.map(([a, b]) => new Vector3(a + x, b + y, z + d));
    const phase = this.rand();
    const s: Skin = { color, rough: phase, metal: 0, wear: 0, weave: 0 };
    const burn = LAMPS.indexOf(kind);
    for (let j = 1; j < top.length - 1; j++) this.tri(top[0]!, top[j]!, top[j + 1]!, s, false, this.lamps, bright, burn);
    top.forEach((p, i) => {
      const q = top[(i + 1) % top.length]!;
      const [a, b] = [p.clone().setZ(z), q.clone().setZ(z)];
      this.tri(a, b, q, s, false, this.lamps, bright, burn);
      this.tri(a, q, p, s, false, this.lamps, bright, burn);
    });
  }

  private card(to: Cards, x: number, y: number, w: number, h: number, z: number, [u0, v0, u1, v1]: [number, number, number, number]): void {
    const at = ([a, b]: [number, number]): Vector3 => new Vector3(x + a * w, y + b * h, z).applyMatrix4(this.m);
    const n = new Vector3(0, 0, 1).transformDirection(this.m);
    for (const [a, b] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]] as [number, number][]) {
      const p = at([a, b]);
      to.pos.push(p.x, p.y, p.z);
      to.normal.push(n.x, n.y, n.z);
      to.uv.push(u0 + (a + 0.5) * (u1 - u0), v0 + (b + 0.5) * (v1 - v0));
      to.spot.push(this.spot);
    }
  }

  /** A big screen in one frame, with corners rounded by `cut`. The frame is as wide as `b` and stands higher than the glass. */
  wide(x: number, y: number, w: number, h: number, page: Page, frame: Skin, { cut = 0.01, b = 0.014, deep = 0.014 } = {}): void {
    const edge = (more: number): [number, number][] => {
      const r = cut + more;
      const n = cut > 0.03 ? 7 : 3;
      return [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]].flatMap(([sx, sy, q]) =>
        Array.from({ length: n + 1 }, (_, i): [number, number] => {
          const a = ((q! + i / n) * Math.PI) / 2;
          return [x + sx! * (w / 2 - cut) + Math.cos(a) * r, y + sy! * (h / 2 - cut) + Math.sin(a) * r];
        }),
      );
    };
    const [inner, outer, rim] = [edge(0), edge(b), edge(b * 0.72)];
    const v = (p: [number, number], z: number): Vector3 => new Vector3(p[0], p[1], z);
    const glass = 0.004;
    const n = new Vector3(0, 0, 1).transformDirection(this.m);
    const [u0, v0, u1, v1] = page;
    inner.forEach((p, i) => {
      const j = (i + 1) % inner.length;
      this.quad(v(outer[i]!, 0), v(outer[j]!, 0), v(outer[j]!, deep * 0.6), v(outer[i]!, deep * 0.6), frame, true);
      this.quad(v(outer[i]!, deep * 0.6), v(outer[j]!, deep * 0.6), v(rim[j]!, deep), v(rim[i]!, deep), frame, true);
      this.quad(v(rim[i]!, deep), v(rim[j]!, deep), v(inner[j]!, deep * 0.9), v(p, deep * 0.9), frame, true);
      this.quad(v(p, deep * 0.9), v(inner[j]!, deep * 0.9), v(inner[j]!, glass), v(p, glass), BLACK, false);
      for (const q of [[x, y] as [number, number], p, inner[j]!]) {
        const at = v(q, glass).applyMatrix4(this.m);
        this.screens.pos.push(at.x, at.y, at.z);
        this.screens.normal.push(n.x, n.y, n.z);
        this.screens.uv.push(u0 + ((q[0] - x) / w + 0.5) * (u1 - u0), v0 + ((q[1] - y) / h + 0.5) * (v1 - v0));
        this.screens.spot.push(this.spot);
      }
    });
  }

  /** Words printed on the panel, `h` metres high. */
  text(s: string, x: number, y: number, h: number, color = "#d8d4c8", z = 0.0008): void {
    const { uv, ratio } = this.sheetOf.word(s, color);
    this.card(this.labels, x, y, h * ratio, h, z, uv);
  }

  screw(x: number, y: number, r = 0.0045, z = 0): void {
    this.lathe(x, y, [[r, z], [r, z + 0.0015], [r * 0.7, z + 0.0025]], METAL, 6);
  }

  screws(x: number, y: number, w: number, h: number, z = 0, r = 0.0045): void {
    for (const a of [-1, 1]) for (const b of [-1, 1]) this.screw(x + (a * w) / 2, y + (b * h) / 2, r, z);
  }

  toggle(x: number, y: number, up = this.rand() > 0.35, z = 0): void {
    this.lathe(x, y, [[0.0085, z], [0.0085, z + 0.003], [0.006, z + 0.0045], [0.0045, z + 0.009]], METAL, 6);
    const t = up ? 0.011 : -0.011;
    this.pipe([[x, y, z + 0.006], [x, y + t, z + 0.03]], 0.0032, METAL, 6);
  }

  /** A switch under a red cover, which nobody throws by accident. */
  guarded(x: number, y: number, z = 0): void {
    const red = skin("#b3271c", 0.5, 0, 0.5);
    this.box(x, y, 0.026, 0.046, 0.003, BLACK, 0.001, 0.003, z);
    this.prism([[x - 0.01, y - 0.018], [x + 0.01, y - 0.018], [x + 0.01, y + 0.018], [x - 0.01, y + 0.018]], z + 0.003, z + 0.024, red, 0.005);
    this.box(x, y - 0.016, 0.014, 0.004, 0.03, red, 0.001, 0, z);
  }

  knob(x: number, y: number, r = 0.012, z = 0, s = BLACK): void {
    this.lathe(x, y, [[r * 1.3, z], [r * 1.3, z + 0.002], [r, z + 0.003], [r * 0.92, z + 0.015], [r * 0.75, z + 0.018]], s, 10);
    const a = this.rand() * 5 - 2.5;
    const n = 5;
    this.at(x, y, z + 0.0185, 0, 0, (a * 180) / Math.PI, () => this.box(0, r * 0.4, 0.0022, r * 0.7, 0.001, skin("#f0ead8", 0.6, 0, 0), 0.0003));
    // Marks around it.
    for (let i = 0; i < n; i++) this.at(x, y, z, 0, 0, -120 + (240 * i) / (n - 1), () => this.box(0, r * 1.65, 0.0014, 0.005, 0.0006, skin("#cfcabb", 0.7, 0, 0), 0.0002));
  }

  button(x: number, y: number, w: number, h: number, s: Skin, z = 0): void {
    this.box(x, y, w + 0.004, h + 0.004, 0.0015, RUBBER, 0.0005, 0, z);
    this.box(x, y, w, h, 0.007, s, 0.0018, 0.0015, z);
  }

  /** Slots in the panel for air. */
  grille(x: number, y: number, w: number, h: number, n: number, s: Skin): void {
    this.box(x, y, w, h, 0.004, s, 0.0015, 0.004);
    for (let i = 0; i < n; i++) {
      const yi = y - h / 2 + ((i + 0.5) * h) / n;
      this.box(x, yi, w - 0.018, (h / n) * 0.62, 0.0008, RUBBER, 0.0001, 0, 0.004);
      this.at(x, yi - (h / n) * 0.16, 0.004, 38, 0, 0, () => this.box(0, 0, w - 0.018, (h / n) * 0.42, 0.0016, s, 0.0004));
    }
  }

  /** A round instrument. Its face is drawn once; the needle moves. */
  dial(x: number, y: number, r: number, reading: Reading, face: { title: string; marks: string[]; red?: number; low?: boolean }, ring: Skin = METAL): void {
    this.lathe(x, y, [[r * 1.24, 0], [r * 1.24, 0.008], [r * 1.18, 0.013], [r * 1.04, 0.013], [r, 0.011], [r * 0.97, 0.003]], ring, 20, false);
    this.card(this.labels, x, y, r * 2, r * 2, 0.0035, this.sheetOf.dial(face));
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i * Math.PI) / 2;
      this.screw(x + Math.cos(a) * r * 1.42, y + Math.sin(a) * r * 1.42, 0.0035);
    }
    this.lathe(x, y, [[r * 0.13, 0.004], [r * 0.13, 0.0075], [r * 0.08, 0.009]], BLACK, 8);
    this.needles.push({ at: this.m.clone().multiply(new Matrix4().makeTranslation(x, y, 0.006)), spot: this.spot, reading, r });
  }

  /** A round screen in a heavy ring, as deep as a hand. */
  scope(x: number, y: number, r: number, page: Page, ring: Skin = METAL): void {
    this.lathe(x, y, [[r * 1.24, 0], [r * 1.24, 0.012], [r * 1.17, 0.02], [r * 1.04, 0.02], [r, 0.016], [r * 0.99, 0.004]], ring, 28, false);
    const [u0, v0, u1, v1] = page;
    const n = new Vector3(0, 0, 1).transformDirection(this.m);
    const sides = 32;
    const at = (i: number): [number, number] => [Math.cos((i / sides) * Math.PI * 2), Math.sin((i / sides) * Math.PI * 2)];
    for (let i = 0; i < sides; i++)
      for (const [a, b] of [[0, 0], at(i), at(i + 1)] as [number, number][]) {
        const p = new Vector3(x + a * r, y + b * r, 0.006).applyMatrix4(this.m);
        this.screens.pos.push(p.x, p.y, p.z);
        this.screens.normal.push(n.x, n.y, n.z);
        this.screens.uv.push(u0 + (a + 1) * 0.5 * (u1 - u0), v0 + (b + 1) * 0.5 * (v1 - v0));
        this.screens.spot.push(this.spot);
      }
    for (let i = 0; i < 8; i++) this.screw(x + Math.cos(((i + 0.5) * Math.PI) / 4) * r * 1.11, y + Math.sin(((i + 0.5) * Math.PI) / 4) * r * 1.11, r * 0.045, 0.02);
  }

  /** A small plate of switches, knobs, buttons and lamps, each with its word. */
  board(x: number, y: number, w: number, h: number, plate: Skin, title: string, ink = "#d8d4c8", step = 0.046): void {
    this.box(x, y, w, h, 0.004, plate, 0.0015, 0.005);
    this.screws(x, y, w - 0.014, h - 0.014, 0.004, 0.0035);
    const head = title ? 0.016 : 0;
    if (title) {
      this.text(title, x, y + h / 2 - 0.0125, 0.0105, ink, 0.0048);
      this.box(x, y + h / 2 - 0.0205, w - 0.034, 0.0011, 0.0004, skin(ink, 0.7, 0, 0), 0.0001, 0, 0.004);
    }
    const cols = Math.max(1, Math.floor((w - 0.012) / step));
    const rows = Math.max(1, Math.floor((h - head - 0.008) / 0.062));
    const [dx, dy] = [(w - 0.012) / cols, (h - head - 0.008) / rows];
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        const px = x - w / 2 + 0.006 + (i + 0.5) * dx;
        const py = y - h / 2 + 0.004 + (j + 0.5) * dy + 0.006;
        const what = this.rand();
        if (what < 0.42) {
          this.toggle(px, py, undefined, 0.004);
          if (this.rand() < 0.5) this.lamp(px, py + 0.02, 0.007, 0.004, this.rand() < 0.75 ? "#5dffb0" : "#ffb340", 1.3, this.rand() < 0.2 ? "blink" : "on", 0.002, 0.004);
        } else if (what < 0.62) this.knob(px, py, 0.0105, 0.004);
        else if (what < 0.7) this.guarded(px, py, 0.004);
        else if (what < 0.86) {
          this.button(px, py, 0.022, 0.017, skin(this.rand() < 0.3 ? "#c9c2ae" : "#3a3d44", 0.6, 0, 0.3), 0.004);
          this.lamp(px, py + 0.016, 0.014, 0.003, this.rand() < 0.6 ? "#7de8ff" : "#ffb340", 1.2, "on", 0.0015, 0.004);
        } else {
          this.toggle(px - 0.009, py, undefined, 0.004);
          this.toggle(px + 0.011, py, undefined, 0.004);
        }
        this.text(WORDS[this.word++ % WORDS.length]!, px, py - 0.0275, 0.0075, ink, 0.0048);
      }
  }

  /** A row of warning lamps with their words on them. */
  warnings(x: number, y: number, w: number, h: number, items: [string, LampKind, ColorRepresentation][], frame: Skin = BLACK): void {
    this.box(x, y, w + 0.012, h + 0.01, 0.006, frame, 0.002, 0.004);
    const dx = w / items.length;
    items.forEach(([word, kind, color], i) => {
      const px = x - w / 2 + (i + 0.5) * dx;
      this.lamp(px, y, dx * 0.9, h * 0.86, color, 1.5, kind, 0.002, 0.006);
      this.text(word, px, y, h * 0.52, "#0b0c0e", 0.0088);
    });
  }
}

import { Color, DoubleSide, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, ShaderMaterial, Vector3, type ColorRepresentation } from "three";
import { ConvexHull } from "three/addons/math/ConvexHull.js";
import { rng } from "../core/noise";
import { BLACK, Heap, Kit, METAL, RUBBER, skin, type Flat, type P, type Skin } from "./kit";
import type { Labels } from "./labels";
import { NOISE_GLSL, SKY_GLSL, type LookUniforms } from "./planet";

/** One side of a solid piece: its outline on a plane of its own, y towards the nose, z outwards. */
interface Face {
  at: Vector3;
  x: Vector3;
  y: Vector3;
  n: Vector3;
  o: Flat;
}

export interface Plating {
  /** How long a plate is, in metres. 0: none, one smooth piece. */
  size?: number;
  bevel?: number;
  /** Another skin for the plates here, or none for the usual one. Asked with the middle of each plate. */
  tone?: (at: Vector3) => Skin | undefined;
  /** How likely a plate is a grille or a hatch. */
  busy?: number;
}

interface Block extends Plating {
  faces: Face[];
  s: Skin;
  /** Stands on both sides, or across the middle. */
  twin: boolean;
}

const MIRROR = new Matrix4().makeScale(-1, 1, 1);

/** What is left of an outline where a x + b y <= d. */
const clip = (o: Flat, a: number, b: number, d: number): Flat => {
  const out: Flat = [];
  o.forEach((p, i) => {
    const q = o[(i + 1) % o.length]!;
    const [u, v] = [a * p[0] + b * p[1] - d, a * q[0] + b * q[1] - d];
    if (u <= 0) out.push(p);
    if (u < 0 !== v < 0 && u !== v) out.push([p[0] + ((q[0] - p[0]) * u) / (u - v), p[1] + ((q[1] - p[1]) * u) / (u - v)]);
  });
  return out;
};

/** The outline without corners that lie almost on each other. */
const tidy = (o: Flat, least: number): Flat => o.filter((p, i) => Math.hypot(p[0] - o[(i + 1) % o.length]![0], p[1] - o[(i + 1) % o.length]![1]) > least);

/** Every side moved in by `by`. Nothing is left of what is too narrow. */
const shrink = (o: Flat, by: number): Flat => {
  let out = o;
  o.forEach((p, i) => {
    const q = o[(i + 1) % o.length]!;
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (l < 1e-5) return;
    const [a, b] = [(q[1] - p[1]) / l, -(q[0] - p[0]) / l];
    out = clip(out, a, b, a * p[0] + b * p[1] - by);
  });
  return out;
};

const area = (o: Flat): number => o.reduce((sum, p, i) => sum + p[0] * o[(i + 1) % o.length]![1] - p[1] * o[(i + 1) % o.length]![0], 0) / 2;
const middle = (o: Flat): [number, number] => [o.reduce((s, p) => s + p[0], 0) / o.length, o.reduce((s, p) => s + p[1], 0) / o.length];
const bounds = (o: Flat): [number, number, number, number] => [Math.min(...o.map((p) => p[0])), Math.min(...o.map((p) => p[1])), Math.max(...o.map((p) => p[0])), Math.max(...o.map((p) => p[1]))];

/** How far in the sides can move before nothing is left. */
const narrow = (o: Flat): number => {
  const [x, y] = middle(o);
  return Math.min(
    ...o.map((p, i) => {
      const q = o[(i + 1) % o.length]!;
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
      return Math.abs((q[1] - p[1]) * (x - p[0]) - (q[0] - p[0]) * (y - p[1])) / l;
    }),
  );
};

/** The sides of the smallest solid around these points. */
const facesOf = (points: Vector3[]): Face[] => {
  const groups: { n: Vector3; d: number; ps: Set<Vector3> }[] = [];
  for (const f of new ConvexHull().setFromPoints(points).faces) {
    if (f.area < 1e-6) continue;
    const ps = [0, 1, 2].map((i) => f.getEdge(i).head().point);
    let g = groups.find((o) => o.n.dot(f.normal) > 0.9995 && ps.every((p) => Math.abs(o.n.dot(p) - o.d) < 0.012));
    if (!g) groups.push((g = { n: f.normal.clone(), d: f.normal.dot(ps[0]!), ps: new Set() }));
    for (const p of ps) g.ps.add(p);
  }
  return groups.map(({ n, ps }) => {
    const all = [...ps];
    const at = all.reduce((s, p) => s.add(p), new Vector3()).divideScalar(all.length);
    const y = new Vector3(0, 0, -1).addScaledVector(n, n.z);
    if (y.lengthSq() < 0.05) y.set(0, 1, 0).addScaledVector(n, -n.y);
    y.normalize();
    const x = new Vector3().crossVectors(y, n);
    const o = all.map((p): [number, number] => {
      const v = p.clone().sub(at);
      return [v.dot(x), v.dot(y)];
    });
    o.sort((a, b) => Math.atan2(a[1], a[0]) - Math.atan2(b[1], b[0]));
    return { at, x, y, n, o };
  });
};

const place = (f: Face, [x, y]: readonly [number, number]): Vector3 => f.at.clone().addScaledVector(f.x, x).addScaledVector(f.y, y);
const frame = (f: Face, z = 0): Matrix4 => new Matrix4().makeBasis(f.x, f.y, f.n).setPosition(f.at.clone().addScaledVector(f.n, z));
const shade = (s: Skin, by: number): Skin => ({ ...s, color: new Color(s.color).multiplyScalar(by) });

/**
 * Builds a ship from outside. Its shape is a few solid pieces around points. `finish` cuts their edges, lays plates over
 * them with gaps between, and leaves out what stands inside another piece. Nose along -z.
 */
export class Yard extends Kit {
  readonly panes = new Heap();
  private blocks: Block[] = [];
  private panels: { faces: Face[]; frame: Skin }[] = [];
  private dice: () => number;

  /**
   * `bare`: only the shape, for those who want no more than its outline. `only`: a piece of a ship that stands on one
   * side of it, built as if on the right: 1 for the right one, -1 for the left one.
   */
  constructor(
    seed: number,
    labels?: Labels,
    readonly bare = false,
    private only: 1 | -1 | 0 = 0,
  ) {
    super(labels as Labels, seed);
    this.dice = rng(seed + 77);
    if (only < 0) this.m = MIRROR.clone();
  }

  /** A solid piece across the middle, the same left and right. */
  block(points: P[], s: Skin, plating: Plating = {}, twin = false): void {
    this.blocks.push({ faces: facesOf(points.map((p) => new Vector3(...p))), s, twin, ...plating });
  }

  /** The same on both sides. Its points are those of the right one. */
  pair(points: P[], s: Skin, plating: Plating = {}): void {
    this.block(points, s, plating, true);
  }

  /** A flat piece: its outline, given a thickness upwards and downwards. */
  plate(outline: P[], t: number, s: Skin, plating: Plating = {}): void {
    this.pair(outline.flatMap(([x, y, z]) => [[x, y + t, z], [x, y - t, z]] as P[]), s, plating);
  }

  /** Windows, with a bar along every edge that can be seen. */
  glass(points: P[], s: Skin): void {
    this.panels.push({ faces: facesOf(points.map((p) => new Vector3(...p))), frame: s });
  }

  /** What `make` builds stands on both sides, the left one mirrored. */
  sides(make: () => void): void {
    make();
    if (!this.only) this.within(MIRROR, make);
  }

  /** Pieces that were made for a cockpit are too small out here. */
  scaled(k: number, make: () => void): void {
    this.within(new Matrix4().makeScale(k, k, k), make);
  }

  /** What can be seen through the glass: a seat, and a panel with a little light in front of it. */
  seat(y: number, z: number, k = 1): void {
    if (this.bare) return;
    const cloth = skin("#4a4038", 0.85, 0, 0.3, 1);
    this.at(0, y, z, -14, 0, 0, () => {
      this.box(0, 0.12 * k, 0.34 * k, 0.5 * k, 0.1 * k, cloth, 0.03, 0.05);
      this.box(0, 0.42 * k, 0.2 * k, 0.14 * k, 0.1 * k, BLACK, 0.03, 0.04);
    });
    this.at(0, y - 0.05 * k, z - 0.75 * k, -40, 0, 0, () => {
      this.box(0, 0, 0.46 * k, 0.2 * k, 0.08, BLACK, 0.02);
      this.lamp(0, 0.02, 0.34 * k, 0.08 * k, "#7fe0ff", 1.1, "on", 0.01, 0.085);
    });
  }

  private depth(p: Vector3, faces: Face[]): number {
    return Math.max(...faces.map((f) => f.n.dot(p) - f.n.dot(f.at)));
  }

  private buried(p: Vector3, but?: Block): boolean {
    const other = p.clone().setX(-p.x);
    return this.blocks.some((b) => b !== but && (this.depth(p, b.faces) < 0 || (b.twin && !this.only && this.depth(other, b.faces) < 0)));
  }

  /** On the skin where a line from `from` along `dir` meets it: y goes towards `up`, z outwards. */
  on(from: P, dir: P, up: P, make: () => void): void {
    if (this.bare) return;
    const p = new Vector3(...from);
    const d = new Vector3(...dir).normalize();
    let best = Infinity;
    let hit: Vector3 | undefined;
    const all = this.blocks.flatMap(({ faces, twin }) => (twin && !this.only ? [{ faces, k: 1 }, { faces, k: -1 }] : [{ faces, k: 1 }]));
    const side = new Vector3();
    for (const { faces, k } of all) {
      let [into, out] = [-Infinity, Infinity];
      let n: Vector3 | undefined;
      for (const f of faces) {
        const [far, along] = [f.n.dot(f.at) - f.n.dot(side.copy(p).setX(p.x * k)), f.n.dot(side.copy(d).setX(d.x * k))];
        if (Math.abs(along) < 1e-6) {
          if (far < 0) out = -Infinity;
        } else if (along > 0) out = Math.min(out, far / along);
        else if (far / along > into) {
          into = far / along;
          n = f.n;
        }
      }
      if (n && into < out && into > 0 && into < best) {
        best = into;
        hit = n.clone().setX(n.x * k);
      }
    }
    if (!hit) throw new Error(`Nothing of the ship is at ${from.join(", ")} along ${dir.join(", ")}.`);
    const y = new Vector3(...up);
    y.addScaledVector(hit, -y.dot(hit)).normalize();
    // On top of the plates.
    const at = p.addScaledVector(d, best).addScaledVector(hit, 0.03);
    this.within(new Matrix4().makeBasis(new Vector3().crossVectors(y, hit), y, hit).setPosition(at), make);
  }

  /** Words on both sides, each to be read from there. */
  words(s: string, from: P, dir: P, up: P, h: number, color: string): void {
    for (const k of [1, -1]) this.on([from[0] * k, from[1], from[2]], [dir[0] * k, dir[1], dir[2]], up, () => this.text(s, 0, 0, h, color));
  }

  private split(o: Flat, size: number): Flat[] {
    const [x0, y0, x1, y1] = bounds(o);
    const [w, h] = [x1 - x0, y1 - y0];
    const { dice } = this;
    if (Math.max(w * 1.5, h) < size * (1.1 + dice() * 0.7) || area(o) < size * size * 0.3) return [o];
    const t = 0.36 + dice() * 0.28;
    if (w * 1.5 > h) return [...this.split(clip(o, 1, 0, x0 + w * t), size), ...this.split(clip(o, -1, 0, -(x0 + w * t)), size)];
    return [...this.split(clip(o, 0, 1, y0 + h * t), size), ...this.split(clip(o, 0, -1, -(y0 + h * t)), size)];
  }

  private lay(b: Block, f: Face, size: number): void {
    const { dice } = this;
    let o = shrink(f.o, Math.min(b.bevel ?? 0.04, narrow(f.o) * 0.35) * 1.4);
    // Half of what crosses the middle: the mirror does the other half.
    if (!b.twin) o = clip(o, -f.x.x, -f.y.x, f.at.x);
    if (o.length < 3) return;
    for (const cell of this.split(o, size)) {
      const plate = tidy(shrink(cell, 0.013), 0.03);
      if (plate.length < 3 || narrow(plate) < 0.03) continue;
      if ([middle(plate), ...plate].every((p) => this.buried(place(f, p).addScaledVector(f.n, 0.04), b))) continue;
      const mid = middle(plate);
      // Under the glass is the cabin.
      if (this.panels.some((g) => this.depth(place(f, mid).addScaledVector(f.n, 0.03), g.faces) < 0)) continue;
      let s = b.tone?.(place(f, mid)) ?? b.s;
      const luck = dice();
      s = shade(s, luck < 0.1 ? 0.72 : luck < 0.2 ? 1.14 : 0.94 + dice() * 0.12);
      const up = 0.01 + Math.floor(dice() * 3) * 0.007;
      const [x0, y0, x1, y1] = bounds(plate);
      const [w, h] = [x1 - x0, y1 - y0];
      const even = area(plate) > w * h * 0.94 && Math.min(w, h) > 0.2;
      const special = even ? dice() / (b.busy ?? 0.22) : 9;
      const kind = dice();
      const [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2];
      const make = (): void =>
        this.within(frame(f), () => {
          this.prism(plate, 0, up, s, 0.007);
          if (special > 1) return;
          if (kind < 0.4) this.scaled(5, () => this.grille(cx / 5, cy / 5, (w * 0.72) / 5, (h * 0.66) / 5, Math.max(3, Math.round(h / 0.09)), s));
          else if (kind < 0.8) {
            this.box(cx, cy, w * 0.62, h * 0.62, 0.012, shade(s, 0.86), 0.007, Math.min(w, h) * 0.12, up);
            this.box(cx, cy - h * 0.2, w * 0.2, 0.03, 0.02, BLACK, 0.005, 0, up);
            for (const a of [-1, 1]) for (const c of [-1, 1]) this.lathe(cx + a * w * 0.26, cy + c * h * 0.26, [[0.018, up], [0.014, up + 0.018]], METAL, 5);
          } else for (const a of [-0.22, 0, 0.22]) this.box(cx + a * w, cy, w * 0.1, h * 0.6, 0.03, shade(s, 0.5), 0.01, 0.01, up);
        });
      this.sides(make);
    }
  }

  /** The solid pieces themselves: what shows between the plates is dark, their edges are not. */
  private raise(b: Block): void {
    const points: Vector3[] = [];
    const laid = new Set<Face>();
    for (const f of b.faces) {
      const thin = narrow(f.o);
      if (b.size && thin > 0.11) laid.add(f);
      for (const p of shrink(f.o, Math.min(b.bevel ?? 0.04, thin * 0.35))) points.push(place(f, p));
    }
    const seam = shade(b.s, 0.28);
    for (const t of new ConvexHull().setFromPoints(points).faces) {
      const [p, q, r] = [0, 1, 2].map((i) => t.getEdge(i).head().point) as [Vector3, Vector3, Vector3];
      const face = b.faces.find((f) => f.n.dot(t.normal) > 0.9995);
      const make = (): void => this.tri(p, q, r, face && laid.has(face) ? seam : b.s, !face);
      if (b.twin) this.sides(make);
      else make();
    }
    if (b.size) for (const f of laid) this.lay(b, f, b.size);
  }

  private glaze({ faces, frame: s }: { faces: Face[]; frame: Skin }): void {
    const seen = new Set<string>();
    for (const f of faces) {
      const ps = f.o.map((p) => place(f, p));
      for (let i = 1; i < ps.length - 1; i++) this.tri(ps[0]!, ps[i]!, ps[i + 1]!, skin("#0b1c22"), false, this.panes);
      ps.forEach((p, i) => {
        const q = ps[(i + 1) % ps.length]!;
        const key = [p, q].map((v) => v.toArray().map((c) => c.toFixed(2)).join()).sort().join("|");
        if (seen.has(key) || p.distanceTo(q) < 0.08) return;
        seen.add(key);
        const mid = p.clone().add(q).multiplyScalar(0.5);
        if (this.buried(mid) && this.buried(p.clone().lerp(q, 0.2)) && this.buried(p.clone().lerp(q, 0.8))) return;
        this.bar([p.toArray(), q.toArray()], 0.06, 0.06, s, 0.015, f.n.toArray());
      });
    }
  }

  /** Lays the plates. Call it last: they keep clear of everything built with `block`, `pair` and `plate`. */
  finish(): this {
    for (const b of this.blocks)
      if (this.bare) for (const f of b.faces) {
        const ps = f.o.map((p) => place(f, p));
        for (let i = 1; i < ps.length - 1; i++) {
          const make = (): void => this.tri(ps[0]!, ps[i]!, ps[i + 1]!, b.s, false);
          if (b.twin) this.sides(make);
          else make();
        }
      } else this.raise(b);
    if (!this.bare) for (const g of this.panels) this.glaze(g);
    return this;
  }

  /** Something that shines, as a ring around the local z axis: radius, height and power of each step. */
  shine(steps: [r: number, z: number, power: number][], color: ColorRepresentation, sides = 20): void {
    const c = new Color(color);
    const p = (r: number, z: number, i: number): Vector3 => new Vector3(Math.cos((i / sides) * Math.PI * 2) * r, Math.sin((i / sides) * Math.PI * 2) * r, z);
    steps.slice(1).forEach(([r1, z1, power], k) => {
      const [r0, z0] = steps[k]!;
      const bright = c.clone().multiplyScalar(power);
      for (let i = 0; i < sides; i++) {
        if (r0 > 0) this.tri(p(r0, z0, i), p(r0, z0, i + 1), p(r1, z1, i + 1), METAL, false, this.lamps, bright);
        this.tri(p(r0, z0, i), p(r1, z1, i + 1), p(r1, z1, i), METAL, false, this.lamps, bright);
      }
    });
  }

  /** An engine whose nozzle ends at z: a shell in rings, flaps around the end, and a turbine deep in the glow. */
  engine(x: number, y: number, z: number, r: number, long: number, shell: Skin, ring: Skin, glow: ColorRepresentation, sides = 16): void {
    const make = (): void =>
      this.at(x, y, z, 0, 0, 0, () => {
        const steps: Flat = [[r * 0.7, -long], [r * 0.86, -long * 0.97], [r * 0.92, -long * 0.74], [r * 0.87, -long * 0.72], [r * 0.87, -long * 0.67], [r * 0.95, -long * 0.65], [r, -long * 0.42], [r * 0.93, -long * 0.4], [r * 0.93, -long * 0.36]];
        this.lathe(0, 0, steps, shell, sides, false);
        this.lathe(0, 0, [[r * 0.93, -long * 0.36], [r * 1.08, -long * 0.34], [r * 1.12, -long * 0.3], [r * 1.12, -long * 0.17], [r * 1.05, -long * 0.14], [r * 0.95, -long * 0.14]], ring, sides, false);
        if (this.bare) return this.lathe(0, 0, [[r, -long * 0.14], [r, 0]], shell, sides);
        // Inside: burnt metal, and light that comes from far in.
        const burnt = skin("#5a4a44", 0.5, 0.7, 0.2);
        this.lathe(0, 0, [[r * 0.9, -long * 0.02], [r * 0.8, -long * 0.02]], burnt, sides, false);
        const wall = [0.05, 0.1, 0.18, 0.3, 0.46, 0.66].map((power, i): [number, number, number] => [r * (0.8 - i * 0.012), -long * (0.05 + i * 0.045), power]);
        this.shine([[r * 0.8, -long * 0.02, 0], ...wall, [r * 0.6, -long * 0.29, 1.5], [r * 0.3, -long * 0.3, 2.6]], glow, sides);
        this.lathe(0, 0, [[r * 0.3, -long * 0.31], [r * 0.24, -long * 0.22], [r * 0.04, -long * 0.08]], burnt, 10);
        for (let i = 0; i < 9; i++) this.at(0, 0, -long * 0.29, 0, 0, i * 40, () => this.box(0, r * 0.52, 0.022, r * 0.42, 0.04, burnt, 0.005));
        const flaps = Math.round(sides * 0.75);
        for (let i = 0; i < flaps; i++)
          this.at(0, 0, 0, 0, 0, (i * 360) / flaps, () => {
            this.bar([[0, r * 1.0, -long * 0.16], [0, r * 0.97, -long * 0.07], [0, r * 0.86, r * 0.1]], ((Math.PI * 2 * r) / flaps) * 0.86, 0.045, i % 3 ? shade(shell, 1.25) : burnt, 0.01, [0, 1, 0]);
            if (i % 2) this.box(0, r * 1.02, 0.05, 0.05, long * 0.13, METAL, 0.01, 0, -long * 0.16);
          });
        if (this.only) return;
        // What feeds it.
        for (const a of [35, 70, 160, 250]) this.at(0, 0, 0, 0, 0, a, () => this.pipe([[0, r * 0.9, -long * 0.95], [0, r * 1.02, -long * 0.7], [0, r * 1.05, -long * 0.42], [0, r * 1.02, -long * 0.32]], 0.022 + r * 0.02, a > 100 ? METAL : RUBBER));
      });
    if (x) this.sides(make);
    else make();
  }

  /** A pair of guns that end `long` in front of z, `below` metres under what carries them. */
  gun(x: number, y: number, z: number, long: number, r = 0.09, below = 0.3): void {
    const steel = skin("#5b5f68", 0.4, 0.6, 0.35, 4);
    this.sides(() =>
      this.at(x, y, z, 0, 180, 0, () => {
        this.box(0, 0, r * 4.2, r * 4.2, long * 0.3, BLACK, 0.02, r);
        this.prism([[-r, 0], [r, 0], [r * 1.4, below], [-r * 1.4, below]], -long * 0.12, long * 0.24, steel, 0.02);
        this.lathe(0, 0, [[r * 1.7, long * 0.3], [r * 1.7, long * 0.36], [r * 1.3, long * 0.38], [r * 1.25, long * 0.62], [r * 1.45, long * 0.63], [r * 1.45, long * 0.66], [r, long * 0.68], [r * 0.9, long * 0.88], [r * 1.6, long * 0.89], [r * 1.6, long], [r * 0.8, long], [r * 0.75, long * 0.93]], steel, 10);
        // Nobody gets near enough to a piece that flies to see the rest.
        if (this.bare || this.only) return;
        // Holes for the heat, and what feeds it.
        for (let i = 0; i < 4; i++) for (let j = 0; j < 6; j++) this.at(0, 0, long * (0.415 + i * 0.05), 0, 0, j * 60 + i * 30, () => this.box(0, r * 1.22, r * 0.45, 0.03, long * 0.028, RUBBER, 0.004));
        this.pipe([[r * 1.6, r * 1.2, 0], [r * 1.9, r * 1.4, long * 0.18], [r * 1.5, r * 0.6, long * 0.34]], r * 0.28, METAL);
      }),
    );
  }

  /** What it stands on, on both sides: from the belly down to the floor of the hangar. */
  gear(x: number, y: number, z: number, s: Skin, lean = 0.25): void {
    if (this.bare) return;
    const leg = (): void => {
      const foot: P = [x + (x ? lean : 0), FLOOR, z + 0.12];
      const knee: P = [x + (x ? lean * 0.55 : 0), y + (FLOOR - y) * 0.55, z + 0.07];
      this.bar([[x, y + 0.15, z], knee], 0.17, 0.2, s, 0.04, [0, 0, 1]);
      this.pipe([knee, foot], 0.055, METAL, 8);
      this.pipe([[x, y, z + 0.6], [knee[0], knee[1] + 0.05, knee[2]]], 0.04, METAL);
      this.pipe([[x + 0.09, y + 0.05, z - 0.1], [knee[0] + 0.12, knee[1], knee[2] - 0.1], [foot[0] + 0.07, FLOOR + 0.16, foot[2] - 0.05]], 0.016, RUBBER);
      this.at(foot[0], FLOOR, foot[2], -90, 0, 0, () => {
        this.lathe(0, 0, [[0.3, 0], [0.3, 0.05], [0.24, 0.09], [0.1, 0.11], [0.09, 0.2]], BLACK, 10);
        for (let i = 0; i < 4; i++) this.at(0, 0, 0.05, 0, 0, i * 90 + 45, () => this.box(0, 0.17, 0.05, 0.2, 0.06, METAL, 0.01));
      });
      // Its door hangs open.
      this.at(x + (x ? 0.28 : 0.3), y - 0.2, z + 0.1, 0, 90, 0, () => this.box(0, 0, 0.8, 0.44, 0.03, s, 0.01, 0.06));
    };
    if (x) this.sides(leg);
    else leg();
  }
}
/** Where the hangar's plate is, under a ship at 0. */
export const FLOOR = -2.25;

/** Painted metal out in the open: worn edges, scratches, and dirt drawn out along the flight. `look`: it mirrors that sky. */
export const plating = (own: number, look?: LookUniforms): MeshStandardMaterial => {
  const m = new MeshStandardMaterial({ vertexColors: true, side: DoubleSide });
  m.customProgramCacheKey = () => `plating-${own}-${!!look}`;
  m.onBeforeCompile = (shader) => {
    if (look) Object.assign(shader.uniforms, look);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec4 fin;\nvarying vec4 vFin;\nvarying vec3 vAt;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nvFin = fin; vAt = position;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec4 vFin;\nvarying vec3 vAt;\n${look ? `${SKY_GLSL}\nuniform vec3 uSand;` : ""}\n${NOISE_GLSL}`)
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        float rough = vFin.x, metal = vFin.y;
        float px = length(fwidth(vAt));
        // What is smaller than a pixel would only flicker.
        float near = 1.0 - smoothstep(0.02, 0.07, px);
        float coarse = vnoise(vAt * 5.0), fine = mix(0.5, vnoise(vAt * 38.0), near);
        if (vFin.w > 2.5 && vFin.w < 3.5) {
          float w = fract((vAt.x + vAt.y + vAt.z * 0.8) * 3.2);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012), smoothstep(0.5 - px * 5.0, 0.5 + px * 5.0, abs(w - 0.5) * 2.0));
        }
        float dirt = vnoise(vec3(vAt.xy * 9.0, vAt.z * 0.8)) * 0.65 + coarse * 0.35;
        diffuseColor.rgb *= mix(1.0, 0.62, smoothstep(0.42, 0.85, dirt));
        float gone = vFin.z > 0.0
          ? smoothstep(0.62 - 0.45 * vFin.z, 0.78 - 0.38 * vFin.z, coarse * 0.55 + fine * 0.55) * min(1.0, vFin.z * 1.7)
          : smoothstep(0.80, 0.87, vnoise(vec3(vAt.xy * 30.0, vAt.z * 3.0)) * 0.62 + coarse * 0.42) * -vFin.z * 0.6 * near;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.40, 0.40, 0.39), gone * 0.8);
        rough = mix(rough + (dirt - 0.4) * 0.3, 0.36, gone);
        metal = mix(metal, 0.5, gone);`,
      )
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = clamp(rough, 0.12, 1.0);")
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor = metal;")
      // A little light of its own, or the side in the shade would be a hole.
      .replace("#include <emissivemap_fragment>", `totalEmissiveRadiance += diffuseColor.rgb * ${own.toFixed(3)};`);
    if (look)
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <aomap_fragment>",
        `vec3 eye = normalize(vViewPosition);
        vec3 back = inverseTransformDirection(reflect(-eye, normal), viewMatrix);
        vec3 seen = mix(uSand * 0.35, skyColor(vec3(back.x, max(back.y, 0.0), back.z)), smoothstep(-0.3 - roughnessFactor, 0.3 + roughnessFactor * 0.5, back.y));
        float grazing = pow(1.0 - max(dot(normal, eye), 0.0), 5.0);
        vec3 base = mix(vec3(0.04), diffuseColor.rgb, metalnessFactor);
        reflectedLight.indirectSpecular += seen * (base + (1.0 - base) * grazing * (1.0 - roughnessFactor)) * (1.0 - roughnessFactor * 0.7);`,
      );
  };
  return m;
};

/** Lamps outside. Those that blink do it by themselves. */
export const lampGlow = (): ShaderMaterial =>
  new ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    side: DoubleSide,
    vertexColors: true,
    vertexShader: "attribute vec4 fin; uniform float uTime; varying vec3 vC; void main() { vC = color * (fin.z > 0.5 ? 0.06 + 0.94 * step(fract(uTime * 0.8 + fin.x), 0.12) : 1.0); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: "varying vec3 vC; void main() { gl_FragColor = vec4(vC, 1.0); }",
  });

/** The finished piece as one thing to draw, with its lamps in it. */
export const meshOf = (y: Yard, body: MeshStandardMaterial, lamps: ShaderMaterial | MeshBasicMaterial): Mesh => {
  const mesh = new Mesh(y.body.geometry(), body);
  mesh.castShadow = mesh.receiveShadow = true;
  if (y.lamps.pos.length) mesh.add(new Mesh(y.lamps.geometry(), lamps));
  return mesh;
};


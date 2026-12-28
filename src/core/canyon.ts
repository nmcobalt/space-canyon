import { ARENA_LONG, Course, ROW, SEGMENT, type Row } from "./course";
import { clamp, hash, hash01, lerp, noise1, noise2, rng, smoothstep } from "./noise";

/** Points of a row, counted from the middle: the last one of the floor, and the last one of the wall. */
export const FLOOR = 6;
export const WALL = 20;
export const TOP = 9;
const SIDE = FLOOR + WALL + TOP;
const COLS = SIDE * 2 + 1;

/**
 * One stretch of canyon has one idea. "stacks": a forest of pillars. "island": something big in the middle, and a lane on
 * either side of it. "cover": the way leads through solid rock, or right through an iceberg.
 */
export type SegmentKind = "calm" | "spires" | "arches" | "slot" | "leaners" | "stacks" | "island" | "cover";

/** A part of the way with a roof over it, from and to. */
export interface Cover {
  from: number;
  to: number;
}

/** What it is made of: red rock with a river, the bare dust of a moon, ice on a cold sea, or the wet stone of a cave. */
export type Ground = "desert" | "moon" | "ice" | "cave";

/** How far below its banks the river runs. */
const BED = 1.7;

const TOP_OFFSETS = [7, 18, 38, 72, 125, 200, 310, 470, 700];

/** How high the ground lies where rocks have fallen on a moon, with the craters on a grid of `size` metres. */
const craters = (seed: number, x: number, z: number, size: number): number => {
  const [i, j] = [Math.floor(x / size), Math.floor(z / size)];
  let h = 0;
  for (let a = i - 1; a <= i + 1; a++)
    for (let b = j - 1; b <= j + 1; b++) {
      if (hash01(seed, a, b) < 0.45) continue;
      const r = size * lerp(0.16, 0.46, hash01(seed + 1, a, b) ** 1.6);
      const far = Math.hypot(x - (a + 0.3 + 0.4 * hash01(seed + 2, a, b)) * size, z - (b + 0.3 + 0.4 * hash01(seed + 3, a, b)) * size) / r;
      if (far > 1.7) continue;
      // A bowl, its rim, and the slope outside it.
      h += r * (far < 1 ? lerp(-0.26, 0.1, far * far) : 0.1 * (1 - (far - 1) / 0.7) ** 2);
    }
  return h;
};

/** The canyon as rock. */
export class Canyon extends Course {
  constructor(
    seed: number,
    danger = 0,
    readonly material: Ground = "desert",
    easy = false,
  ) {
    super(seed, COLS, 20 + (hash(seed, 13) % 4), FLOOR + WALL + 4, danger, easy);
  }

  /** 0 in the canyon .. 1 where it has opened out into the plain that it begins at. */
  protected plain(d: number): number {
    return smoothstep(10, 230, -d);
  }

  leash(d: number): number {
    return Math.max(420, this.halfWidth(d) + 160) + 900 * this.plain(d);
  }

  protected over(x: number, y: number, d: number): boolean {
    const over = y - this.floor(d) - this.rim(d);
    return over > 20 || (over > -35 && Math.abs(x - this.centre(d)) > this.halfWidth(d) + 110 * Math.hypot(1, this.slope(d)));
  }

  narrow(k: number): boolean {
    return this.segment(k) === "slot";
  }

  /** The middle of a ledge in the wall: `tier` 1 is the lowest. */
  ledge(d: number, side: number, tier: number): { x: number; y: number; d: number } {
    const i = Math.round(d / ROW);
    const row = this.row(i);
    const c = SIDE + side * (FLOOR + (tier * WALL) / 4);
    return { x: (row.x[c]! + row.x[c - side]!) / 2, y: (row.y[c]! + row.y[c - side]!) / 2, d: i * ROW };
  }

  private plan?: SegmentKind[];

  segment(k: number): SegmentKind {
    this.plan ??= this.design();
    return this.plan[k] ?? "calm";
  }

  /** The parts with a roof over them. */
  get covers(): Cover[] {
    const list: Cover[] = [];
    for (let k = 0; k <= this.last; k++) {
      if (this.segment(k) !== "cover") continue;
      const first = k;
      while (this.segment(k + 1) === "cover") k++;
      list.push({ from: first * SEGMENT + 60, to: (k + 1) * SEGMENT - 60 });
    }
    return list;
  }

  /** What comes after what: never the same thing twice in a row, and a long way under cover once on every course. */
  private design(): SegmentKind[] {
    const rand = rng(hash(this.seed + 11, 1));
    const plan: SegmentKind[] = Array.from({ length: this.last + 1 }, () => "calm");
    const free = this.last - 2;
    const cave = this.material === "cave";
    if (!cave) {
      const long = 4 + Math.floor(rand() * (free - 8));
      for (let n = 0; n < 3; n++) plan[long + n] = "cover";
      // And a short one, well away from it.
      const short = long > free / 2 ? 2 + Math.floor(rand() * (long - 5)) : long + 5 + Math.floor(rand() * (free - long - 5));
      if (short > 1 && short <= free && Math.abs(short - long - 1) > 3) plan[short] = "cover";
    }
    const kinds: [SegmentKind, number][] = [["calm", 0.6], ["spires", 1], ["arches", 1], ["leaners", 1], ["slot", 1.1], ["island", 1], ["stacks", cave ? 0 : 1.1]];
    for (let k = 2; k <= free; k++) {
      if (plan[k] === "cover") continue;
      const near = [plan[k - 1], plan[k - 2], plan[k + 1]];
      const fit = kinds.filter(([kind]) => {
        // A slot needs a breather before it and after it, and neither at the start nor at a mouth in the rock.
        if (kind === "slot") return k > 3 && !near.includes("slot") && !near.includes("cover") && !["island", "stacks"].includes(plan[k - 1]!);
        if (near[0] === "slot") return kind === "calm" || kind === "arches";
        return kind !== near[0] && (kind !== near[1] || kind === "calm");
      });
      let at = rand() * fit.reduce((sum, [, much]) => sum + much, 0);
      plan[k] = (fit.find(([, much]) => (at -= much) <= 0) ?? fit[0]!)[0];
    }
    return plan;
  }

  centre(d: number): number {
    return lerp(this.winding(d), this.winding(this.length), this.still(d));
  }

  /** 0 .. 1: around the core it stops winding, and the ground is level. */
  private still(d: number): number {
    return smoothstep(this.length - ARENA_LONG, this.length - ARENA_LONG * 0.45, d);
  }

  private winding(d: number): number {
    const s = this.seed;
    const start = smoothstep(150, 900, d);
    const wild = 0.75 + 0.35 * this.difficulty(d);
    return start * wild * (noise1(s + 1, d / 760) * 260 + noise1(s + 2, d / 330) * 62);
  }

  floor(d: number): number {
    return lerp(this.rolling(d), this.rolling(this.length), this.still(d));
  }

  private rolling(d: number): number {
    // The sea lies level.
    if (this.material === "ice") return 0;
    return noise1(this.seed + 3, d / 640) * 26 + noise1(this.seed + 4, d / 210) * 6;
  }

  /** Half the width of the river, and how far its middle lies beside that of the canyon. */
  river(d: number): { half: number; off: number } {
    const w = this.halfWidth(d);
    const half = Math.min(6.2 + noise1(this.seed + 7, d / 120) * 1.8, w * 0.42);
    const room = clamp(w * 0.62 - half - 4, 0, 26);
    return { half, off: (noise1(this.seed + 8, d / 170) * 1.5 + noise1(this.seed + 9, d / 70) * 0.5) * room };
  }

  rim(d: number): number {
    return lerp(this.high(d), 3, this.plain(d));
  }

  /** Height of the walls, as if they went on for ever. */
  protected high(d: number): number {
    if (this.material === "ice") return 112 + noise1(this.seed + 5, d / 700) * 34;
    return 150 + noise1(this.seed + 5, d / 900) * 38;
  }

  ceiling(d: number): number {
    return this.floor(d) + this.high(d) + 70 + 400 * this.plain(d);
  }

  /** Half the clear width at the floor, square to the way it runs. */
  halfWidth(d: number): number {
    const wide = 47 + noise1(this.seed + 6, d / 380) * 11 - 13 * this.difficulty(d) + 430 * this.plain(d) ** 2;
    const k = Math.floor(d / SEGMENT);
    const kind = this.segment(k);
    // The special width of a stretch fades out towards its ends.
    const t = d / SEGMENT - k;
    const inside = smoothstep(0.05, 0.3, t) * (1 - smoothstep(0.7, 0.95, t));
    if (kind === "slot") return wide + (9.5 - wide) * inside;
    if (kind === "spires" || kind === "leaners" || kind === "cover") return wide + Math.max(0, 44 - wide) * inside;
    if (kind === "stacks") return wide + Math.max(0, 60 - wide) * inside;
    if (kind === "island") return wide + Math.max(0, (this.sealed ? 66 : 80) - 8 * this.difficulty(d) - wide) * inside;
    return this.arena(d, wide);
  }

  /** The points of the floor, from the middle to one wall that stands `w` metres from it. */
  protected bottom(d: number, side: number, w: number, put: (n: number, off: number, h: number) => void): void {
    const { material, seed: s } = this;
    const cx = this.centre(d);
    const fy = this.floor(d);
    const stretch = Math.hypot(1, this.slope(d));
    const river = this.river(d);
    const bed = river.half * stretch;
    const mid = river.off * stretch;
    const wet = material === "desert" || material === "cave";
    for (let j = 0; j <= FLOOR; j++) {
      if (material === "ice") {
        put(j, (j / FLOOR) * w, fy);
        continue;
      }
      if (wet && j < 3) {
        // The river, and its bank.
        const off = side * mid + [0, bed, bed + 2.4 * stretch][j]!;
        put(j, off, j < 2 ? fy - BED : fy + noise2(s + 20, (cx + side * off) / 17, d / 17) * 0.7);
        continue;
      }
      const from = side * mid + bed + 2.4 * stretch;
      const u = wet ? lerp(from / w, FLOOR / (FLOOR + 0.6), (j - 2) / (FLOOR - 2)) : j / (FLOOR + 0.6);
      const wx = cx + side * u * w;
      const bumps = noise2(s + 20, wx / 17, d / 17) * 1.6;
      const holes = material === "moon" ? craters(s + 50, wx, d, 46) * smoothstep(9, 30, w) : 0;
      // It rises towards the walls: on a moon less so where it is narrow, or that would make a ditch of it.
      const up = material === "moon" ? 7 * smoothstep(6, 34, w) : 7;
      put(j, u * w, fy + bumps + holes + Math.abs(u) ** 4 * up);
    }
  }

  protected make(d: number): Row {
    const s = this.seed;
    const x = new Float32Array(COLS);
    const y = new Float32Array(COLS);
    const cx = this.centre(d);
    const stretch = Math.hypot(1, this.slope(d));
    const fy = this.floor(d);
    const w = this.halfWidth(d) * stretch;
    const H = this.rim(d);

    const { material } = this;

    for (const side of [-1, 1]) {
      const put = (n: number, off: number, h: number): void => {
        x[SIDE + side * n] = cx + side * off;
        y[SIDE + side * n] = h;
      };
      const ss = s + (side > 0 ? 500 : 900);
      this.bottom(d, side, w, put);
      // Buttresses: big ribs that come out of the wall, never into the clear width.
      const rib = (Math.abs(noise1(ss + 1, d / 85)) * 22 + Math.abs(noise1(ss + 2, d / 31)) * 8) * (material === "moon" ? 1.5 : 1);
      // Ice breaks off steep. On a moon the walls are old, and have slid down.
      const lean = (34 + noise1(ss + 3, d / 260) * 20) * { desert: 1, cave: 1, moon: 2.7, ice: 0.55 }[material];
      const steps = 4;
      // How much of a step out its steep part takes.
      const slant = { desert: 0.12, cave: 0.12, moon: 0.62, ice: 0.1 }[material];
      let rimOff = 0;
      let rimY = 0;
      for (let j = 1; j <= WALL; j++) {
        const v = j / WALL;
        // Strata: a steep face, then a ledge.
        const n = Math.min(steps - 1, Math.floor(v * steps - 1e-6));
        const f = v * steps - n;
        const face = f <= 0.8 ? (f / 0.8) * slant : slant + ((f - 0.8) / 0.2) * (1 - slant);
        // At the foot of a moon's walls the dust has piled up into a slope that starts gently.
        const h = f <= 0.8 ? (f / 0.8) ** (material === "moon" && !n ? 1.8 : 1) * 0.93 : 0.93 + ((f - 0.8) / 0.2) * 0.07;
        const hh = fy + { desert: 6, cave: 6, moon: 4, ice: 0 }[material] * (1 - this.plain(d)) + ((n + h) / steps) * H;
        // Ice comes off in slabs: whole pieces of the wall stand farther out than their neighbours.
        const rough =
          material === "ice"
            ? (hash01(ss + 30, Math.floor((d + n * 13) / 33), n) * 10 + hash01(ss + 31, Math.floor(d / 12 + n * 0.5), n) * 3.4) * (n ? 1 : 0.6)
            : (noise2(ss + 30, d / 21, hh / 15) + 1) * 4.2 + (noise2(ss + 31, d / 9, hh / 8) + 1) * 1.5;
        rimOff = w + ((n + face) / steps) * lean * stretch + rib * (0.35 + 0.65 * v) + rough;
        rimY = hh + noise2(ss + 32, d / 26, j) * (material === "ice" ? 0.8 : 2);
        put(FLOOR + j, rimOff, rimY);
      }
      for (let j = 1; j <= TOP; j++) {
        const o = TOP_OFFSETS[j - 1]!;
        // Away from the edge the ribs of the wall die out, or every row would leave a stripe across the plain.
        const off = rimOff + o + (w + lean * stretch + 22 - rimOff) * smoothstep(10, 90, o);
        const wx = cx + side * off;
        const roll = noise2(s + 40, wx / 60, d / 60) * 5 + noise2(s + 41, wx / 170, d / 170) * 14;
        // Far off, tables of rock stand on the plain. On a moon there are craters instead, and on the ice pointed hills.
        const far =
          material === "moon"
            ? craters(s + 42, wx, d, 190) * smoothstep(20, 90, o) * 0.9 + smoothstep(0.1, 0.8, noise2(s + 43, wx / 420, d / 420)) * 130 * smoothstep(160, 420, o)
            : material === "ice"
              ? Math.max(0, noise2(s + 42, wx / 190, d / 190)) ** 1.5 * 170 * smoothstep(60, 260, o)
              : smoothstep(0.12, 0.3, noise2(s + 42, wx / 260, d / 260)) * 95 * smoothstep(60, 220, o);
        put(FLOOR + WALL + j, off, rimY + (fy + 6 * (1 - this.plain(d)) + H - rimY) * smoothstep(10, 60, o) + (roll + far) * smoothstep(0, 40, o));
      }
    }
    return { x, y };
  }
}

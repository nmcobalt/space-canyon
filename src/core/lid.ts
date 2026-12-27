import { FLOOR, WALL, type Canyon, type Cover } from "./canyon";
import { between, ROW, type Row } from "./course";
import { clamp, lerp, noise1, noise2, smoothstep } from "./noise";

/** Pieces that a row of the underside is cut into, and as many on top. */
const CUTS = 14;
/** Points of a closed row: along the underside from right to left, and back over the top. */
export const LID_COLS = CUTS * 2 + 3;

/** 0 in the open .. 1 deep inside: how far this place is under cover, `t` from -1 at the left wall to 1. */
const deep = (canyon: Canyon, c: Cover, d: number, t: number): number => {
  // The mouths are ragged.
  const ragged = noise1(canyon.seed + 47, t * 2.3 + c.from) * 16 + noise1(canyon.seed + 48, t * 7 + c.from) * 6;
  return clamp((Math.min(d - c.from, c.to - d) + ragged - 22) / 46, 0, 1);
};

/** Metres of air between the floor and the roof, well inside. */
const clear = (canyon: Canyon, d: number, t: number): number => {
  const s = canyon.seed + 40;
  const round = 1 - t * t;
  // At the sides it has to meet the walls below their edge.
  return Math.min(84 + 14 * round + noise1(s, d / 130) * 9, canyon.rim(d) - 12 + 26 * round) + noise2(s + 1, t * 2.6, d / 34) * 6 + noise2(s + 2, t * 7, d / 13) * 2.4;
};

/** How dark it is under a roof, 0 .. 1. */
export const shadeOf = (covers: readonly Cover[], d: number): number => {
  const c = covers.find((o) => d > o.from && d < o.to);
  return c ? smoothstep(0, 110, Math.min(d - c.from, c.to - d)) : 0;
};

/** x of its ends: it reaches into the rock on both sides. */
const edges = (canyon: Canyon, d: number): [number, number] => [canyon.perch(d, -1, FLOOR + WALL + 1).x, canyon.perch(d, 1, FLOOR + WALL + 1).x];

/** Height of the roof over the floor at `x`, for what hangs from it. */
export const roofOver = (canyon: Canyon, d: number, x: number): number => {
  const [l, r] = edges(canyon, d);
  return clear(canyon, d, clamp((2 * (x - l)) / (r - l) - 1, -1, 1));
};

/**
 * What lies across the canyon from one edge to the other: a part of the plain that the river went under, or a whole
 * iceberg. It is made of closed rows, and it is as solid as the walls.
 */
export class Lid {
  private rows = new Map<number, Row>();
  readonly first: number;
  readonly last: number;

  constructor(
    readonly canyon: Canyon,
    readonly cover: Cover,
  ) {
    this.first = Math.ceil(cover.from / ROW);
    this.last = Math.floor(cover.to / ROW);
  }

  row(i: number): Row {
    let r = this.rows.get(i);
    if (!r) this.rows.set(i, (r = this.make(i * ROW)));
    return r;
  }

  forget(from: number, to: number): void {
    for (const i of this.rows.keys()) if (i < from || i > to) this.rows.delete(i);
  }

  private make(d: number): Row {
    const { canyon } = this;
    const { seed, material } = canyon;
    const x = new Float32Array(LID_COLS);
    const y = new Float32Array(LID_COLS);
    const fy = canyon.floor(d);
    const H = canyon.rim(d);
    const [l, r] = edges(canyon, d);
    for (let j = 0; j <= CUTS; j++) {
      const t = 1 - (2 * j) / CUTS;
      const at = lerp(l, r, (t + 1) / 2);
      const e = deep(canyon, this.cover, d, t);
      const under = clear(canyon, d, t);
      const round = 1 - t * t;
      const hill = material === "ice" ? 10 + round * (30 + noise2(seed + 43, t * 1.6, d / 95) * 34) + noise2(seed + 44, t * 5, d / 28) * 7 : round * (7 + noise2(seed + 43, t * 1.8, d / 80) * 9) + noise2(seed + 44, t * 6, d / 24) * 2;
      // Where it begins it is a thin edge, half way up.
      const lip = lerp(under, H, 0.45) + noise1(seed + 49, t * 3 + d / 40) * 5;
      x[j] = at;
      y[j] = fy + lerp(lip - 1.5, under, Math.sqrt(e));
      const k = LID_COLS - 2 - j;
      x[k] = at;
      y[k] = fy + lerp(lip + 1.5, Math.max(H + hill * (1 - Math.abs(t) ** 6), under + 14 * round), Math.sqrt(e) * (2 - Math.sqrt(e)));
    }
    x[LID_COLS - 1] = x[0]!;
    y[LID_COLS - 1] = y[0]!;
    return { x, y };
  }

  /** Metres from a point to it, below 0 inside, with the way out in `out`. */
  distance(px: number, py: number, pz: number, out: { x: number; y: number; z: number }): number {
    const from = this.first * ROW;
    const to = this.last * ROW;
    const d = clamp(-pz, from, to);
    const i = Math.min(this.last - 1, Math.floor(d / ROW));
    const near = between(this.row(i), this.row(i + 1), d / ROW - i, px, py, out);
    const gap = Math.abs(d + pz);
    if (!gap) return near;
    // Before it or behind it.
    const flat = Math.max(near, 0);
    const all = Math.hypot(flat, gap);
    out.x *= flat / all;
    out.y *= flat / all;
    out.z = (-pz < from ? gap : -gap) / all;
    return all;
  }

  /** Height of its top at this place, or nothing where it is not. */
  top(px: number, pz: number): number | undefined {
    const i = Math.round(-pz / ROW);
    if (i < this.first || i > this.last) return undefined;
    const { x, y } = this.row(i);
    const j = clamp(Math.round(((x[0]! - px) / (x[0]! - x[CUTS]!)) * CUTS), 0, CUTS);
    return px > x[0]! || px < x[CUTS]! ? undefined : y[LID_COLS - 2 - j]!;
  }
}

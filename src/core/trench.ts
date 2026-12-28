import { Course, SEGMENT, type Row } from "./course";
import { hash, hash01, lerp } from "./noise";

/** One stretch of trench has one idea. */
export type TrenchKind = "run" | "corner" | "bridges" | "towers" | "battery" | "gate";

/** What comes first, so that everything is met once before it gets hard. */
const INTRO: TrenchKind[] = ["run", "bridges", "corner", "battery", "run", "gate", "towers", "corner"];

/** Height of the two ledges along the walls, and of the ship's skin above. */
export const LEDGES = [26, 54] as const;
export const DECK = 84;
/** Metres from the foot of the wall to the middle of each ledge. */
export const LEDGE_OUT = [3.4, 9] as const;

const SIDE = 18;
const COLS = SIDE * 2 + 1;
/** From the edge of the trench out over the skin of the ship, which curves away. */
const SKIN: [number, number][] = [[14, 0], [40, 1.5], [90, 1.5], [96, 6], [190, 5], [320, -8], [480, -40], [680, -110]];

/** How much higher than its edge the skin is, so many metres out from it. */
export const skinAt = (off: number): number => {
  let [x0, y0] = [0, 0];
  for (const [x, y] of SKIN) {
    if (off < x) return lerp(y0, y, (off - x0) / (x - x0));
    [x0, y0] = [x, y];
  }
  return y0;
};

/** A bend in the middle line: the slope it has before and after it. */
export interface Bend {
  d: number;
  x: number;
  before: number;
  after: number;
}

/**
 * A trench in the skin of a ship so big that it has a horizon. It runs dead straight, then turns at once: the
 * middle line is a chain of straight pieces, and the walls are that chain moved to the side, corners included.
 */
export class Trench extends Course {
  /** The bow of the ship: from here it falls away. */
  override readonly back: number = -120;
  /** x of the middle where each stretch begins. Every stretch begins and ends running straight along the ship. */
  private starts = [0];

  constructor(seed: number, danger = 0, cols = COLS, easy = false) {
    super(seed, cols, 19 + (hash(seed, 13) % 4), 11 + 2, danger, easy);
  }

  leash(d: number): number {
    return this.halfWidth(d) + 41 + 900 * this.bow(d);
  }

  protected over(_x: number, y: number): boolean {
    return y > DECK + 7;
  }

  narrow(k: number): boolean {
    return this.kind(k) === "gate";
  }

  kind(k: number): TrenchKind {
    if (k < 1 || k >= this.last - 1) return "run";
    if (k <= INTRO.length) return INTRO[k - 1]!;
    // A gate can be seen from afar, so what comes before it is straight and open.
    if (this.isGate(k)) return "gate";
    if (this.isGate(k + 1)) return "run";
    const roll = hash01(this.seed + 21, k);
    if (roll < 0.34) return "corner";
    if (roll < 0.56) return "bridges";
    if (roll < 0.76) return "towers";
    return "battery";
  }

  private isGate(k: number): boolean {
    return k > INTRO.length + 1 && k < this.last - 1 && k % 3 === 0 && hash01(this.seed + 22, k) < 0.5;
  }

  /** The turns of a stretch: how far into it, and the slope from there on. */
  private turns(k: number): [number, number][] {
    if (this.kind(k) !== "corner") return [];
    const hard = this.difficulty(k * SEGMENT);
    const steep = lerp(0.95, 1.3, hard) + hash01(this.seed + 24, k) * 0.2;
    // It does not wander off to one side for ever.
    const drift = this.start(k);
    const way = Math.abs(drift) > 500 ? -Math.sign(drift) : hash01(this.seed + 23, k) < 0.5 ? -1 : 1;
    const s = steep * way;
    const roll = hash01(this.seed + 25, k);
    if (hard < 0.12 || roll < 0.4) return [[0.22, s], [0.7, 0]];
    // Round a block and back, with or without a straight piece in between.
    if (roll < 0.75) return [[0.14, s], [0.38, 0], [0.6, -s], [0.84, 0]];
    return [[0.16, s], [0.5, -s], [0.84, 0]];
  }

  private bends(k: number): Bend[] {
    if (k < 0) return [];
    let x = this.start(k);
    let d = k * SEGMENT;
    let slope = 0;
    return this.turns(k).map(([t, after]) => {
      const to = (k + t) * SEGMENT;
      x += slope * (to - d);
      d = to;
      const bend = { d, x, before: slope, after };
      slope = after;
      return bend;
    });
  }

  private start(k: number): number {
    const known = this.starts;
    while (known.length <= k) {
      const i = known.length - 1;
      const last = this.bends(i).at(-1);
      known.push(last ? last.x : known[i]!);
    }
    return known[Math.max(0, k)]!;
  }

  private near = new Map<number, Bend[]>();

  /** How far along a line `off` metres to the side turns, for a bend of the middle one. */
  turnsAt(b: Bend, off: number): number {
    const h1 = Math.hypot(1, b.before);
    const h2 = Math.hypot(1, b.after);
    return b.d - (off * (b.before / h1 + b.after / h2)) / (1 + (1 + b.before * b.after) / (h1 * h2));
  }

  /** x of the line that runs `off` metres to the side of the middle one, everywhere the same distance from it. */
  line(d: number, off: number): number {
    const k = Math.max(0, Math.floor(d / SEGMENT));
    let bends = this.near.get(k);
    if (!bends) this.near.set(k, (bends = [...this.bends(k - 1), ...this.bends(k), ...this.bends(k + 1)]));
    let x = this.start(k - 1) + off;
    for (const b of bends) {
      // Where the two moved pieces meet: along the line that halves the corner.
      const h1 = Math.hypot(1, b.before);
      const h2 = Math.hypot(1, b.after);
      const fold = 1 + (1 + b.before * b.after) / (h1 * h2);
      const at = this.turnsAt(b, off);
      if (at > d) break;
      x = b.x + (off * (1 / h1 + 1 / h2)) / fold + b.after * (d - at);
    }
    return x;
  }

  centre(d: number): number {
    return this.line(d, 0);
  }

  override side(d: number, s: number): number {
    return this.line(d, s * this.halfWidth(d));
  }

  override open(d: number): boolean {
    const kind = this.kind(Math.floor(d / SEGMENT));
    return super.open(d) && (kind === "run" || kind === "battery");
  }

  floor(_d?: number): number {
    return 0;
  }

  rim(_d?: number): number {
    return DECK;
  }

  /** The ship's own shield lies right above its skin. */
  ceiling(d = 0): number {
    return DECK + 16 + 500 * this.bow(d);
  }

  halfWidth(d: number): number {
    return this.arena(d, lerp(37, 30, this.difficulty(d)));
  }

  /** The turns between `from` and `to`, for the signs on their outer walls. */
  bendsBetween(from: number, to: number): Bend[] {
    const all: Bend[] = [];
    for (let k = Math.max(0, Math.floor(from / SEGMENT)); k <= to / SEGMENT; k++) all.push(...this.bends(k));
    return all.filter((b) => b.d >= from && b.d < to);
  }

  override forget(from: number, to: number): void {
    super.forget(from, to);
    if (this.near.size > 30) this.near.clear();
  }

  /** Whole bays of the wall stand a little farther back. */
  protected bay(d: number, side: number, tier: number): number {
    return [0, 0, 1.4, 2.6][Math.floor(hash01(this.seed + 30 + tier, Math.floor(d / 30), side + 2) * 4)]!;
  }

  protected make(d: number): Row {
    const x = new Float32Array(COLS);
    const y = new Float32Array(COLS);
    const w = this.halfWidth(d);
    for (const side of [-1, 1]) {
      const back = (tier: number): number => this.bay(d, side, tier);
      const a = back(0);
      const b = back(1);
      const profile: [number, number][] = [
        [0, -3],
        [4, -3],
        [5, 0],
        [w - 7, 0],
        [w - 6, 2.5],
        [w + a, 2.5],
        [w + 0.8 + a, LEDGES[0]],
        [w + 6 + b, LEDGES[0]],
        [w + 6.8 + b, LEDGES[1]],
        [w + 11.5, LEDGES[1]],
        [w + 12.3, DECK - 2],
      ];
      profile.forEach(([off, h], j) => {
        x[SIDE + side * j] = this.line(d, side * off);
        y[SIDE + side * j] = h;
      });
      const edge = this.line(d, side * (w + 12.3));
      SKIN.forEach(([off, h], j) => {
        x[SIDE + side * (profile.length + j)] = edge + side * off;
        y[SIDE + side * (profile.length + j)] = DECK + h;
      });
    }
    const fall = 1500 * this.bow(d) ** 2;
    if (fall) for (let c = 0; c < COLS; c++) y[c]! -= fall;
    return { x, y };
  }
}

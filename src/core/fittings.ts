import type { Box } from "./boxes";
import { SEGMENT } from "./course";
import { KIND } from "./houses";
import type { Door } from "./door";
import { hash, lerp, noise2, rng } from "./noise";
import type { Mount } from "./structures";
import { DECK, LEDGES, skinAt, type Trench } from "./trench";
import type { Tunnel } from "./tunnel";

/** A block of what covers the walls, the floor and the skin of the giant ship: what it is (`KIND`), its shade, and how much its top is pulled in. */
export interface Fit extends Box {
  kind: number;
  tone: number;
  taper: number;
}

export interface Fittings {
  /** Can be hit. */
  solid: Fit[];
  /** So thin or so far out that nobody hits it. */
  small: Fit[];
  /** The solid ones again, by where they are along the way: `CELL` metres each. */
  cells: Fit[][];
  /** Free places out on the skin, for masts and domes. */
  plots: { x: number; y: number; d: number }[];
}

/** Metres of the way that are fitted out at once. */
export const PART = 210;
const CELL = 15;
/** Nothing solid stands farther from the ship's own walls than this, and a cell knows of what is as near as this. */
export const FITTED = 13;

type Rand = () => number;
const pick = <T>(rand: Rand, list: readonly T[]): T => list[Math.floor(rand() * list.length)]!;

/** Everything on the walls of part `p` of the way. `mounts`: the guns in it and close to it, which have to see past all this. */
export const fittingsOf = (trench: Trench, p: number, tunnels: readonly Tunnel[], mounts: readonly Mount[], door?: Door): Fittings => {
  const out: Fittings = { solid: [], small: [], cells: Array.from({ length: PART / CELL }, () => []), plots: [] };
  const from = p * PART;
  if (from < 0) return out;
  const rand = rng(hash(trench.seed + 83, p));
  const tmp = { x: 0, y: 0, z: 0 };
  const { sealed } = trench;
  const end = trench.length - 330;
  const bends = trench.bendsBetween(from - PART, from + 2 * PART);

  /**
   * A block between `a` and `b` metres to the side of the middle (below 0: left), from `y0` to `y1`, around `d` and
   * `long` metres long, turned the way the trench runs there. None in the middle of a turn, in a tunnel or before a gun.
   */
  const put = (d: number, a: number, b: number, y0: number, y1: number, long: number, kind: number, tone = rand(), taper = 0, solid = true): boolean => {
    if (d - long / 2 < from || d + long / 2 > from + PART) return false;
    const off = (a + b) / 2;
    const reach = long / 2 + 2;
    const [x0, x, x1] = [trench.line(d - reach, off), trench.line(d, off), trench.line(d + reach, off)];
    if (Math.abs(x0 + x1 - 2 * x) > 0.3) return false;
    if (door && Math.abs(d - door.d) < 14 + long / 2) return false;
    const wide = Math.abs(b - a);
    const y = (y0 + y1) / 2;
    const size = Math.max(wide, y1 - y0, long) / 2 + 1.5;
    for (const t of tunnels) if (t.near(d, size) && t.air(x, y, -d, tmp) > -size) return false;
    if (solid && y1 > 5) {
      const inner = Math.min(Math.abs(a), Math.abs(b));
      for (const m of mounts) {
        // A gun looks along the trench and into it: nothing taller than its foot between it and the middle.
        const far = Math.abs(-m.z - d) - long / 2;
        if (far > 70 || y1 < m.y - 0.8 || y0 > m.y + 14) continue;
        const its = m.x - trench.centre(-m.z);
        if (Math.sign(its) !== Math.sign(off) && Math.abs(its) > 12) continue;
        if (far < 5 || inner < Math.abs(its) + 2.5) return false;
      }
    }
    const fit: Fit = { x, y, z: -d, hx: wide / 2, hy: (y1 - y0) / 2, hz: long / 2, yaw: -Math.atan((x1 - x0) / (2 * reach)), kind, tone, taper };
    if (!solid) out.small.push(fit);
    else {
      out.solid.push(fit);
      const c0 = Math.floor((d - long / 2 - FITTED - from) / CELL);
      const c1 = Math.floor((d + long / 2 + FITTED - from) / CELL);
      for (let c = Math.max(0, c0); c <= Math.min(out.cells.length - 1, c1); c++) out.cells[c]!.push(fit);
    }
    return true;
  };
  const thin = (d: number, a: number, b: number, y0: number, y1: number, long: number, kind: number, tone = rand()): boolean => put(d, a, b, y0, y1, long, kind, tone, 0, false);

  /** Where something stands in the way there is no room to give away: nothing sticks out of the walls. */
  const tight = (d: number): boolean => ["bridges", "towers", "gate"].includes(trench.kind(Math.floor(d / SEGMENT)));

  /** One after the other along the way, with a gap now and then. */
  const along = (fill: number, short: number, most: number, gap: number, make: (d: number, long: number) => void): void => {
    for (let d = from + 0.3; d < from + PART - short; ) {
      const long = Math.min(from + PART - 0.3 - d, lerp(short, most, rand() ** 1.6));
      if (rand() < fill) make(d + long / 2, long);
      d += long + gap * (0.3 + rand());
    }
  };
  /** Whether the arrows of a turn are on this side of the way here. They have to be seen. */
  const arrows = (d: number, side: number): boolean =>
    bends.some((b) => {
      const at = trench.turnsAt(b, side * trench.halfWidth(b.d));
      return side === -Math.sign(b.after - b.before) && d > at - 12 && d < at + 75;
    });

  /** What a machine on a ledge has on it: a set-back top, slabs on its face, lamps, a mast. `s`: the side it is on. */
  const dress = (d: number, s: number, front: number, back: number, y0: number, y1: number, long: number): void => {
    const [deep, high] = [back - front, y1 - y0];
    if (high > 5) {
      const n = Math.floor(long / 3.2);
      for (let i = 0; i < n; i++) {
        if (rand() < 0.45) continue;
        const e = d - long / 2 + ((i + 0.5) / n) * long;
        const y = y0 + 1.2 + rand() * (high - 3.4);
        const roll = rand();
        thin(e, s * (front - 0.35), s * (front + 0.2), y, y + (roll < 0.4 ? 0.5 : 1 + rand() * 2.4), roll < 0.4 ? (long / n) * 0.9 : (long / n) * 0.55, roll < 0.7 ? KIND.plain : pick(rand, [KIND.vent, KIND.ribs]), 0.15 + rand() * 0.6);
      }
      // A line of light along its foot or its top.
      if (rand() < 0.35) {
        const y = y0 + (rand() < 0.5 ? 0.8 : high - 1);
        thin(d, s * (front - 0.12), s * front, y, y + 0.2, long * 0.8, KIND.lamp, rand() < 0.6 ? 0.5 : 0);
      }
    }
    const n = 1 + Math.floor((long * deep) / 22);
    for (let i = 0; i < n; i++) {
      const [hx, hz] = [deep * (0.1 + rand() * 0.22), Math.min(long * 0.3, 0.6 + rand() * 1.8)];
      const mid = lerp(front + hx, back - hx, rand());
      thin(d + (rand() - 0.5) * (long - hz * 2), s * (mid - hx), s * (mid + hx), y1 - 0.1, y1 + 0.5 + rand() * 0.9, hz * 2, pick(rand, [KIND.plain, KIND.vent, KIND.ribs]), 0.2 + rand() * 0.6);
    }
    if (rand() < 0.16) {
      const e = d + (rand() - 0.5) * long * 0.7;
      const h = 3 + rand() * 5;
      thin(e, s * (back - 1.1), s * (back - 0.9), y1, y1 + h, 0.2, KIND.plain, 0.3);
      thin(e, s * (back - 1.25), s * (back - 0.75), y1 + h, y1 + h + 0.4, 0.5, KIND.lamp, 2);
    }
  };
  const FACES = [KIND.hull, KIND.hull, KIND.offices, KIND.offices, KIND.works, KIND.ribs, KIND.vent, KIND.hull] as const;

  for (const s of [-1, 1]) {
    // The foot of the wall: a shelf with pumps and tanks, and low blocks on the floor with lanes between them.
    along(0.74, 3, 13, 1.2, (d, long) => {
      const w = trench.halfWidth(d);
      const h = 2.5 + 1.2 + rand() ** 2 * 6;
      const front = w - 4.8 + rand() * 1.8;
      if (put(d, s * front, s * (w + 1), 2, h, long, pick(rand, [KIND.ribs, KIND.hull, KIND.works, KIND.vent, KIND.cargo]), rand(), rand() < 0.2 ? 0.3 : 0)) dress(d, s, front, w, 2.5, h, long);
    });
    const bands = trench.halfWidth(from) > 33 ? 3 : 2;
    for (let i = 0; i < bands; i++)
      along(0.62, 4, 15, 3.5, (d, long) => {
        if (d < 40 || d > end) return;
        const w = trench.halfWidth(d);
        const [a, b] = [lerp(9, w - 9.5, i / bands), lerp(9, w - 9.5, (i + 1) / bands) - 1.8];
        const h = 0.7 + rand() ** 2.5 * 3.2;
        const inner = a + rand() * (b - a) * 0.3;
        if (!put(d, s * inner, s * b, -0.3, h, long, pick(rand, [KIND.hull, KIND.ribs, KIND.vent, KIND.plain, KIND.works]), rand() * 0.7)) return;
        if (rand() < 0.5) put(d + (rand() - 0.5) * long * 0.4, s * lerp(inner, b, 0.3), s * lerp(inner, b, 0.7), h, h + 0.5 + rand() * 1.2, long * 0.4, pick(rand, [KIND.vent, KIND.plain, KIND.ribs]));
        for (const e of [-1, 1]) if (rand() < 0.3) thin(d + e * (long / 2 - 0.4), s * inner, s * (inner + 0.35), h, h + 0.35, 0.35, KIND.lamp, rand() < 0.2 ? 2 : 0.5);
      });

    // The lowest wall: slabs that stand out of it, in three rows, and a skin of small plates between them.
    for (const [y0, y1] of [[6.5, 11.6], [12.6, 18.2], [19, 24.4]] as const)
      along(0.6, 3, 15, 2.2, (d, long) => {
        const w = trench.halfWidth(d);
        const [low, high] = [lerp(y0, y1, rand() * 0.3), lerp(y1, y0, rand() * 0.3)];
        const front = tight(d) ? w + 0.1 + rand() * 0.6 : w - 0.9 + rand() * 1.2;
        if (!put(d, s * front, s * (w + 3.6), low, high, long, pick(rand, FACES), rand())) return;
        if (long > 6 && rand() < 0.5) dress(d, s, front, w + 0.6, low, high, long);
      });
    along(0.8, 1, 5, 0.6, (d, long) => {
      const w = trench.halfWidth(d);
      for (let i = 0; i < 4; i++) {
        const y = 5 + rand() * 19;
        thin(d, s * (w + 0.1), s * (w + 3.4), y, y + 0.5 + rand() * 2.2, long * (0.3 + rand() * 0.6), rand() < 0.75 ? KIND.plain : KIND.ribs, 0.15 + rand() * 0.6);
      }
    });

    // On the first ledge: machines and lit decks, close together, each as tall as it likes.
    along(0.93, 5, 21, 0.9, (d, long) => {
      const w = trench.halfWidth(d);
      const y0 = LEDGES[0];
      const high = arrows(d, s) ? 3 + rand() * 2 : 5 + rand() ** 0.8 * 20;
      const front = w + 1.6 + rand() * 2.4;
      const kind = pick(rand, FACES);
      if (!put(d, s * front, s * (w + 9.4), y0 - 0.5, y0 + high, long, kind, rand())) return;
      dress(d, s, front, w + 6, y0, y0 + high, long);
      if (high > 8 && high < 19 && rand() < 0.65) {
        const [h2, l2] = [y0 + high + 2 + rand() * 6, long * (0.35 + rand() * 0.4)];
        const e = d + (rand() - 0.5) * (long - l2);
        if (put(e, s * (front + 0.8 + rand()), s * (w + 9.4), y0 + high - 0.2, h2, l2, pick(rand, FACES))) dress(e, s, front + 1.8, w + 6, y0 + high, h2, l2);
      }
    });

    // On the second one there is room for whole buildings. Under a roof they stop where it leans in.
    along(0.95, 7, 26, 1.4, (d, long) => {
      const w = trench.halfWidth(d);
      const y0 = LEDGES[1];
      const roof = sealed ? 9.5 : 27;
      const high = roof * (0.25 + 0.75 * rand() ** 0.7);
      const front = w + 2 + rand() * 5.5;
      const kind = pick(rand, [KIND.offices, KIND.offices, KIND.homes, KIND.hull, KIND.hull, KIND.works, KIND.ribs, KIND.vent]);
      if (!put(d, s * front, s * (w + 14), y0 - 0.5, y0 + high, long, kind, rand(), !sealed && rand() < 0.2 ? 0.25 : 0)) return;
      dress(d, s, front, w + 11.5, y0, y0 + high, long);
      if (high > 7 && rand() < 0.3) {
        const y = y0 + 2 + rand() * (high - 5);
        thin(d, s * (front - 0.3), s * (front + 0.3), y, y + 2.8, Math.min(long * 0.8, 7), KIND.sign, rand());
      }
      if (!sealed && high < 20 && rand() < 0.7) {
        const [h2, l2] = [y0 + Math.min(27, high + 3 + rand() * 11), long * (0.3 + rand() * 0.45)];
        const e = d + (rand() - 0.5) * (long - l2);
        if (put(e, s * (front + 1.4 + rand()), s * (w + 14), y0 + high - 0.2, h2, l2, pick(rand, FACES))) dress(e, s, front + 2.6, w + 11.5, y0 + high, h2, l2);
      }
    });

    if (sealed) {
      // Under the roof: what hangs between its ribs.
      for (const [a, b] of [[0.06, 0.34], [0.4, 0.72]] as const)
        along(0.6, 3, 12, 2.6, (d, long) => {
          const [w, top] = [trench.halfWidth(d), trench.rim(d)];
          if (top > DECK + 0.5) return;
          const low = 1 + rand() ** 2 * 3.4;
          if (put(d, s * w * lerp(a, b, rand() * 0.3), s * w * lerp(b, a, rand() * 0.3), top - low, top + 2, long, pick(rand, [KIND.ribs, KIND.vent, KIND.hull, KIND.plain]), rand() * 0.7))
            if (rand() < 0.4) thin(d, s * w * (a + b) * 0.48, s * w * (a + b) * 0.52, top - low - 0.2, top - low, long * 0.7, KIND.lamp, 0.5);
        });
      continue;
    }

    // The skin along the edge, as far out as anybody gets.
    for (let i = 0; i < 2; i++)
      along(0.66, 5, 19, 3, (d, long) => {
        const edge = trench.halfWidth(d) + 12.3;
        const a = edge + (i ? 26 : 13) + rand() * 3;
        const ground = DECK + skinAt(a - edge);
        const h = 1 + rand() ** 2 * 4.5;
        const b = a + 6 + rand() * 6;
        if (put(d, s * a, s * b, ground - 1, ground + h, long, pick(rand, FACES), rand())) dress(d, s, a, b, ground, ground + h, long);
      });

    // And beyond: a city of its own, as far as the ship reaches.
    for (let off = 62; off < 640; off += 38) {
      along(0.95, 15, 44, 9, (d, long) => {
        const edge = trench.halfWidth(d) + 12.3;
        const ground = DECK + skinAt(off + 15);
        const deep = 24 + rand() * 7;
        const dense = 0.5 + 0.5 * noise2(trench.seed + 5, d * 0.004, s * off * 0.006);
        if (off < 160 && rand() < 0.16) {
          out.plots.push({ x: trench.line(d, s * (edge + off + 14)), y: ground, d });
          return;
        }
        const tall = off > 170 && rand() < 0.07;
        const h = tall ? 60 + rand() * 130 : 4 + dense * 34 * rand() ** 1.5 + off * 0.012;
        const [a, b] = [edge + off, edge + off + (tall ? deep * 0.7 : deep)];
        const l = tall ? Math.min(long, 26) : long;
        const kind = tall ? KIND.offices : pick(rand, FACES);
        if (!thin(d, s * a, s * b, ground - 16, ground + h, l, kind)) return;
        let [y, x0, x1, l2] = [ground + h, a, b, l];
        for (let n = 0; n < (tall ? 3 : rand() < 0.7 ? 1 : 2); n++) {
          const up = tall ? h * (0.22 - n * 0.05) : 1.5 + rand() * h * 0.45;
          [x0, x1, l2] = [x0 + (x1 - x0) * rand() * 0.35, x1 - (x1 - x0) * rand() * 0.35, l2 * (0.45 + rand() * 0.45)];
          thin(d + (rand() - 0.5) * (l - l2) * 0.6, s * x0, s * x1, y - 0.2, y + up, l2, pick(rand, FACES));
          y += up;
        }
        if (off < 260) for (let n = 0; n < 3; n++) thin(d + (rand() - 0.5) * l * 0.8, s * (a - 0.6 + rand() * 2), s * (a + 2 + rand() * 9), ground + h - 0.2, ground + h + 0.8 + rand() * 2, 1 + rand() * 4, pick(rand, [KIND.plain, KIND.vent, KIND.ribs]));
        if (tall || rand() < 0.08) {
          const e = (x0 + x1) / 2;
          thin(d, s * (e - 0.4), s * (e + 0.4), y, y + h * 0.2 + 4, 0.8, KIND.plain, 0.3);
          thin(d, s * (e - 0.8), s * (e + 0.8), y + h * 0.2 + 4, y + h * 0.2 + 5.4, 1.6, KIND.lamp, 2);
        }
      });
    }
  }
  return out;
};

/** The solid ones that can be near this place. */
export const fitsNear = (f: Fittings, d: number, p: number): readonly Fit[] => f.cells[Math.min(f.cells.length - 1, Math.floor((d - p * PART) / CELL))]!;

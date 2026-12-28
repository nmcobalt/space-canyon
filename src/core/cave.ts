import { Canyon, FLOOR, TOP, WALL } from "./canyon";
import { SEGMENT, type Row } from "./course";
import { hash, lerp, noise1, noise2, rng } from "./noise";
import { barDistance, rocksOf, type Bar } from "./obstacles";
import type { Mount } from "./structures";
import type { Tunnel } from "./tunnel";

const SIDE = FLOOR + WALL + TOP;
/** How high the hall around the core is. */
const HALL = 250;
/** How much of its height the walls take; the rest is vault. */
const SPRING = 0.66;
/** Metres that the wall stands farther out than its foot, at the top of each of its four parts. */
const BULGE = [0, 8, 15, 9, -3];

/**
 * A cave that an underground river has made: a canyon that has closed over it. A row goes all the way round, from the
 * middle of the roof down the left wall, over the floor and up the right one to where it began.
 */
export class Cave extends Canyon {
  override readonly sealed = true;
  override readonly back = -120;

  constructor(seed: number, danger = 0, easy = false) {
    super(seed, danger, "cave", easy);
  }

  /** It does not begin on a plain but high up in the face of a cliff. */
  protected override plain(): number {
    return 0;
  }

  protected override over(): boolean {
    return false;
  }

  override leash(d: number): number {
    return super.leash(d) + 900 * this.bow(d);
  }

  /** Height of the roof above the floor. */
  override rim(d: number): number {
    return lerp(112 + noise1(this.seed + 5, d / 420) * 22, HALL, this.open01(d));
  }

  /** The roof stops everybody before this does. */
  override ceiling(d: number): number {
    return this.floor(d) + this.rim(d) + 20 + 500 * this.bow(d);
  }

  /** Nobody asks for the roof. */
  override ground(px: number, py: number, pz: number): number {
    return super.ground(px, Math.min(py, this.floor(-pz) + this.rim(-pz) * 0.5), pz);
  }

  protected override make(d: number): Row {
    const s = this.seed;
    const x = new Float32Array(this.cols);
    const y = new Float32Array(this.cols);
    const cx = this.centre(d);
    const stretch = Math.hypot(1, this.slope(d));
    const fy = this.floor(d);
    const w = this.halfWidth(d) * stretch;
    const H = this.rim(d);
    for (const side of [-1, 1]) {
      const put = (n: number, off: number, h: number): void => {
        x[SIDE + side * n] = cx + side * off;
        y[SIDE + side * n] = h;
      };
      this.bottom(d, side, w, put);
      const ss = s + (side > 0 ? 500 : 900);
      const rib = Math.abs(noise1(ss + 1, d / 85)) * 16 + Math.abs(noise1(ss + 2, d / 31)) * 9;
      let [off, top] = [0, 0];
      for (let j = 1; j <= WALL; j++) {
        const v = j / WALL;
        const n = Math.min(3, Math.floor(v * 4 - 1e-6));
        const f = v * 4 - n;
        // Two ledges, where the river once ran higher. Above them the wall leans in.
        const steep = f <= 0.8;
        const face = n > 1 ? f : steep ? (f / 0.8) * 0.12 : 0.12 + ((f - 0.8) / 0.2) * 0.88;
        const h = n > 1 ? f : steep ? (f / 0.8) * 0.93 : 0.93 + ((f - 0.8) / 0.2) * 0.07;
        const hh = fy + 6 + ((n + h) / 4) * (H * SPRING - 6);
        const rough = (noise2(ss + 30, d / 21, hh / 15) + 1) * 3.4 + (noise2(ss + 31, d / 9, hh / 8) + 1) * 1.4;
        off = w + lerp(BULGE[n]!, BULGE[n + 1]!, face) * stretch + rib * (0.35 + 0.65 * Math.sin(Math.PI * v)) + rough;
        top = hh + noise2(ss + 32, d / 26, j) * 1.6;
        put(FLOOR + j, off, top);
      }
      for (let j = 1; j <= TOP; j++) {
        const a = ((j / TOP) * Math.PI) / 2;
        const up = Math.sin(a);
        // The last one is the same point from both sides.
        const o = j === TOP ? 0 : off * Math.cos(a);
        const wx = cx + side * o;
        put(FLOOR + WALL + j, o, lerp(top, fy + H, j === TOP ? 1 : up) + (noise2(s + 40, wx / 22, d / 22) * 4 + noise2(s + 41, wx / 70, d / 70) * 9) * up);
      }
    }
    // At its mouth it opens like a horn, each part of it a little sooner or later: that is the cliff.
    if (d < 0) {
      const my = fy + 45;
      for (let c = 0; c < x.length; c++) {
        const [ox, oy] = [x[c]! - cx, y[c]! - my];
        const r = Math.hypot(ox, oy) || 1;
        const wide = 1 + 22 * this.bow(d + noise2(s + 45, (ox / r) * 2.4, (oy / r) * 2.4) * 20 + noise2(s + 46, (ox / r) * 7, (oy / r) * 7) * 8) ** 2;
        x[c] = cx + ox * wide;
        y[c] = my + oy * wide;
      }
    }
    return { x, y };
  }
}

/** A bunch of crystals that glows by itself: what light there is in a cave comes from these. */
export interface Crystal {
  /** Where it grows out of the rock, and which way. */
  x: number;
  y: number;
  z: number;
  up: { x: number; y: number; z: number };
  size: number;
  /** Which of the colours. */
  hue: number;
  /** What of it can be flown into. */
  bar: Bar;
}

/** The crystals of one stretch: at the foot of the walls, on the ledges and in the roof, where nothing else stands. */
export const crystalsOf = (cave: Canyon, k: number, tunnels: readonly Tunnel[], mounts: readonly Mount[]): Crystal[] => {
  if (k < 0 || (!cave.sealed && cave.segment(k) !== "cover")) return [];
  const rand = rng(hash(cave.seed + 97, k));
  const { covers } = cave;
  const bars = rocksOf(cave, k).flat();
  const list: Crystal[] = [];
  // In the hall around the core they had more room, and more time.
  const hall = k >= cave.last;
  const count = hall ? 8 : 7;
  const n = { x: 0, y: 0, z: 0 };
  // One colour for most of a stretch, so that places can be told apart.
  const own = cave.material === "ice" ? (rand() < 0.5 ? 0 : 2) : Math.floor(rand() * 3);
  for (let i = 0; i < count; i++) {
    const side = (i + k) % 2 ? 1 : -1;
    const what = rand();
    const col = what < 0.4 ? FLOOR + 1 : what < 0.6 ? FLOOR + 5 : what < 0.72 || !cave.sealed ? FLOOR + (cave.sealed ? 10 : 6) : FLOOR + WALL + 1 + Math.floor(rand() * 4);
    const p = cave.perch((k + (i + 0.15 + rand() * 0.7) / count) * SEGMENT, side, col);
    // Under the sky they do not grow.
    if (!cave.sealed && !covers.some((c) => p.d > c.from + 60 && p.d < c.to - 60)) continue;
    const size = lerp(2.4, 5.2, rand() ** 1.6) * (hall ? 2.6 : 1);
    const hue = rand() < 0.72 ? own : Math.floor(rand() * 3);
    // Away from the rock, and a little towards the middle.
    const roof = col > FLOOR + WALL;
    const [ux, uy, uz] = [-side * lerp(0.2, 0.7, rand()), roof ? -1 : 1, rand() - 0.5];
    const l = Math.hypot(ux, uy, uz);
    const up = { x: ux / l, y: uy / l, z: uz / l };
    const c = { x: p.x + up.x * size * 0.6, y: p.y + up.y * size * 0.6, z: -p.d + up.z * size * 0.6 };
    if (bars.some((b) => barDistance(b, c.x, c.y, c.z, n) < size + 1)) continue;
    if (mounts.some((m) => Math.hypot(m.x - p.x, m.y - p.y, m.z + p.d) < 16)) continue;
    if (tunnels.some((t) => t.near(p.d, 30) && t.air(p.x, p.y, -p.d, n) > -6)) continue;
    const bar: Bar = { ax: p.x, ay: p.y, az: -p.d, ar: size * 0.5, bx: p.x + up.x * size * 0.8, by: p.y + up.y * size * 0.8, bz: -p.d + up.z * size * 0.8, br: size * 0.25 };
    list.push({ x: p.x, y: p.y, z: -p.d, up, size, hue, bar });
  }
  return list;
};

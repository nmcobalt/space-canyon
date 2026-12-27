import { boxDistance, type Brick } from "./boxes";
import { Canyon } from "./canyon";
import { factory, homes, KIND, roof, type Plot } from "./houses";
import { EVERY, type Course } from "./course";
import { clamp, hash, noise2, rng } from "./noise";
import type { Tunnel } from "./tunnel";

/** A drum stands like a block, but it is round: hx is how thick it is at its foot. Below 0, `taper` makes it wider at the top. */
export type Drum = Brick;

/** Where something comes out of a chimney: smoke, white steam, or a flame that burns off what is left. */
export interface Vent {
  x: number;
  y: number;
  z: number;
  r: number;
  what: "smoke" | "steam" | "flame";
}

/** Metres from one lot to the next, and half of what is built on one. */
const LOT = 46;
const HALF = 20;
/** `gap` knows of nothing farther away than this. */
const NEAR = 27;
const CELL = 32;
/** The works begin and end so far from the core along the way. */
export const REACH = 560;
/** Half of what is kept free on the way in, and through each opening of the ring. */
const LANE = 75;
/** As high as things are where ships fly low. */
const FLAT = 5.4;
/** Behind this there is only the end wall. */
const END = -440;
/** The rows between the lanes: how far from the core each is, and half of how deep. */
const ROWS = [[52, 14], [82, 14], [112, 14], [142, 14], [172, 14], [201, 13], [229, 13.5], [281, 14], [311, 14]] as const;
/** Half of what is left free for a cable. */
const GAP = 4.5;
const SPOKE = 58;

const key = (i: number, j: number): number => (i + 512) * 1024 + j + 512;
type Rand = () => number;
type Out = { x: number; y: number; z: number };

/**
 * `way` says how far to the side of the core the canyon runs there. How high it may be built at `u` to the side of the core and `w` back towards the way in (below 0: behind the core).
 * Hardly anything stands on the way in, in the lanes through the openings of the ring, and right round the core. All round
 * outside the ring, where ships turn, it stays low.
 */
const mostAt = (u: number, w: number, way: (w: number) => number): number => {
  const r = Math.hypot(u, w);
  if (r < 34) return 0;
  if (w > 0 && w < 440 && Math.abs(u) < LANE) return FLAT;
  // The canyon may come from the side: along its middle, and from where the hall begins straight to the opening of the ring.
  if (w > 300 && (Math.abs(u - way(w)) < LANE * Math.hypot(1, (way(w + 5) - way(w - 5)) / 10) || (w < 440 && Math.abs(u - (way(440) * (w - 250)) / 190) < LANE))) return FLAT;
  const a = Math.atan2(u, w) / (Math.PI / 4);
  if (r < 400 && r * Math.abs(Math.sin((a - Math.round(a)) * (Math.PI / 4))) < (r < 135 ? 30 : SPOKE)) return FLAT;
  // The ring has eight straight sides: how far out this is, as seen from the nearest one.
  const out = r * Math.cos((a - Math.floor(a) - 0.5) * (Math.PI / 4));
  // The mouths of the two tunnels.
  if (Math.abs(u) > 240 && Math.abs(u) < 500 && Math.abs(w) < 125) return FLAT;
  if (out < 135) return 9;
  if (out < 186) return 14;
  if (out < 214) return 20;
  if (out < 245) return 62;
  if (out < 266) return 0;
  if (out < 297) return 58;
  if (r < 405) return 19;
  const high = Math.min(260, 18 + (r - 405) * 2.6);
  // Whoever has flown past the core turns round here.
  return w < 0 && Math.abs(u) < 190 ? Math.min(24, high) : high;
};

/** The middle, the corners and the sides of something on a lot. */
const corners = (at: (x: number, z: number) => [number, number], x: number, z: number, hx: number, hz: number): [number, number][] => [-1, 0, 1].flatMap((i) => [-1, 0, 1].map((j) => at(x + i * hx, z + j * hz)));

/** From a point to the skin of a drum, below 0 inside it. `out` becomes the way out. */
const drumDistance = (b: Drum, px: number, py: number, pz: number, out: Out): number => {
  const [dx, dy, dz] = [px - b.x, py - b.y, pz - b.z];
  const far = Math.hypot(dx, dz) || 1e-6;
  const side = far - b.hx * (1 - b.taper * clamp((dy + b.hy) / 2 / b.hy, 0, 1));
  const up = Math.abs(dy) - b.hy;
  const [cx, cz] = [dx / far, dz / far];
  if (side <= 0 && up <= 0) {
    if (side > up) [out.x, out.y, out.z] = [cx, 0, cz];
    else [out.x, out.y, out.z] = [0, Math.sign(dy) || 1, 0];
    return Math.max(side, up);
  }
  const [s, u] = [Math.max(side, 0), Math.max(up, 0)];
  const d = Math.hypot(s, u) || 1e-6;
  [out.x, out.y, out.z] = [(cx * s) / d, (Math.sign(dy) * u) / d, (cz * s) / d];
  return d;
};

/** The works around the core: factories, tanks, chimneys and pipes that live on what it gives. The same blocks are drawn and hit. */
export class Plant {
  readonly bricks: Brick[] = [];
  readonly drums: Drum[] = [];
  readonly vents: Vent[] = [];
  private x0: number;
  private z0: number;
  private cells = new Map<number, { boxes: Brick[]; drums: Drum[] }>();
  private tmp = { x: 0, y: 0, z: 0 };
  private box: Brick = { x: 0, y: 0, z: 0, hx: 0, hy: 0, hz: 0, yaw: 0, kind: 0, tone: 0, taper: 0 };

  constructor(
    readonly course: Course,
    /** Nothing may stand in one of these. */
    private readonly tunnels: readonly Tunnel[] = [],
    private readonly guns: readonly { x: number; z: number }[] = [],
  ) {
    this.x0 = course.centre(course.length);
    this.z0 = -course.length;
    this.build(rng(hash(course.seed, 77)));
    const sort = (b: Brick, round: boolean): void => {
      const [co, si] = round ? [1, 0] : [Math.abs(Math.cos(b.yaw)), Math.abs(Math.sin(b.yaw))];
      const wide = 1 - Math.min(0, b.taper);
      const [ex, ez] = [(b.hx * co + b.hz * si) * wide + NEAR, (b.hx * si + b.hz * co) * wide + NEAR];
      const [x, z] = [b.x - this.x0, b.z - this.z0];
      for (let i = Math.floor((x - ex) / CELL); i <= Math.floor((x + ex) / CELL); i++)
        for (let j = Math.floor((z - ez) / CELL); j <= Math.floor((z + ez) / CELL); j++) {
          let cell = this.cells.get(key(i, j));
          if (!cell) this.cells.set(key(i, j), (cell = { boxes: [], drums: [] }));
          (round ? cell.drums : cell.boxes).push(b);
        }
    };
    for (const b of this.bricks) sort(b, false);
    for (const b of this.drums) sort(b, true);
  }

  /** Metres from a point to what stands there, or infinite if that is more than `NEAR`. `out` becomes the way out. */
  gap(x: number, y: number, z: number, out: Out): number {
    const cell = this.cells.get(key(Math.floor((x - this.x0) / CELL), Math.floor((z - this.z0) / CELL)));
    let best = NEAR;
    if (!cell) return Infinity;
    const { tmp, box } = this;
    const take = (d: number): void => {
      if (d >= best) return;
      best = d;
      [out.x, out.y, out.z] = [tmp.x, tmp.y, tmp.z];
    };
    for (const b of cell.boxes) {
      if (!b.taper) {
        take(boxDistance(b, x, y, z, tmp));
        continue;
      }
      const k = 1 - b.taper * clamp((y - b.y + b.hy) / 2 / b.hy, 0, 1);
      Object.assign(box, b);
      box.hx *= k;
      box.hz *= k;
      take(boxDistance(box, x, y, z, tmp));
    }
    for (const b of cell.drums) take(drumDistance(b, x, y, z, tmp));
    return best < NEAR ? best : Infinity;
  }

  /** How high it may be built there, from the floor under the core up. */
  most(u: number, w: number): number {
    return mostAt(u, w, this.way);
  }

  private way = (w: number): number => this.course.centre(this.course.length - w) - this.x0;

  /** What builds on a spot, turned by `yaw`, on ground that lies at `y`. What would be in somebody's way is left out. */
  private plot(x0: number, y0: number, z0: number, yaw: number, cliff = false): Plot & { most(x: number, z: number, hx: number, hz: number): number; drum(x: number, z: number, h0: number, h1: number, r: number, kind: number, tone?: number, taper?: number): boolean; vent(x: number, z: number, h: number, r: number, what: Vent["what"]): void } {
    const [co, si] = [Math.cos(yaw), Math.sin(yaw)];
    const at = (x: number, z: number): [number, number] => [x0 + x * co + z * si, z0 - x * si + z * co];
    const { foot } = this;
    const put = (round: boolean, x: number, z: number, h0: number, h1: number, hx: number, hz: number, kind: number, tone: number, taper: number): boolean => {
      if (kind === KIND.tree) return false;
      const [px, pz] = at(x, z);
      const top = y0 + h1;
      if (corners(at, x, z, hx, hz).some(([qx, qz]) => top - foot > this.most(qx - this.x0, qz - this.z0) + 0.01)) return false;
      // Not into a wall that leans over it.
      if (!cliff && h1 > 24 && this.course.distance(px, top, pz, this.tmp) < 5) return false;
      // Nor all of it in the rock.
      if (cliff && h1 > 0 && top < this.course.ground(px, 1e4, pz) + 0.5) return false;
      const wide = Math.max(hx, hz);
      for (const t of this.tunnels) {
        if (!t.near(-pz, wide + 8)) continue;
        for (let y = y0 + h0; ; y += 6) {
          if (t.air(px, Math.min(y, top), pz, this.tmp) > -wide * 1.45 - 4) return false;
          if (y >= top) break;
        }
      }
      (round ? this.drums : this.bricks).push({ x: px, y: y0 + (h0 + h1) / 2, z: pz, hx, hy: (h1 - h0) / 2, hz, yaw: round ? 0 : yaw, kind, tone, taper });
      return true;
    };
    return {
      /** How high it may be there from the ground of the lot up. */
      most: (x, z, hx, hz) => Math.min(...corners(at, x, z, hx, hz).map(([px, pz]) => this.most(px - this.x0, pz - this.z0))) - (y0 - foot),
      box: (x, z, h0, h1, hx, hz, kind, tone = 0, taper = 0) => void put(false, x, z, h0, h1, hx, hz, kind, tone, taper),
      drum: (x, z, h0, h1, r, kind, tone = 0, taper = 0) => put(true, x, z, h0, h1, r, r, kind, tone, taper),
      vent: (x, z, h, r, what) => {
        const [px, pz] = at(x, z);
        this.vents.push({ x: px, y: y0 + h, z: pz, r, what });
      },
    };
  }

  private get foot(): number {
    return this.course.floor(this.course.length);
  }

  /** The level a lot is built on, if the ground there is good for it: inside the walls, not in the river, not too steep. */
  private level(x: number, z: number, half: number): number | undefined {
    const { course, tmp } = this;
    let [low, high] = [Infinity, -Infinity];
    for (const i of [-1, 0, 1])
      for (const j of [-1, 0, 1]) {
        const [px, pz] = [x + i * half, z + j * half];
        const d = -pz;
        const stretch = Math.hypot(1, course.slope(d));
        const off = px - course.centre(d);
        if (Math.abs(off) > course.halfWidth(d) * stretch - 4) return undefined;
        if (course instanceof Canyon && (course.material === "desert" || course.material === "cave")) {
          const river = course.river(d);
          if (Math.abs(off - river.off * stretch) < (river.half + 6) * stretch) return undefined;
        }
        const y = course.ground(px, course.sealed ? this.foot + 60 : 1e4, pz);
        if (course.distance(px, y + 12, pz, tmp) < 4) return undefined;
        [low, high] = [Math.min(low, y), Math.max(high, y)];
      }
    return high - low > 9 ? undefined : high;
  }

  /** On the wall and above it: how low and how high the rock is in one lot. */
  private cliff(x: number, z: number): [low: number, high: number] | undefined {
    const { course } = this;
    if (!(course instanceof Canyon) || course.sealed) return undefined;
    let [low, high] = [Infinity, -Infinity];
    for (const i of [-1, 0, 1])
      for (const j of [-1, 0, 1]) {
        const y = course.ground(x + i * HALF, 1e4, z + j * HALF);
        [low, high] = [Math.min(low, y), Math.max(high, y)];
      }
    // The guns on the rim keep their places.
    for (let key = 2 * Math.floor((-z - 90) / EVERY); key * EVERY < 2 * (-z + 90); key++) {
      const p = course.post(key);
      if (Math.hypot(p.x - x, p.d + z) < 46) return undefined;
    }
    return [low, high];
  }

  /** The slab everything on a lot stands on. On water it is a deck on legs. */
  private ground(l: ReturnType<Plant["plot"]>, half: number, hz = half): void {
    if (!(this.course instanceof Canyon && this.course.material === "ice")) {
      l.box(0, 0, -11, 0, half, hz, KIND.plain, 0.4);
      return;
    }
    l.box(0, 0, -1.2, 0, half, hz, KIND.plain, 0.4);
    for (const x of [-0.8, 0.8]) for (const z of [-0.8, 0.8]) l.drum(x * half, z * hz, -12, -1.2, 1.3, KIND.plain, 0.6);
  }

  private build(rand: Rand): void {
    const { x0, z0, course } = this;
    const deck = course instanceof Canyon && course.material === "ice" ? 2 : 0.35;
    const n = Math.ceil(REACH / LOT);
    const built = new Map<number, number>();
    for (let i = -n; i <= n; i++)
      for (let j = -n; j <= n; j++) {
        const [u, w] = [i * LOT, j * LOT];
        // Round the core and on both sides of the ring it lies differently: see below.
        if (Math.hypot(u, w) < 350 || w < END) continue;
        const y = this.level(x0 + u, z0 + w, HALF);
        if (y === undefined) {
          this.climb(u, w, rand);
          continue;
        }
        const most = Math.min(...[-1, 0, 1].flatMap((a) => [-1, 0, 1].map((b) => this.most(u + a * HALF, w + b * HALF))));
        const l = this.plot(x0 + u, y + deck, z0 + w, 0);
        // How high it may get from the slab up, here in the middle.
        const top = Math.min(most < 9 ? most : this.most(u, w), course.rim(-z0 - w) * 0.92) - (y + deck - this.foot);
        if (top < 1.2) continue;
        this.ground(l, LOT / 2);
        if (top < 9) {
          if (top > 2.4) this.low(l, rand, top);
          continue;
        }
        built.set(key(i, j), y + deck);
        if (top < 20) {
          this.block(l, rand, top);
          this.lamps(l, 7);
          continue;
        }
        const what = rand();
        if (top > 62 && what < 0.2) this.cooler(l, rand, Math.min(top, 84));
        else if (top > 45 && what < 0.42) this.stacks(l, rand, top);
        else if (top > 26 && what < 0.6) this.refinery(l, rand, Math.min(top, 58));
        else if (top > 26 && what < 0.8) this.hive(l, rand, Math.min(top, 40 + rand() * 45));
        else if (what < 0.85) this.tanks(l, rand, Math.min(top, 17));
        else if (what < 0.9) this.silos(l, rand, Math.min(top, 34));
        else {
          const h = Math.min(15, top * 0.55);
          factory(l, rand, h);
          if (top > 40) this.chimney(l, rand, -14, 14, Math.min(top, 66 + rand() * 40), 2.2);
        }
        this.lamps(l, 8);
      }
    // Pipes from one lot to the next.
    for (let i = -n; i <= n; i++)
      for (let j = -n; j <= n; j++) {
        const y = built.get(key(i, j));
        if (y === undefined) continue;
        for (const [a, b] of [[1, 0], [0, 1]] as const) {
          const to = built.get(key(i + a, j + b));
          if (to === undefined || rand() < 0.3) continue;
          const l = this.plot(x0 + (i + a / 2) * LOT, Math.max(y, to), z0 + (j + b / 2) * LOT, a ? 0 : Math.PI / 2);
          const h = 8 + rand() * 4;
          for (let k = 0; k < 4; k++) l.box(0, 15.5 + k * 1.5, h, h + 0.9, LOT / 2, 0.45, KIND.plain, [0.55, 0.95, 0.3, 0.72][k]);
          for (const x of [-LOT / 2 + 6, 0, LOT / 2 - 6]) for (const z of [14.6, 21]) l.box(x, z, Math.abs(x) < 1 ? -12 : -1, h, 0.35, 0.35, KIND.plain, 0.2);
        }
      }
    // Between the lanes, in rows round the core. The cables of the core run down the middle of each part.
    for (let i = 0; i < 8; i++) {
      const a = ((i + 0.5) * Math.PI) / 4;
      for (const [r, deep] of ROWS) {
        const wide = ((r - deep) * Math.tan(Math.PI / 8) - GAP) / 2;
        const n = Math.max(1, Math.round(wide / 14));
        for (let k = 0; k < 2 * n; k++) {
          const half = wide / n;
          const t = (k < n ? -1 : 1) * (GAP + (2 * (k % n) + 1) * half);
          const [u, w] = [Math.sin(a) * r + Math.cos(a) * t, Math.cos(a) * r - Math.sin(a) * t];
          // The guns that stand round the core keep their places.
          if (this.guns.some((g) => Math.hypot(g.x - x0 - u, g.z - z0 - w) < half + 10 && r < 140)) continue;
          const y = this.level(x0 + u, z0 + w, Math.min(half, deep));
          if (y === undefined) continue;
          const l = this.plot(x0 + u, y + deck, z0 + w, a);
          this.ground(l, half, deep);
          this.annex(l, rand, half * 0.94, deep * 0.88);
        }
      }
    }
  }

  /** One lot on the wall, or on the edge above it: houses and works one over the other, half in the rock. */
  private climb(u: number, w: number, rand: Rand): void {
    const [x, z] = [this.x0 + u, this.z0 + w];
    const rock = this.cliff(x, z);
    if (!rock) return;
    const [low, high] = rock;
    const { foot, course } = this;
    const rim = foot + course.rim(-z);
    // Thinner the farther it is from the edge, and in patches.
    const far = Math.abs(u) - course.halfWidth(-z);
    if (far > 175 || high - low > 175 || 0.62 + 0.7 * noise2(course.seed + 78, x / 150, z / 150) < far / 190) return;
    const y = low + 0.35;
    const l = this.plot(x, y, z, 0, true);
    const most = Math.min(foot + this.most(u, w), rim + 46) - y;
    const top = Math.min(most, high - low + 14 + 38 * rand() ** 1.6);
    if (top < high - low + 7) return;
    l.box(0, 0, -11, Math.min(top - 5, high - low + 0.6), HALF, HALF, KIND.hull, rand());
    const what = rand();
    if (what < 0.42) this.hive(l, rand, top);
    else if (what < 0.56) homes(l, rand, top * 0.72);
    else if (what < 0.74) this.refinery(l, rand, top);
    else this.stacks(l, rand, Math.min(most, top + 25));
  }

  /** Where people live and work on top of each other: a heap of blocks with pipes up their sides. */
  private hive(l: ReturnType<Plant["plot"]>, rand: Rand, top: number): void {
    for (const x of [-10, 10])
      for (const z of [-10, 10]) {
        const h = top * (0.45 + rand() * 0.5);
        const [hx, hz] = [7 + rand() * 2.6, 7 + rand() * 2.6];
        const tone = rand();
        const kind = [KIND.homes, KIND.works, KIND.homes, KIND.offices, KIND.hull][Math.floor(rand() * 5)]!;
        l.box(x, z, 0, h * 0.62, hx, hz, kind, tone);
        l.box(x, z, h * 0.62, h * 0.62 + 1, hx + 0.7, hz + 0.7, KIND.plain, 0.3);
        l.box(x + rand() * 2 - 1, z + rand() * 2 - 1, h * 0.62 + 1, h, hx * 0.8, hz * 0.8, rand() < 0.5 ? kind : KIND.ribs, tone);
        roof(l, rand, x, z, h, hx * 0.75, hz * 0.75, rand() < 0.25 && h + 9 < top ? 7 : 0);
        for (const k of [-0.5, 0.1]) l.box(x + hx * k, z + Math.sign(z) * (hz + 0.5), 0, h * 0.6, 0.45, 0.45, KIND.plain, 0.4 + rand() * 0.4);
      }
    // A bridge from one to the other.
    l.box(0, -10, top * 0.24, top * 0.24 + 3, 5, 1.6, KIND.offices, rand());
    if (rand() < 0.4) l.box(0, 19.4, top * 0.2, top * 0.2 + 6, 7, 0.4, KIND.sign, rand());
  }

  /** Halls, sheds and tanks that stay low. */
  private block(l: ReturnType<Plant["plot"]>, rand: Rand, top: number): void {
    for (const x of [-10.5, 10.5])
      for (const z of [-10.5, 10.5]) {
        const what = rand();
        const h = top * (0.45 + rand() * 0.5);
        if (what < 0.24) this.tank(l, rand, x, z, 7 + rand(), h * 0.72);
        else if (what < 0.36) for (const a of [-5.4, 1.2, 7]) for (const b of [-4.6, 4.6]) l.box(x + a, z + b, 0, Math.min(top, 2.6 * Math.ceil(rand() * 4)), 2.6, 4, KIND.cargo, rand());
        else {
          const kind = [KIND.works, KIND.homes, KIND.works, KIND.hull, KIND.ribs][Math.floor(rand() * 5)]!;
          const [hx, hz] = [6.4 + rand() * 2.4, 6.4 + rand() * 2.4];
          l.box(x, z, 0, h * 0.86, hx, hz, kind, rand());
          for (const k of [-0.5, 0.5]) l.box(x + hx * k, z, h * 0.86, h, hx * 0.3, hz * 0.7, rand() < 0.5 ? KIND.vent : KIND.plain, rand());
        }
      }
    for (const k of [-0.8, 0.8]) l.box(k, 0, 3.4, 4.2, 0.45, 20, KIND.plain, k > 0 ? 0.75 : 0.5);
  }

  private lamps(l: Plot, high: number): void {
    for (const s of [-1, 1]) {
      l.box(s * 19, s * 19, 0, high, 0.2, 0.2, KIND.plain, 0.15);
      l.box(s * 18.4, s * 19, high, high + 0.4, 1.1, 0.5, KIND.lamp, 0);
    }
  }

  /** A round tank with a roof that slopes, a belt and a lamp. */
  private tank(l: ReturnType<Plant["plot"]>, rand: Rand, x: number, z: number, r: number, h: number): void {
    const tone = 0.35 + rand() * 0.5;
    if (!l.drum(x, z, 0, h, r, KIND.plain, tone)) return;
    l.drum(x, z, h, h + r * 0.2, r, KIND.plain, tone * 0.8, 0.72);
    l.drum(x, z, h * 0.62, h * 0.62 + 0.7, r + 0.35, KIND.plain, 0.92);
    l.box(x + r + 0.3, z, 0, h + 1.2, 0.3, 0.9, KIND.plain, 0.2);
  }

  private tanks(l: ReturnType<Plant["plot"]>, rand: Rand, h: number): void {
    if (rand() < 0.35) this.tank(l, rand, 0, 0, 16.5, h * 0.8);
    else for (const x of [-9.8, 9.8]) for (const z of [-9.8, 9.8]) this.tank(l, rand, x, z, 7 + rand() * 1.4, h * (0.55 + rand() * 0.3));
    for (const k of [0, 1.3]) l.box(k, 0, 2.2, 2.9, 0.4, 19, KIND.plain, k ? 0.95 : 0.55);
  }

  private silos(l: ReturnType<Plant["plot"]>, rand: Rand, h: number): void {
    const tone = 0.5 + rand() * 0.45;
    for (const x of [-13.5, -4.5, 4.5, 13.5]) for (const z of [-6, 3]) l.drum(x, z, 0, h * 0.78, 4.5, KIND.plain, tone);
    l.box(0, -1.5, h * 0.78, h * 0.78 + 4.2, 18, 3.4, KIND.works, rand());
    l.box(-17, 12.5, 0, h * 0.98, 2.6, 4, KIND.works, rand());
    l.box(4, 13.5, 0, 6, 12, 4.4, KIND.works, rand());
  }

  /** One chimney with its bands and lamps, and what comes out of it. */
  private chimney(l: ReturnType<Plant["plot"]>, rand: Rand, x: number, z: number, h: number, r: number, what: Vent["what"] = "smoke"): void {
    if (!l.drum(x, z, 0, h, r, KIND.plain, 0.62, 0.38)) return;
    for (const k of [0.8, 0.9, 1]) l.drum(x, z, h * k - 2.6, h * k + (k === 1 ? 0.3 : 0), r * (1 - 0.38 * (k - 0.02)) + 0.22, KIND.plain, 0.97);
    for (const s of [-1, 1]) l.box(x + s * (r * 0.64 + 0.5), z, h - 4.4, h - 3.2, 0.5, 0.5, KIND.lamp, 2);
    if (rand() < 0.8) l.vent(x, z, h + 0.5, r * 0.6, what);
  }

  private stacks(l: ReturnType<Plant["plot"]>, rand: Rand, top: number): void {
    const tone = rand();
    l.box(0, 6, 0, 17, 18, 11, KIND.works, tone);
    l.box(-6, 6, 17, 27, 8, 8, KIND.works, tone);
    l.box(10, 6, 17, 21, 6, 9, KIND.vent, 0.4);
    const n = top > 90 ? 3 : 2;
    const h = top * (0.8 + rand() * 0.18);
    for (let i = 0; i < n; i++) {
      const x = (i - (n - 1) / 2) * 12.5;
      this.chimney(l, rand, x, -12.5, h, 3.3);
      l.box(x, -8, 9, 12, 1.4, 4, KIND.plain, 0.3);
    }
  }

  /** Two frustums, one on the other: where water comes down and steam goes up. */
  private cooler(l: ReturnType<Plant["plot"]>, rand: Rand, h: number): void {
    const tone = 0.52 + rand() * 0.3;
    const waist = 0.36;
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      l.box(Math.cos(a) * 17, Math.sin(a) * 17, 0, 5, 0.6, 0.6, KIND.plain, 0.35);
    }
    l.drum(0, 0, 0, 4.6, 14.5, KIND.ribs, 0.3);
    if (!l.drum(0, 0, 4.6, h * 0.7, 18, KIND.plain, tone, waist)) return;
    l.drum(0, 0, h * 0.7, h * 0.97, 18 * (1 - waist), KIND.plain, tone, -0.14);
    l.drum(0, 0, h * 0.97, h * 0.985, 18 * (1 - waist) * 1.16, KIND.plain, 0.97);
    for (const s of [-1, 1]) l.box(s * 13, 0, h * 0.985, h, 0.6, 0.6, KIND.lamp, 2);
    l.vent(0, 0, h * 0.96, 10, "steam");
  }

  /** Columns with walks round them, a frame of steel with pipes in it, and a flame that burns off the rest. */
  private refinery(l: ReturnType<Plant["plot"]>, rand: Rand, top: number): void {
    for (const [x, z] of [[-13, -11], [-4, -13], [5, -10], [13, -13]] as const) {
      const [r, h] = [1.7 + rand() * 1.5, top * (0.42 + rand() * 0.42)];
      if (!l.drum(x, z, 0, h, r, KIND.plain, 0.4 + rand() * 0.55)) continue;
      l.drum(x, z, h, h + r * 0.8, r, KIND.plain, 0.5, 0.7);
      for (let y = 8; y < h - 2; y += 8 + rand() * 5) l.drum(x, z, y, y + 0.35, r + 1.3, KIND.plain, 0.2);
      l.box(x, z + r + 0.7, 0, h - 1, 0.35, 0.35, KIND.plain, 0.95);
      l.box(x + r + 0.9, z, h - 2, h - 1.4, 0.4, 0.4, KIND.lamp, rand() < 0.4 ? 2 : 0.5);
    }
    const floors = 2 + Math.floor(rand() * 3);
    for (const x of [-15, -5, 5, 15]) for (const z of [0, 11]) l.box(x, z, 0, floors * 6.4, 0.45, 0.45, KIND.plain, 0.9);
    for (let i = 1; i <= floors; i++) {
      l.box(0, 5.5, i * 6.4 - 0.5, i * 6.4, 16, 6.6, KIND.plain, 0.2);
      for (let k = 0; k < 3; k++) if (rand() < 0.8) l.box(-10 + k * 10, 5.5, i * 6.4 - 6.4, i * 6.4 - 2.4 - rand() * 2, 2.4 + rand() * 2, 3 + rand() * 2, rand() < 0.5 ? KIND.ribs : KIND.vent, 0.3 + rand() * 0.6);
      l.box(0, -1.4, i * 6.4 - 3, i * 6.4 - 2.7, 13, 0.15, KIND.lamp, 0.5);
    }
    if (rand() < 0.55) {
      l.box(16.5, 16.5, 0, top * 0.94, 0.8, 0.8, KIND.plain, 0.97, 0.4);
      l.drum(16.5, 16.5, top * 0.94, top * 0.97, 1, KIND.plain, 0.1);
      l.vent(16.5, 16.5, top * 0.97, 1.5, "flame");
    }
  }

  /** Under where ships turn: freight, flat tanks, pipes and pumps. */
  private low(l: ReturnType<Plant["plot"]>, rand: Rand, h: number): void {
    const what = rand();
    if (what < 0.4) {
      for (const x of [-11, 11]) for (const z of [-11, 11]) l.box(x, z, 0, h * (0.5 + rand() * 0.45), 8 + rand() * 2, 7 + rand() * 3, [KIND.works, KIND.homes, KIND.hull, KIND.ribs][Math.floor(rand() * 4)]!, rand());
    } else if (what < 0.52) {
      for (const x of [-14, -5, 4, 13]) for (const z of [-13, 0, 13]) if (rand() < 0.6) l.box(x, z, 0, Math.min(h, 2.6 * Math.ceil(rand() * 2)), 3, 5.6, KIND.cargo, rand());
    } else if (what < 0.68) for (const x of [-10, 10]) for (const z of [-10, 10]) this.tank(l, rand, x, z, 8, h * 0.62);
    else {
      for (let k = 0; k < 6; k++) l.box(-12.5 + k * 5, 0, 1.4, 2.6, 0.7, 19, KIND.plain, [0.55, 0.95, 0.3, 0.72, 0.6, 0.97][k]);
      for (const z of [-14, 0, 14]) l.box(0, z, 0, 1.4, 15, 0.6, KIND.plain, 0.2);
      for (const z of [-7, 8]) l.box(3, z, 0, Math.min(h, 4.6), 6, 3, rand() < 0.5 ? KIND.vent : KIND.ribs, 0.4 + rand() * 0.5);
    }
    l.box(18.6, -18.6, 0, 3.2, 0.25, 0.25, KIND.plain, 0.15);
    l.box(18.6, -18.6, 3.2, 3.7, 0.7, 0.7, KIND.lamp, 0);
  }

  /** One piece of a row round the core: as high as it may be there. Close to the ring it leans on its wall. */
  private annex(l: ReturnType<Plant["plot"]>, rand: Rand, hx: number, hz: number): void {
    const n = Math.max(1, Math.round(hx / 5));
    const half = hx / n;
    for (let i = 0; i < n; i++) {
      const x = -hx + (2 * i + 1) * half;
      const top = l.most(x, 0, half * 0.9, hz * 0.9);
      const what = rand();
      if (top < 2) continue;
      if (top < 8) {
        if (what < 0.13) for (const z of [-hz * 0.55, hz * 0.55]) l.box(x, z, 0, 2.6, Math.min(half * 0.6, 2.6), hz * 0.4, KIND.cargo, rand());
        else if (what < 0.28) this.tank(l, rand, x, 0, Math.min(half, hz) * 0.8, top * 0.6);
        else if (what < 0.45) for (const k of [-0.55, 0, 0.55]) l.box(x + half * k, 0, 0.8, 1.7, 0.5, hz, KIND.plain, 0.5 + 0.35 * k);
        else if (what < 0.9) {
          const h = top * (0.55 + rand() * 0.3);
          l.box(x, 0, 0, h, half * 0.86, hz * (0.6 + rand() * 0.3), [KIND.works, KIND.homes, KIND.hull, KIND.ribs][Math.floor(rand() * 4)]!, rand());
          l.box(x, hz * (rand() - 0.5) * 0.7, h, top * 0.97, half * 0.4, hz * 0.2, rand() < 0.5 ? KIND.vent : KIND.plain, rand());
        }
        continue;
      }
      const h = top * (0.4 + rand() * 0.55);
      if (what < 0.25) this.tank(l, rand, x, 0, Math.min(half, hz) * 0.9, h * 0.8);
      else if (top > 30 && what < 0.42) {
        l.box(x, 0, 0, top * 0.3, half * 0.94, hz * 0.95, KIND.works, rand());
        this.chimney(l, rand, x, 0, top * (0.86 + rand() * 0.12), 2.1);
      } else {
        const kind = [KIND.works, KIND.ribs, KIND.homes, KIND.hull, KIND.works][Math.floor(rand() * 5)]!;
        const tone = rand();
        l.box(x, 0, 0, h * 0.7, half * 0.94, hz * (0.75 + rand() * 0.25), kind, tone);
        l.box(x, 0, h * 0.7, h, half * 0.7, hz * 0.6, rand() < 0.4 ? KIND.vent : kind, tone);
        if (h + 3 < top) l.box(x, 0, h, h + 1.2 + rand() * 1.8, half * 0.3, hz * 0.3, KIND.plain, rand());
        l.box(x + half * 0.6, hz * 0.98, 0, h * 0.7, 0.5, 0.5, KIND.plain, 0.6);
      }
      if (top > 30 && rand() < 0.4) l.box(x, 0, top * 0.97, top, 0.5, 0.5, KIND.lamp, 2);
    }
    l.box(-hx, hz, 0, 4, 0.2, 0.2, KIND.plain, 0.15);
    l.box(-hx, hz, 4, 4.4, 0.8, 0.8, KIND.lamp, 0);
  }
}

import { Vector3 } from "three";
import type { Canyon } from "./canyon";
import { SEGMENT, type Course } from "./course";
import { clamp, hash, hash01, lerp, noise1, noise2, noise3, rng, smoothstep } from "./noise";
import { barDistance, rocksOf, type Rock } from "./obstacles";

/** Metres of way between two points of the axis. */
const STEP = 10;
/** How far before and after its stretch it opens: there, no rock stands in the canyon. */
const EARLY = 60;
/** Metres it takes to get from the canyon to its full distance beside it, and that distance. */
const RAMP = 235;
const BESIDE = 104;
/** Half its width at the mouths, and inside. */
const MOUTH = 23;
const BORE = 14.5;
/**
 * Beside the core one goes out through the wall, round, and back in: along two lines from a point FOCUS metres from the
 * core, joined by an arc of radius ROUND whose middle is FAR metres from it. They begin START metres from the core.
 */
const FOCUS = 160;
const FAR = 575;
const ROUND = 105;
const START = 395;
const LOOP_BORE = 16.5;
/** In a cave: how far below the axis its floor lies, as a part of the radius, and the most that its wall can lie outside of that. */
const FLAT = 0.74;
const BULGE = 7;
/** Nothing that hangs or stands in a cave comes closer to its axis than this. In the bends beside the core ships swing out wider. */
const FREE = 9.4;
const FREE_BEND = 12.6;

/** A way through solid rock: out of the open through a wall, and back into it somewhere else. */
export class Tunnel {
  /** What it takes up along the way, from and to. */
  readonly from: number;
  readonly to: number;
  /** The player has been told of it, and has flown it from end to end. */
  told = false;
  done = false;
  /** The part of it that the player has seen on this visit, 0 .. 1. */
  private low = 1;
  private high = 0;
  /** The points follow the way in even steps, so the nearest is quickly found. */
  private even: boolean;
  private min = new Vector3(Infinity, Infinity, Infinity);
  private max = new Vector3(-Infinity, -Infinity, -Infinity);
  /** What the last look found: how far along the axis the nearest point of it is, counted in points. */
  private at = 0;
  private tmp = new Vector3();
  /** What hangs from its roof and stands on its floor. */
  readonly rocks: Rock[] = [];

  constructor(
    /** The middle of it, one point every STEP metres, and half its width there. */
    readonly points: Vector3[],
    readonly radii: number[],
    /** The stretch it belongs to. */
    readonly k: number,
    /** -1 left, 1 right. */
    readonly side: number,
    /** It leaves from the place around the core and leads back to it. */
    readonly home = false,
    /** Of a cave: the seed of its rough walls. Without one it is smooth and round, as people build them. */
    readonly raw?: number,
  ) {
    const ds = points.map((p) => -p.z);
    this.from = Math.min(...ds);
    this.to = Math.max(...ds);
    this.even = ds.every((d, i) => Math.abs(d - ds[0]! - i * STEP) < 1e-3);
    for (const p of points) {
      this.min.min(p);
      this.max.max(p);
    }
    this.min.subScalar(70);
    this.max.addScalar(70);
  }

  /** Metres of air around a point, below 0 in the rock around the tunnel, with the way to its middle in `out`. */
  air(x: number, y: number, z: number, out: { x: number; y: number; z: number }): number {
    const { points, radii, min, max } = this;
    if (x < min.x || x > max.x || y < min.y || y > max.y || z < min.z || z > max.z) return -Infinity;
    const mid = Math.floor((-z - this.from) / STEP);
    const first = this.even ? clamp(mid - 4, 0, points.length - 2) : 0;
    const last = this.even ? clamp(mid + 4, 0, points.length - 2) : points.length - 2;
    let best = -Infinity;
    let radius = 0;
    let far = 0;
    for (let i = first; i <= last; i++) {
      const a = points[i]!;
      const b = points[i + 1]!;
      const ex = b.x - a.x;
      const ey = b.y - a.y;
      const ez = b.z - a.z;
      const t = clamp(((x - a.x) * ex + (y - a.y) * ey + (z - a.z) * ez) / (ex * ex + ey * ey + ez * ez), 0, 1);
      const qx = a.x + ex * t - x;
      const qy = a.y + ey * t - y;
      const qz = a.z + ez * t - z;
      const l = Math.hypot(qx, qy, qz);
      const r = radii[i]! + (radii[i + 1]! - radii[i]!) * t;
      const air = r - l;
      if (air <= best) continue;
      best = air;
      radius = r;
      far = l;
      this.at = i + t;
      const n = l || 1;
      out.x = qx / n;
      out.y = l ? qy / n : 1;
      out.z = qz / n;
    }
    if (this.raw === undefined || best < -BULGE) return best;
    const { x: ux, y: uy, z: uz } = out;
    const side = far > 0.01 ? this.bulge(x + ux * (far - radius), y + uy * (far - radius), z + uz * (far - radius), -uy) + best : best;
    const floor = this.floor(radius, x, z) - uy * far;
    if (floor >= side) return side;
    out.x = out.z = 0;
    out.y = 1;
    return floor;
  }

  /** In a cave: how many metres the wall lies outside of the even one at this point of that. `up` is 1 at the top. */
  private bulge(x: number, y: number, z: number, up: number): number {
    const s = this.raw!;
    return 1.7 + 2.8 * noise3(s, x / 19, y / 15, z / 19) + 1.4 * noise3(s + 7, x / 7, y / 6, z / 7) + Math.max(0, up) * 1.1;
  }

  /** And how far below the axis the floor is. */
  private floor(radius: number, x: number, z: number): number {
    return radius * FLAT + 0.9 * noise2(this.raw! + 3, x / 11, z / 11) + 0.4 * noise2(this.raw! + 4, x / 4, z / 4);
  }

  /** Metres from a point of the axis, where it is `radius` wide, to the wall in the direction `u`. This is what gets drawn. */
  wall(p: Vector3, radius: number, u: Vector3): number {
    if (this.raw === undefined) return radius;
    const out = radius + this.bulge(p.x + u.x * radius, p.y + u.y * radius, p.z + u.z * radius, u.y);
    if (u.y > -0.05) return out;
    let down = out;
    // The floor is not quite level: twice is close enough.
    for (let i = 0; i < 2; i++) down = this.floor(radius, p.x + u.x * down, p.z + u.z * down) / -u.y;
    return Math.min(out, down);
  }

  /** Metres to the nearest thing that hangs or stands in it. */
  rock(x: number, y: number, z: number, out: { x: number; y: number; z: number }): number {
    let best = Infinity;
    const n = { x: 0, y: 0, z: 0 };
    for (const rock of this.rocks) {
      const { ax, az } = rock[0]!;
      if (Math.abs(ax - x) > 45 || Math.abs(az - z) > 45) continue;
      for (const bar of rock) {
        const dist = barDistance(bar, x, y, z, n);
        if (dist >= best) continue;
        best = dist;
        Object.assign(out, n);
      }
    }
    return best;
  }

  /** Height above its floor. */
  above(p: Vector3): number {
    this.air(p.x, p.y, p.z, this.tmp);
    const j = Math.min(Math.floor(this.at), this.points.length - 2);
    const t = this.at - j;
    const r = lerp(this.radii[j]!, this.radii[j + 1]!, t);
    return p.y - lerp(this.points[j]!.y, this.points[j + 1]!.y, t) + (this.raw === undefined ? r : this.floor(r, p.x, p.z));
  }

  /** Follows the player, who is `inside` it at `p` or not. True once, when most of it lies behind them and they are out again. */
  passed(p: Vector3, inside: boolean): boolean {
    if (inside) {
      this.air(p.x, p.y, p.z, this.tmp);
      const t = this.at / (this.points.length - 1);
      this.low = Math.min(this.low, t);
      this.high = Math.max(this.high, t);
      return false;
    }
    const all = this.high - this.low > 0.45;
    this.low = 1;
    this.high = 0;
    if (!all || this.done) return false;
    return (this.done = true);
  }

  near(d: number, by: number): boolean {
    return d > this.from - by && d < this.to + by;
  }
}

/** Fills a cave with what water leaves behind: teeth from the roof, stumps on the floor, and columns close to the walls. */
const grow = (tunnel: Tunnel, course: Course): Tunnel => {
  if (tunnel.raw === undefined) return tunnel;
  const { points, radii, rocks } = tunnel;
  const rand = rng(hash(tunnel.raw, 5));
  const n = { x: 0, y: 0, z: 0 };
  const u = new Vector3();
  const across = new Vector3();
  const wide = tunnel.home ? FREE_BEND : FREE;
  // Not between two points of the axis either.
  const clear = (rock: Rock, i: number): boolean => {
    for (let j = Math.max(0, i - 3); j < Math.min(points.length - 1, i + 3); j++)
      for (const t of [0, 0.5]) {
        u.lerpVectors(points[j]!, points[j + 1]!, t);
        if (rock.some((bar) => barDistance(bar, u.x, u.y, u.z, n) < wide)) return false;
      }
    return true;
  };
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i]!;
    // Not at the mouths, and not everywhere.
    if (course.distance(p.x, p.y, p.z, n) > -9 || rand() < 0.3) continue;
    across.subVectors(points[i + 1]!, points[i - 1]!).setY(0).normalize();
    across.set(-across.z, 0, across.x);
    const r = radii[i]!;
    for (let j = 1 + Math.floor(rand() * 3); j > 0; j--) {
      const aside = (rand() < 0.5 ? -1 : 1) * lerp(0.05, 0.96, rand());
      const thick = lerp(0.7, 1.7, rand() ** 1.5);
      const off = aside * r;
      const x = p.x + across.x * off + (rand() - 0.5) * 7 * across.z;
      const z = p.z + across.z * off - (rand() - 0.5) * 7 * across.x;
      const roof = p.y + tunnel.wall(p, r, u.set(x - p.x, Math.sqrt(Math.max(4, r * r - off * off)), z - p.z).normalize()) * u.y;
      const low = p.y - r * FLAT;
      // How far up and down the way has to stay free here.
      const free = Math.abs(off) < wide ? Math.sqrt(wide * wide - off * off) + 0.4 : 0;
      const bar = (y0: number, y1: number, r0: number, r1: number): void => {
        const mid = lerp(y0, y1, 0.45);
        const rm = lerp(r0, r1, 0.6);
        const rock: Rock = [
          { ax: x, ay: y0, az: z, ar: r0, bx: x, by: mid, bz: z, br: rm },
          { ax: x, ay: mid, az: z, ar: rm, bx: x, by: y1, bz: z, br: r1 },
        ];
        if (clear(rock, i)) rocks.push(rock);
      };
      if (!free && Math.abs(off) - thick * 1.5 > wide && rand() < 0.5) bar(low - 2, roof + 3, thick * 1.5, thick * 1.2);
      else if (rand() < 0.68) {
        const room = roof - p.y - free;
        if (room > 1.6) bar(roof + 2.5, roof - Math.min(room, lerp(2.5, 9, rand())), thick * 1.25, 0.22);
      } else {
        const room = p.y - free - low;
        if (room > 1.6) bar(low - 2, low + Math.min(room, lerp(1.8, 7, rand())), thick * 1.4, 0.3);
      }
    }
  }
  return tunnel;
};

/** One beside the canyon: it leaves through one wall and comes back through the same one farther on, round stretch `k`. */
const detour = (course: Canyon, k: number, side: number): Tunnel => {
  const points: Vector3[] = [];
  const radii: number[] = [];
  const from = k * SEGMENT - EARLY;
  const to = (k + 1) * SEGMENT + EARLY;
  // It does not follow every bend of the canyon.
  const smooth = (f: (d: number) => number, d: number): number => (f(d - 50) + f(d - 25) + f(d) + f(d + 25) + f(d + 50)) / 5;
  for (let d = from; d <= to; d += STEP) {
    const t = Math.min(1, Math.min(d - from, to - d) / RAMP);
    const slope = smooth((e) => course.slope(e), d);
    const start = course.halfWidth(d < from + RAMP ? from : to) * 0.5;
    const off = lerp(start, BESIDE, smoothstep(0, 1, t)) * Math.hypot(1, slope);
    const y = smooth((e) => course.floor(e), d) + 36 + noise1(course.seed + 90 + k, d / 90) * 9 * t;
    points.push(new Vector3(smooth((e) => course.centre(e), d) + side * off, y, -d));
    radii.push(lerp(MOUTH, BORE, smoothstep(0.1, 0.75, t)));
  }
  return new Tunnel(points, radii, k, side, false, hash(course.seed + 94, k, side + 2) % 1e6);
};

/** The two at the end of the way, one on each side: whoever flies out through one mouth comes back in facing the core. `cave`: through rock. */
export const loopsOf = (course: Course, cave: boolean): Tunnel[] =>
  [-1, 1].map((side) => {
    const reach = FAR - FOCUS;
    const half = Math.asin(ROUND / reach);
    const cos = Math.cos(half);
    const sin = Math.sin(half);
    const begin = (START - FOCUS) / cos;
    const line = Math.sqrt(reach * reach - ROUND * ROUND) - begin;
    const arc = ROUND * (Math.PI + 2 * half);
    const all = 2 * line + arc;
    const n = Math.round(all / STEP);
    const x = course.centre(course.length);
    const y = course.floor(course.length) + 36;
    const bend = (hash01(course.seed + 93, side + 2) < 0.5 ? -1 : 1) * 13;
    const points: Vector3[] = [];
    const radii: number[] = [];
    for (let i = 0; i <= n; i++) {
      const s = (i / n) * all;
      // Metres from the nearer end: both halves are the same, turned over.
      const e = Math.min(s, all - s);
      const v = s < all / 2 ? -1 : 1;
      let out = FOCUS + (begin + e) * cos;
      let along = (begin + e) * sin;
      if (e > line) {
        const a = Math.PI / 2 + half - (e - line) / ROUND;
        out = FAR + ROUND * Math.cos(a);
        along = ROUND * Math.sin(a);
      }
      const t = i / n;
      points.push(new Vector3(x + side * out, y + bend * Math.sin(Math.PI * t) ** 2, -(course.length + v * along)));
      radii.push(lerp(MOUTH, LOOP_BORE, smoothstep(60, 150, e)));
    }
    return grow(new Tunnel(points, radii, course.last, side, true, cave ? hash(course.seed + 95, side + 2) % 1e6 : undefined), course);
  });

/** Whether one can be dug here: solid rock between it and the canyon, nothing in it, and no bend too tight to fly. */
const fits = (tunnel: Tunnel, course: Canyon): boolean => {
  const n = { x: 0, y: 0, z: 0 };
  const { points, radii, k: at, from, to } = tunnel;
  const rocks = [at - 1, at, at + 1].flatMap((k) => rocksOf(course, k)).flat();
  for (const p of [points[0]!, points.at(-1)!]) if (course.distance(p.x, p.y, p.z, n) < 12) return false;
  for (const [i, p] of points.entries()) {
    const d = -p.z;
    const deep = Math.min(d - from, to - d) / RAMP;
    if (deep > 0.8 && course.distance(p.x, p.y, p.z, n) > -radii[i]! - 7) return false;
    if (rocks.some((bar) => barDistance(bar, p.x, p.y, p.z, n) < radii[i]! + 1)) return false;
    const a = points[i - 2];
    const b = points[i + 2];
    if (!a || !b) continue;
    const into = new Vector3().subVectors(p, a);
    const on = new Vector3().subVectors(b, p);
    if (into.angleTo(on) / into.length() > 1 / 95 || Math.abs(b.x - a.x) > 1.25 * Math.abs(b.z - a.z)) return false;
  }
  return true;
};

/** All the tunnels along a canyon. Slots are gone round wherever that is possible. */
export const tunnelsOf = (course: Canyon): Tunnel[] => {
  const list: Tunnel[] = [];
  const { covers } = course;
  // Never two in one place, nor one beside a part that has a roof already.
  const dig = (k: number): boolean => {
    const side = hash01(course.seed + 92, k) < 0.5 ? -1 : 1;
    const tunnel = [side, -side].map((s) => detour(course, k, s)).find((t) => list.every((o) => t.from > o.to || t.to < o.from) && covers.every((c) => t.from > c.to + 20 || t.to < c.from - 20) && fits(t, course));
    if (tunnel) list.push(grow(tunnel, course));
    return !!tunnel;
  };
  for (let k = 2; k <= course.last - 3; k++) {
    // Leave a slot that comes next to a tunnel of its own.
    if (course.segment(k) !== "slot" && (course.segment(k + 1) === "slot" || hash01(course.seed + 91, k) > 0.6)) continue;
    if (dig(k)) k += 2;
  }
  // Two at least, wherever there is room for them.
  for (let k = 2; k <= course.last - 3 && list.length < 2; k++) dig(k);
  return list.sort((a, b) => a.from - b.from);
};

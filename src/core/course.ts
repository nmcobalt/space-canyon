import { clamp, smoothstep } from "./noise";

/** Which kind of place to fly through. */
export type CourseKind = "canyon" | "moon" | "ice" | "cave" | "trench" | "shaft";
export const KINDS: readonly CourseKind[] = ["canyon", "moon", "ice", "cave", "trench", "shaft"];
/** Whether it belongs to a giant ship: those are not at every star. */
export const onShip = (kind: CourseKind): boolean => kind === "trench" || kind === "shaft";

/** Metres between two rows, and metres in one stretch. */
export const ROW = 6;
export const SEGMENT = 420;
/** Metres of way between two guns outside on the same side. */
export const EVERY = 120;
/** The way begins at 0. This far before it one is out of it again, among the guns that wait there. */
export const GATE = -60;
/** Half the width of the place at the end, and how far from the core it begins. */
const ARENA = 440;
export const ARENA_LONG = 610;

/** What the distance to the nearest rock is where there is none. */
const VOID = 999;

export interface Row {
  /** World x and y of each point. */
  x: Float32Array;
  y: Float32Array;
}

/**
 * Distance from a point to the line of a row `f` of the way from `a` to `b`, below 0 on its right-hand side, with the
 * way out in `out`. It is measured in the cross-section and then corrected for a wall that runs at an angle.
 */
export const between = (a: Row, b: Row, f: number, px: number, py: number, out: { x: number; y: number; z: number }): number => {
  const cols = a.x.length;
  const X = (c: number): number => a.x[c]! + (b.x[c]! - a.x[c]!) * f;
  const Y = (c: number): number => a.y[c]! + (b.y[c]! - a.y[c]!) * f;

  let best = Infinity;
  let edge = 1;
  let along = 0;
  let x0 = X(0);
  let y0 = Y(0);
  for (let c = 1; c < cols; c++) {
    const x1 = X(c);
    const y1 = Y(c);
    const ex = x1 - x0;
    const ey = y1 - y0;
    const u = clamp(((px - x0) * ex + (py - y0) * ey) / (ex * ex + ey * ey || 1e-6), 0, 1);
    const qx = px - x0 - ex * u;
    const qy = py - y0 - ey * u;
    const dist = qx * qx + qy * qy;
    if (dist < best) {
      best = dist;
      edge = c;
      along = u;
    }
    x0 = x1;
    y0 = y1;
  }

  const normal = (c: number): [number, number] => {
    const ex = X(c) - X(c - 1);
    const ey = Y(c) - Y(c - 1);
    const l = Math.hypot(ex, ey) || 1;
    return [-ey / l, ex / l];
  };
  let [nx, ny] = normal(edge);
  // On a corner, which side we are on is told by both of its edges together.
  const other = along === 0 ? edge - 1 : along === 1 ? edge + 1 : 0;
  if (other > 0 && other < cols) {
    const [mx, my] = normal(other);
    const l = Math.hypot(nx + mx, ny + my) || 1;
    nx = (nx + mx) / l;
    ny = (ny + my) / l;
  }
  const qx = px - (X(edge - 1) + (X(edge) - X(edge - 1)) * along);
  const qy = py - (Y(edge - 1) + (Y(edge) - Y(edge - 1)) * along);
  const sign = qx * nx + qy * ny < 0 ? -1 : 1;
  const l = Math.sqrt(best);
  if (l > 0.05) {
    nx = (qx / l) * sign;
    ny = (qy / l) * sign;
  }
  // How the rock moves sideways from this row to the next one leans the wall towards or away from us.
  const shift = (r: Float32Array, q: Float32Array): number =>
    q[edge - 1]! - r[edge - 1]! + (q[edge]! - r[edge]! - q[edge - 1]! + r[edge - 1]!) * along;
  const nz = (nx * shift(a.x, b.x) + ny * shift(a.y, b.y)) / ROW;
  const g = Math.hypot(1, nz);
  out.x = nx / g;
  out.y = ny / g;
  out.z = nz / g;
  return (sign * l) / g;
};

/**
 * A long way to fly along, as a solid surface. It runs towards -z; `d` is the distance along it (d = -z).
 * It is made of rows, one every ROW metres, and each row is a line of `cols` points from the far left, down the left
 * wall, across the floor and up the right side. The mesh joins those points and the collisions measure against the
 * very same ones, so what you see is what you hit, overhangs included.
 */
export abstract class Course {
  private rows = new Map<number, Row>();
  /** Closed all round: only at its beginning is there a way out. */
  readonly sealed: boolean = false;
  /** Where the ground ends, far before the beginning. Behind it there is nothing. */
  readonly back: number = -1470;
  /** Where the core stands, in the middle of the last stretch: the end of the way. */
  readonly length: number;

  constructor(
    readonly seed: number,
    /** Points in one row, an odd number: the middle one is the middle of the floor. */
    readonly cols: number,
    /** The last stretch. The one before it is kept clear too, so that the core is seen in time. */
    readonly last: number,
    /** Which point of a row, counted from the middle, the guns outside stand on. */
    private perchCol: number,
    /** 0 .. 1: how much harder it is than at home. */
    readonly danger = 0,
    /** For fingers on a screen: about half as much in the way, wider, and with fewer and weaker enemies. */
    readonly easy = false,
  ) {
    this.length = (last + 0.5) * SEGMENT;
  }

  /** How far to the side of the middle a ship can get before it is pushed back. */
  abstract leash(d: number): number;
  /** Whether this is above the edge or beyond it, where the guns can see it. */
  protected abstract over(x: number, y: number, d: number): boolean;
  /** The same, or out where the way begins. */
  outside(x: number, y: number, d: number): boolean {
    return d < GATE || this.over(x, y, d);
  }
  /** Whether stretch `k` is one to be careful in: marked on the map of the way. */
  abstract narrow(k: number): boolean;

  /** x of the middle. */
  abstract centre(d: number): number;
  abstract floor(d: number): number;
  /** Height of the walls, and the height in the world above which the air is too thin to fly. */
  abstract rim(d: number): number;
  abstract ceiling(d: number): number;
  /** Half the clear width at the floor, square to the way it runs. */
  abstract halfWidth(d: number): number;
  protected abstract make(d: number): Row;

  /** 0 on the way .. 1 where a course that ends in the open air, not on a plain, has ended. */
  protected bow(d: number): number {
    return clamp((-d - 30) / 90, 0, 1);
  }

  /** 0 .. 1: how far it has opened up around the core. */
  protected open01(d: number): number {
    return 1 - smoothstep(0.5, 1, Math.min(1, Math.abs(d - this.length) / ARENA_LONG));
  }

  /** Opens the way up around the core. `wide` is the half width it would have there. */
  protected arena(d: number, wide: number): number {
    return wide + (ARENA - wide) * this.open01(d);
  }

  /** Where a gun outside stands, or what lies at another point of the row, counted from the middle. */
  perch(d: number, s: number, col = this.perchCol): { x: number; y: number; d: number } {
    const i = Math.round(d / ROW);
    const c = (this.cols - 1) / 2 + s * col;
    const row = this.row(i);
    return { x: row.x[c]!, y: row.y[c]!, d: i * ROW };
  }

  /** Where gun number `key` outside stands. */
  post(key: number): { x: number; y: number; d: number } {
    return this.perch((key / 2 + 0.25) * EVERY, key & 1 ? 1 : -1);
  }

  /** Whether an enemy can come racing up from behind here: not among things it would only fly into. */
  open(d: number): boolean {
    return d < this.length - 1300;
  }

  /** 0 at the start, 1 from 9 km on. An easy one never gets there. */
  difficulty(d: number): number {
    return clamp((d - 600) / 8400 + this.danger * 0.3 * clamp(d / 900, 0, 1), 0, 1) * (this.easy ? 0.3 : 1);
  }

  slope(d: number): number {
    return (this.centre(d + 3) - this.centre(d - 3)) / 6;
  }

  /** x of the foot of the left (-1) or right (1) wall. */
  side(d: number, s: number): number {
    return this.centre(d) + s * this.halfWidth(d);
  }

  row(i: number): Row {
    let r = this.rows.get(i);
    if (!r) {
      r = this.make(i * ROW);
      this.rows.set(i, r);
    }
    return r;
  }

  /** Drops the rows outside [from, to]. */
  forget(from: number, to: number): void {
    for (const i of this.rows.keys()) if (i < from || i > to) this.rows.delete(i);
  }

  /** Distance from a point to the rock (below 0 inside it), with the way out in `out`. */
  distance(px: number, py: number, pz: number, out: { x: number; y: number; z: number }): number {
    if (-pz < this.back) {
      [out.x, out.y, out.z] = [0, 1, 0];
      return VOID;
    }
    const t = -pz / ROW;
    const i = Math.floor(t);
    const f = t - i;
    const a = this.row(i);
    const b = this.row(i + 1);
    return between(a, b, f, px, py, out);
  }

  /** Height of the ground straight below a point: the highest rock under it. */
  ground(px: number, py: number, pz: number): number {
    if (-pz < this.back) return py - VOID;
    const t = -pz / ROW;
    const i = Math.floor(t);
    const f = t - i;
    const a = this.row(i);
    const b = this.row(i + 1);
    let top = -Infinity;
    for (let c = 1; c < this.cols; c++) {
      const x0 = a.x[c - 1]! + (b.x[c - 1]! - a.x[c - 1]!) * f;
      const x1 = a.x[c]! + (b.x[c]! - a.x[c]!) * f;
      if (px < Math.min(x0, x1) || px > Math.max(x0, x1)) continue;
      const y0 = a.y[c - 1]! + (b.y[c - 1]! - a.y[c - 1]!) * f;
      const y1 = a.y[c]! + (b.y[c]! - a.y[c]!) * f;
      const y = y0 + ((y1 - y0) * (px - x0)) / (x1 - x0 || 1);
      if (y > top && y <= py + 1) top = y;
    }
    return top === -Infinity ? this.floor(-pz) : top;
  }
}

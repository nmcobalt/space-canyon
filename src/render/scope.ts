import { Matrix4, Quaternion, Vector3 } from "three";
import { Flight, type Craft } from "../core/flight";
import { ROW, type Course } from "../core/course";
import { clamp } from "../core/noise";
import type { Tunnel } from "../core/tunnel";

/** Pixels to the side for something as far to the side as it is ahead. */
const LENS = 190;
const NEAR = 1.5;
const AMBER = "#ffc046";
const DARK = "#04090b";
/** How far ahead the walls of a canyon are drawn, and how many corners a ring of a tunnel has. */
const AHEAD = 1000;
const SIDES = 12;
/** Draws it in lines only. What is nearer hides what is behind it, and all of it stands where it really is. */
export class Scope {
  /** From the directions of the world to those of the ship. */
  private turn = new Matrix4();
  private q = new Quaternion();
  private a = new Vector3();
  private b = new Vector3();
  private c = new Vector3();
  /** Corners of the shape that is being drawn, as the ship sees them: x, y, z of each. */
  private from: number[] = [];
  constructor(
    private g: CanvasRenderingContext2D,
    private cx: number,
    private cy: number,
  ) {}

  draw(f: Craft, ink: string): void {
    const { g, cx, cy } = this;
    this.turn.makeRotationFromQuaternion(this.q.copy(f.quat).invert());
    g.save();
    g.beginPath();
    g.rect(0, cy - 140, cx * 2, 280);
    g.clip();
    g.lineJoin = "round";
    g.strokeStyle = ink;
    if (f instanceof Flight) this.canyon(f, ink);
    g.restore();
    g.globalAlpha = 1;
  }

  /** Takes a point in the directions of the world, seen from the ship, as the next corner. */
  private put(x: number, y: number, z: number): void {
    const e = this.turn.elements;
    this.from.push(e[0]! * x + e[4]! * y + e[8]! * z, e[1]! * x + e[5]! * y + e[9]! * z, e[2]! * x + e[6]! * y + e[10]! * z);
  }

  /** Adds the corners to the path, as far as they are before the ship. */
  private trace(closed: boolean): void {
    const { g, from, cx, cy } = this;
    const n = from.length / 3;
    let open = false;
    const to = (x: number, y: number, z: number): void => {
      const [px, py] = [cx - (x / z) * LENS, cy + (y / z) * LENS];
      if (open) g.lineTo(px, py);
      else g.moveTo(px, py);
      open = true;
    };
    for (let i = 0; i < n; i++) {
      const [x, y, z] = [from[i * 3]!, from[i * 3 + 1]!, from[i * 3 + 2]!];
      if (z < -NEAR) to(x, y, z);
      if (i === n - 1 && !closed) break;
      const j = ((i + 1) % n) * 3;
      const w = from[j + 2]!;
      if (z < -NEAR === w < -NEAR) continue;
      const t = (-NEAR - z) / (w - z);
      // A line that is not closed breaks where it goes behind the ship.
      if (!closed && z >= -NEAR) open = false;
      to(x + (from[j]! - x) * t, y + (from[j + 1]! - y) * t, -NEAR);
    }
    if (closed && open) g.closePath();
    from.length = 0;
  }

  /** Where a point is on the screen, or nothing if it is behind the ship. */
  private spot(x: number, y: number, z: number): { x: number; y: number; far: number } | undefined {
    this.put(x, y, z);
    const [a, b, c] = this.from as [number, number, number];
    this.from.length = 0;
    return c < -NEAR ? { x: this.cx - (a / c) * LENS, y: this.cy + (b / c) * LENS, far: Math.hypot(a, b, c) } : undefined;
  }

  /** Fills what is traced so far with the dark of the screen and draws its lines. */
  private sheet(alpha: number, width = 1.6): void {
    const { g } = this;
    g.globalAlpha = 1;
    g.fillStyle = DARK;
    g.fill();
    g.globalAlpha = alpha;
    g.lineWidth = width;
    g.stroke();
    g.beginPath();
  }

  private canyon(f: Flight, ink: string): void {
    const { world, pos } = f;
    const inside = world.within(pos);
    this.g.beginPath();
    if (inside) this.tunnel(inside, pos);
    else this.walls(world.course, pos);
    // The core is what all of it is about.
    const { pos: at } = world.core;
    const p = -pos.z > world.course.length - 1500 && this.spot(at.x - pos.x, at.y - pos.y, at.z - pos.z);
    if (p) this.mark(p.x, p.y, 9, AMBER);
    this.g.strokeStyle = ink;
  }

  private walls(course: Course, pos: Vector3): void {
    const half = (course.cols - 1) / 2;
    // Every other line of the ground is enough, or fewer where there are many.
    const step = [4, 3, 2, 1].find((n) => half % n === 0 && half / n >= 6) ?? 1;
    const here = Math.floor(-pos.z / ROW);
    const rows: number[] = [];
    // Finer near the ship. They stand still in the world, and the ship goes past them.
    for (let i = Math.floor(here / 12) * 12 - 12; (i - here) * ROW < AHEAD; i += i - here < 30 ? 3 : i - here < 84 ? 6 : 12) if (i * ROW > course.back) rows.push(i);
    for (let k = rows.length - 2; k >= 0; k--) {
      const [i, j] = [rows[k]!, rows[k + 1]!];
      if (j < here) break;
      const [a, b] = [course.row(i), course.row(j)];
      const [za, zb] = [-i * ROW - pos.z, -j * ROW - pos.z];
      for (let c = 0; c + step < course.cols; c += step) {
        const e = c + step;
        this.put(a.x[c]! - pos.x, a.y[c]! - pos.y, za);
        this.put(b.x[c]! - pos.x, b.y[c]! - pos.y, zb);
        this.put(b.x[e]! - pos.x, b.y[e]! - pos.y, zb);
        this.put(a.x[e]! - pos.x, a.y[e]! - pos.y, za);
        this.trace(true);
      }
      this.sheet(0.95 - 0.72 * clamp(-za / AHEAD, 0, 1));
    }
  }

  private tunnel(t: Tunnel, pos: Vector3): void {
    const { a, b, c } = this;
    const far = (i: number): number => t.points[i]!.distanceTo(pos);
    const near = t.points.map((_, i) => i).filter((i) => i + 1 < t.points.length && far(i) < 260);
    const ring = (i: number): Vector3[] => {
      const p = t.points[i]!;
      a.copy(t.points[Math.min(i + 1, t.points.length - 1)]!).sub(t.points[Math.max(0, i - 1)]!).normalize();
      b.crossVectors(a, c.set(0, 1, 0)).normalize();
      return Array.from({ length: SIDES }, (_, n) => {
        const w = (n / SIDES) * Math.PI * 2;
        const u = c.crossVectors(b, a).multiplyScalar(Math.sin(w)).addScaledVector(b, Math.cos(w)).normalize();
        return u.clone().multiplyScalar(t.wall(p, t.radii[i]!, u)).add(p).sub(pos);
      });
    };
    for (const i of near.sort((x, y) => far(y) - far(x))) {
      const [p, q] = [ring(i), ring(i + 1)];
      for (let n = 0; n < SIDES; n++) {
        const m = (n + 1) % SIDES;
        for (const v of [p[n]!, q[n]!, q[m]!, p[m]!]) this.put(v.x, v.y, v.z);
        this.trace(true);
      }
      this.sheet(0.95 - 0.7 * clamp(far(i) / 260, 0, 1));
    }
  }

  private lines(alpha: number, width = 1.8): void {
    const { g } = this;
    g.globalAlpha = alpha;
    g.lineWidth = width;
    g.stroke();
    g.beginPath();
  }

  private mark(x: number, y: number, r: number, color: string): void {
    const { g } = this;
    g.strokeStyle = color;
    g.beginPath();
    g.moveTo(x, y - r);
    g.lineTo(x + r, y);
    g.lineTo(x, y + r);
    g.lineTo(x - r, y);
    g.closePath();
    this.lines(1, 2.4);
  }
}

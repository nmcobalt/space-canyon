import { Quaternion, Vector3 } from "three";
import type { Box } from "./boxes";
import type { Course } from "./course";
import type { Target } from "./guns";
import type { Mount } from "./structures";

/** Metres past the core to the wall that ends the way. */
const WALL = 480;
/** The ring wall around the core: how far out, how many openings, how wide and high they are, and its own height. */
const RING = 255;
const HOLES = 8;
const HOLE = 104;
const HOLE_HIGH = 58;
const RING_HIGH = 80;
/** The turrets on top of the ring stand on these parts of it, the first ones first: two look at who comes, then all round. */
const POSTS = [7, 2, 4, 0, 5, 1, 6, 3];
/** Height of the core above the floor. */
const HIGH = 56;

/** What every course ends at: the core that has to be shot to pieces, on a mast in the middle of a wide round place. */
export class Core implements Target {
  static readonly HEALTH = 520;
  readonly pos: Vector3;
  readonly quat = new Quaternion();
  readonly half = new Vector3(13, 13, 13);
  /** y of the floor under it. */
  readonly foot: number;
  health = Core.HEALTH;
  /** The wall across the end of the way, and the towers in it. */
  readonly wall: Box[];
  readonly mast: Box[];
  /** A wall around it with openings to fly through: in, out, round behind it and in again. */
  readonly ring: Box[] = [];
  /** The parts of the ring that reach the floor. */
  readonly piers: Box[] = [];
  private orb: Box;
  private whole: Box[];
  private rest: Box[];
  /** The turrets that guard it. */
  readonly mounts: Mount[];

  constructor(readonly course: Course) {
    const d = course.length;
    const x = course.centre(d);
    this.foot = course.floor(d);
    this.pos = new Vector3(x, this.foot + HIGH, -d);
    const box = (bx: number, y0: number, y1: number, bd: number, hx: number, hz: number): Box => ({ x: bx, y: (y0 + y1) / 2, z: -bd, hx, hy: (y1 - y0) / 2, hz, yaw: 0 });
    const { foot } = this;
    this.mast = [box(x, foot - 12, foot + HIGH - 14, d, 3.4, 3.4), box(x, foot - 12, foot + 7, d, 9, 9)];
    this.orb = box(x, foot + HIGH - 11, foot + HIGH + 11, d, 11, 11);
    const end = d + WALL;
    const wx = course.centre(end);
    const top = course.floor(end) + course.rim(end) + 52;
    const wide = course.halfWidth(end);
    this.wall = [box(wx, foot - 60, top, end, wide + 170, 12)];
    const towers = Math.floor((wide + 60) / 52);
    for (let i = -towers; i <= towers; i++) this.wall.push(box(wx + i * 52, foot - 60, top + (i % 2 ? 12 : 26), end - 9, 6.5, 12));
    // The first opening is the one the way leads to: nothing hangs over that one.
    const step = (Math.PI * 2) / HOLES;
    const pier = RING * Math.tan(step / 2 - Math.atan(HOLE / 2 / RING));
    for (let i = 0; i < HOLES; i++) {
      const part = (a: number, r: number, y0: number, y1: number, hx: number, hz: number): Box => ({
        ...box(x + Math.sin(a) * r, foot + y0, foot + y1, d - Math.cos(a) * r, hx, hz),
        yaw: a,
      });
      this.piers.push(part((i + 0.5) * step, RING, -14, RING_HIGH, pier, 9));
      if (i > 0) this.ring.push(part(i * step, RING - 2, HOLE_HIGH, RING_HIGH - 4, HOLE / 2 + 14, 6));
    }
    this.ring.push(...this.piers);
    this.rest = [...this.wall, ...this.ring, ...this.mast];
    this.whole = [...this.rest, this.orb];
    this.mounts = [0.2, 0.5, 0.8].map((t) => {
      const a = (t + 0.5) * Math.PI * 2;
      const mx = x + Math.sin(a) * 96;
      const mz = -d - Math.cos(a) * 96;
      return { x: mx, y: course.ground(mx, 1e4, mz) - 0.4, z: mz, round: true };
    });
    // And on the ring: three near home, on every part of it far out. Close to its inner edge, to see down into it.
    for (const i of POSTS.slice(0, 3 + Math.round(5 * course.danger))) {
      const a = (i + 0.5) * step;
      this.mounts.push({ x: x + Math.sin(a) * (RING - 5), y: foot + RING_HIGH, z: Math.cos(a) * (RING - 5) - d, round: true, rocket: i === POSTS[0] || (i === POSTS[5] && course.danger > 0.5) });
    }
  }

  get alive(): boolean {
    return this.health > 0;
  }

  /** What of it can be flown into. */
  get solids(): Box[] {
    return this.alive ? this.whole : this.rest;
  }

  struck(damage: number): void {
    this.health = Math.max(0, this.health - damage);
  }
}

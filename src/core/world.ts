import { Vector3 } from "three";
import { boxDistance } from "./boxes";
import { Canyon } from "./canyon";
import { ROW, SEGMENT, type Course, type CourseKind } from "./course";
import { Cave, crystalsOf, type Crystal } from "./cave";
import type { Door } from "./door";
import { FITTED, fitsNear, fittingsOf, PART, type Fittings } from "./fittings";
import { gateOf, type Post } from "./gate";
import { Core } from "./reactor";
import { Plant, REACH } from "./plant";
import { barDistance, rimOf, rocksOf, type Rock } from "./obstacles";
import { campOf, type CampThing } from "./camps";
import { cannonsOf } from "./cannons";
import { structuresOf, type Structures } from "./structures";
import { hash01 } from "./noise";
import { Shaft } from "./shaft";
import { Trench } from "./trench";
import { Lid, shadeOf } from "./lid";
import { loopsOf, tunnelsOf, type Tunnel } from "./tunnel";

/** What stands in one stretch, on top of the shape of the course itself. */
export interface Parts extends Structures {
  rocks: Rock[];
  /** The pillars up on the edge, and the height below which nobody can touch one. */
  rim: Rock[];
  rimFrom: number;
  camp: CampThing[];
  crystals: Crystal[];
}

export type WorldEvent = { type: "doorCloses" | "doorShut" | "doorPassed"; door: Door } | { type: "tunnelAhead" | "tunnelPassed"; tunnel: Tunnel };

/** How far before a tunnel the player hears of it. */
const TELL = 330;
/** The first stretch that can have launchers in it. */
const QUIET = 4;
/** How far away the player is when a door starts to close. */
const NOTICE = 640;

/** Everything solid, asked one question: how far is it, and which way is out. */
export class World {
  readonly course: Course;
  /** What the way ends at. */
  readonly core: Core;
  private works?: Plant;
  /** The ways through the rock: round some stretches of a canyon, and beside every core. */
  readonly tunnels: Tunnel[];
  /** What lies across the way. */
  readonly lids: Lid[];
  /** The guns that wait outside, where the way begins. */
  readonly gate: Post[];
  events: WorldEvent[] = [];
  private parts = new Map<number, Parts>();
  private fitted = new Map<number, Fittings>();
  private tmp = new Vector3();

  constructor(
    readonly seed: number,
    readonly kind: CourseKind = "canyon",
    danger = 0,
    /** Nothing stands outside the canyon: no rocks on its edge, no houses on the skin of the ship. */
    readonly bare = false,
    /** Easier all along: see `easy` in course.ts. */
    easy = false,
    /** Nobody shoots: no guns, no guards and no other pilots. All there is to destroy is the core. */
    readonly peace = false,
  ) {
    // Far from home too.
    if (easy) danger *= 0.4;
    this.course = kind === "trench" ? new Trench(seed, danger, undefined, easy) : kind === "shaft" ? new Shaft(seed, danger, easy) : kind === "cave" ? new Cave(seed, danger, easy) : new Canyon(seed, danger, kind === "canyon" ? "desert" : kind, easy);
    this.core = new Core(this.course);
    this.gate = peace ? [] : gateOf(this.course);
    const { course } = this;
    this.lids = course instanceof Canyon ? course.covers.map((c) => new Lid(course, c)) : [];
    this.tunnels = [...(this.course instanceof Canyon ? tunnelsOf(this.course) : []), ...loopsOf(this.course, course instanceof Canyon)];
  }

  partsIn(k: number): Parts {
    let p = this.parts.get(k);
    if (!p) {
      const { course } = this;
      if (course instanceof Canyon) {
        const mounts = cannonsOf(course, k, this.tunnels);
        const camp = campOf(course, k, this.tunnels, mounts);
        const inside = course.sealed || course.segment(k) === "cover";
        const rim = this.bare && !inside ? [] : rimOf(course, k);
        p = { rocks: rocksOf(course, k), rim, rimFrom: inside ? -Infinity : Math.min(...rim.map((r) => r[0]!.ay)) - 60, camp, crystals: crystalsOf(course, k, this.tunnels, mounts), boxes: camp.map((c) => c.box), mounts };
      } else p = { rocks: [], rim: [], rimFrom: Infinity, camp: [], crystals: [], ...structuresOf(course as Trench, k) };
      // Some of the guns are launchers: none in the first part of the way, more of them later on.
      const often = 0.08 + 0.16 * course.difficulty(k * SEGMENT);
      if (k >= QUIET) p.mounts.forEach((m, i) => (m.rocket = hash01(this.seed + 98, k, i) < often));
      if (k === course.last) p.mounts = this.core.mounts;
      // Taken away last, so that all the rest stands where it always does.
      if (this.peace) p.mounts = [];
      if (k < 0) p.boxes = this.gate.map((g) => g.base).filter((b) => Math.floor(-b.z / SEGMENT) === k);
      this.parts.set(k, p);
    }
    return p;
  }

  /** The works around the core. They are built when somebody gets near. */
  get plant(): Plant {
    return (this.works ??= new Plant(this.course, this.tunnels, this.core.mounts));
  }

  /** What covers the walls of the giant ship in part `p` of the way, each `PART` metres long. */
  fittings(p: number): Fittings {
    let f = this.fitted.get(p);
    if (!f) {
      const at = Math.floor((p * PART) / SEGMENT);
      const mounts = [at - 1, at, at + 1].flatMap((k) => (k < 0 || k >= this.course.last ? [] : this.partsIn(k).mounts));
      f = fittingsOf(this.course as Trench, p, this.tunnels, mounts, this.partsIn(at).door);
      if (this.bare && !this.course.sealed) {
        const trench = this.course as Trench;
        const inside = (b: Fittings["solid"][number]): boolean => {
          const edge = trench.halfWidth(-b.z) + 20;
          return b.x > trench.line(-b.z, -edge) && b.x < trench.line(-b.z, edge);
        };
        f = { solid: f.solid.filter(inside), small: f.small.filter(inside), cells: f.cells.map((c) => c.filter(inside)), plots: [] };
      }
      this.fitted.set(p, f);
    }
    return f;
  }

  /** Moves what moves. `d` is how far the player is. */
  step(dt: number, d: number): void {
    // With the core the doors have lost their power, and whoever goes home that way gets through.
    if (!this.core.alive) {
      for (const { door } of this.parts.values()) door?.release();
      return;
    }
    for (let k = Math.floor(d / SEGMENT); k <= (d + NOTICE) / SEGMENT; k++) {
      const { door } = this.partsIn(k);
      if (!door || door.d - d > NOTICE) continue;
      if (d > door.d + 10 && !door.passed) {
        door.passed = true;
        this.events.push({ type: "doorPassed", door });
      }
      if (!door.closing) {
        door.closing = true;
        this.events.push({ type: "doorCloses", door });
      }
      if (door.shut) continue;
      door.step(dt);
      if (door.shut) this.events.push({ type: "doorShut", door });
    }
  }

  /** Tells of tunnels ahead, and of one that has been flown from end to end. `p` is where the player is. */
  watch(p: Vector3): void {
    const d = -p.z;
    for (const t of this.tunnels) {
      if (!t.told && d > t.from - TELL && d < t.from) {
        t.told = true;
        this.events.push({ type: "tunnelAhead", tunnel: t });
      }
      if (t.near(d, 40) && t.passed(p, this.within(p) === t)) this.events.push({ type: "tunnelPassed", tunnel: t });
    }
  }

  /** The tunnel that this point is in, once the canyon is behind the rock. */
  within(p: Vector3): Tunnel | undefined {
    return this.tunnels.find((t) => t.near(-p.z, 30) && t.air(p.x, p.y, p.z, this.tmp) > 0 && this.course.distance(p.x, p.y, p.z, this.tmp) < 0);
  }

  /** Whether it is so dark at this place that a ship needs its headlights: in a tunnel, or under a roof. */
  dark(p: Vector3): boolean {
    return !!this.within(p) || (this.course instanceof Canyon && shadeOf(this.course.covers, -p.z) > 0.4 && p.y < this.course.rim(-p.z) + this.course.floor(-p.z));
  }

  /** Metres straight down to what lies below. */
  above(p: Vector3): number {
    const top = Math.max(-Infinity, ...this.lids.map((l) => l.top(p.x, p.z) ?? -Infinity).filter((y) => y < p.y + 1));
    const open = p.y - Math.max(top, this.course.ground(p.x, p.y, p.z));
    // At its mouth a tunnel cuts away the ledges that would be below.
    const t = this.tunnels.find((q) => q.near(-p.z, 30) && q.air(p.x, p.y, p.z, this.tmp) > 0);
    return t ? Math.max(t.above(p), this.course.distance(p.x, p.y, p.z, this.tmp) > 0 ? open : 0) : open;
  }

  /** The next door within `reach` metres after `d`. */
  doorAfter(d: number, reach: number): Door | undefined {
    for (let k = Math.floor(d / SEGMENT); k <= (d + reach) / SEGMENT; k++) {
      const { door } = this.partsIn(k);
      if (door && door.d > d && door.d - d < reach) return door;
    }
    return undefined;
  }

  /** Metres to the nearest solid thing, below 0 inside it. `normal` becomes the way out. */
  distance(p: Vector3, normal: Vector3): number {
    let best = this.course.distance(p.x, p.y, p.z, normal);
    // Inside a tunnel, what counts is the rock around that.
    for (const t of this.tunnels) {
      if (!t.near(-p.z, 40)) continue;
      const air = t.air(p.x, p.y, p.z, this.tmp);
      if (air <= best) continue;
      best = air;
      normal.copy(this.tmp);
    }
    const closer = (dist: number): void => {
      if (dist >= best) return;
      best = dist;
      normal.copy(this.tmp);
    };
    for (const t of this.tunnels) if (t.rocks.length && t.near(-p.z, 40)) closer(t.rock(p.x, p.y, p.z, this.tmp));
    for (const lid of this.lids) if (-p.z > lid.cover.from - 60 && -p.z < lid.cover.to + 60) closer(lid.distance(p.x, p.y, p.z, this.tmp));
    if (best < FITTED * 1.8 && p.z < 0 && this.course instanceof Trench) {
      const at = Math.floor(-p.z / PART);
      for (const fit of fitsNear(this.fittings(at), -p.z, at)) closer(boxDistance(fit, p.x, p.y, p.z, this.tmp));
    }
    const k0 = Math.floor((-p.z - 40) / SEGMENT);
    const k1 = Math.floor((-p.z + 40) / SEGMENT);
    for (let k = k0; k <= k1; k++) {
      const { rocks, rim, rimFrom, crystals, boxes, door } = this.partsIn(k);
      for (const rock of rocks) for (const bar of rock) closer(barDistance(bar, p.x, p.y, p.z, this.tmp));
      if (p.y > rimFrom) for (const rock of rim) if (Math.abs(rock[0]!.az - p.z) < 60) for (const bar of rock) closer(barDistance(bar, p.x, p.y, p.z, this.tmp));
      for (const { bar } of crystals) if (Math.abs(bar.az - p.z) < 60) closer(barDistance(bar, p.x, p.y, p.z, this.tmp));
      for (const box of boxes) if (Math.abs(box.z - p.z) < 60) closer(boxDistance(box, p.x, p.y, p.z, this.tmp));
      if (door && Math.abs(door.d + p.z) < 60) for (const leaf of door.leaves) closer(boxDistance(leaf, p.x, p.y, p.z, this.tmp));
    }
    if (Math.abs(p.z + this.course.length) < REACH + 60) closer(this.plant.gap(p.x, p.y, p.z, this.tmp));
    if (-p.z > this.course.length - 340)
      for (const box of this.core.solids) if (Math.abs(box.z - p.z) < 60 + (box.yaw ? box.hx : box.hz)) closer(boxDistance(box, p.x, p.y, p.z, this.tmp));
    return best;
  }

  /** Lets go of what is far from `d`. */
  forget(d: number, behind: number, ahead: number): void {
    this.course.forget(Math.floor((d - behind) / ROW), Math.ceil((d + ahead) / ROW));
    for (const lid of this.lids) lid.forget(Math.floor((d - behind) / ROW), Math.ceil((d + ahead) / ROW));
    for (const k of this.fitted.keys()) if (k < (d - behind) / PART - 1 || k > (d + ahead) / PART + 1) this.fitted.delete(k);
    for (const k of this.parts.keys())
      if (k < (d - behind) / SEGMENT - 1 || k > (d + ahead) / SEGMENT + 1) this.parts.delete(k);
  }
}

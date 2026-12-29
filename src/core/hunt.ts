import { Vector3 } from "three";
import { Departure } from "./autopilot";
import { gentle, RAIDER } from "./data";
import { Flight } from "./flight";
import { leadPoint, passing } from "./guns";
import type { Fighter } from "./fighter";
import { Guard, ROUND } from "./guard";
import { Hunter } from "./hunter";
import { clamp } from "./noise";

export type HuntEvent =
  | { type: "arrive" }
  /** The player comes near the core, and this many are waiting there. */
  | { type: "guards"; count: number }
  /** It is gone. `led`: it hit the rock while it was after the player, or shot up by them. `nth`: how many came before it. */
  | { type: "down"; by: "bolt" | "rock" | "ship"; led: boolean; nth: number }
  /** It fell too far behind and gave up, or left the player to the core. */
  | { type: "lost" }
  /** One of its bolts went past, on this side (-1 left .. 1 right). */
  | { type: "near"; side: number };

/** Where the first one comes, and how much canyon there is between two. */
const FIRST = 1100;
const BETWEEN = 750;
/** Farther behind than this it gives up. */
const LOSE = 600;
/** Closer than this the two ships touch. */
const TOUCH = 5;
const RAM = 45;
/** This far before the core its guards are there, and this far before it they are told of. */
const POST = 1000;
const TELL = 690;

/** How many ships guard the core: one near home, more the farther out. */
export const guardsAt = (danger: number): number => (danger < 0.24 ? 1 : danger < 0.64 ? 2 : 3);

/** One enemy ship and who flies it. */
export interface Raider {
  readonly flight: Flight;
  readonly pilot: Fighter;
  /** It stays at the core. */
  readonly guard: boolean;
  /** How many came before it. */
  readonly nth: number;
  fallen: boolean;
  /** Seconds since it was shot down, and since it turned away for good. */
  gone: number;
  away: number;
  home?: Departure;
}

/** The enemies of one flight: one at a time on the way, and those that guard the core. When they come, who hits whom, and when they are gone. */
export class Hunt {
  readonly foes: Raider[] = [];
  downs = 0;
  events: HuntEvent[] = [];
  /** The one that the player's mark is on. */
  aimed?: Flight;
  private count = 0;
  private next = FIRST;
  private posted = 0;
  private told = false;
  private a = new Vector3();
  private nose = new Vector3();
  private mark = new Vector3();

  constructor(private prey: Flight) {
    // Shooting from a moving cockpit is hard enough: near enough counts, for the player only.
    const { easy } = prey.world.course;
    prey.guns.help = easy ? 2.2 : 1.3;
    if (easy) this.next = FIRST * 2;
  }

  /** The one that matters most: the nearest that is still fighting. */
  get foe(): Flight | undefined {
    let best: Flight | undefined;
    let least = Infinity;
    for (const { flight } of this.foes) {
      const far = flight.pos.distanceTo(this.prey.pos) + (flight.alive ? 0 : 1e5) + (flight.safe ? 1e4 : 0);
      if (far >= least) continue;
      least = far;
      best = flight;
    }
    return best;
  }

  /** How many are still fighting. */
  get about(): number {
    return this.foes.filter((r) => r.flight.alive && !r.flight.safe).length;
  }

  /** The one closest to a good shot at the player. */
  get closest(): Raider | undefined {
    if (!this.prey.alive) return undefined;
    let best: Raider | undefined;
    for (const r of this.foes) if (r.flight.alive && !r.flight.safe && r.pilot.threat > (best?.pilot.threat ?? 0)) best = r;
    return best;
  }

  /** 0 .. 1: how close the enemy is to a good shot at the player. */
  get lock(): number {
    return this.closest?.pilot.threat ?? 0;
  }

  step(dt: number): void {
    const { prey } = this;
    if (prey.world.peace) return;
    if (prey.alive && prey.distance > this.next && prey.world.course.open(prey.distance) && !this.foes.some((r) => !r.guard)) this.arrive();
    this.post();
    for (const r of [...this.foes]) this.move(dt, r);
    this.point();
  }

  private move(dt: number, r: Raider): void {
    const { prey } = this;
    const foe = r.flight;
    if (this.leaves(dt, r)) return;
    foe.step(dt, r.pilot.step(dt, foe));
    for (const side of passing(foe.guns.bolts, prey)) this.events.push({ type: "near", side });
    if (foe.alive && prey.alive) this.touch(foe);

    // The shot that brings it down lands in the player's own step, so it is not enough to look at this one.
    if (!foe.alive && !r.fallen) {
      r.fallen = true;
      this.downs++;
      const shot = foe.shield <= 0 && foe.shotAt;
      this.events.push({ type: "down", by: foe.hurtBy, led: foe.hurtBy === "rock" && (shot || r.pilot.after), nth: r.nth });
      if (!r.guard) this.next = prey.distance + BETWEEN;
    }
    if (!foe.alive) {
      // Kept until what it fired has landed.
      r.gone += dt;
      if (r.gone > 3) this.drop(r);
    } else if (!r.guard && foe.pos.z - prey.pos.z > LOSE) {
      this.events.push({ type: "lost" });
      this.next = prey.distance + BETWEEN;
      this.drop(r);
    }
  }

  /** Near the core the one that came along breaks off: up and out. Its guards do that when there is no core left. */
  private leaves(dt: number, r: Raider): boolean {
    const { prey } = this;
    const { core, course } = prey.world;
    const foe = r.flight;
    if (!foe.alive || (!r.away && (r.guard ? core.alive : prey.distance < course.length - 760))) return false;
    if (!r.away) {
      foe.safe = true;
      prey.guns.targets = prey.guns.targets.filter((t) => t !== foe);
      r.home = new Departure();
      if (!r.guard) this.events.push({ type: "lost" });
    }
    r.away += dt;
    // Under a roof there is no room for that.
    foe.step(dt, { ...r.home!.step(dt, foe), boost: !course.sealed });
    if (r.away > 6) this.drop(r);
    return true;
  }

  private drop(r: Raider): void {
    const { guns } = this.prey;
    guns.targets = guns.targets.filter((t) => t !== r.flight);
    this.foes.splice(this.foes.indexOf(r), 1);
  }

  private join(flight: Flight, pilot: Fighter, guard: boolean): void {
    this.foes.push({ flight, pilot, guard, nth: this.count++, fallen: false, gone: 0, away: 0 });
    this.prey.guns.targets.push(flight);
    flight.guns.targets = [this.prey];
  }

  /** Puts the guards on their rounds before the player can see them, and tells of them later. */
  private post(): void {
    const { prey } = this;
    const { course, core, seed } = prey.world;
    if (!core.alive || !prey.alive) return;
    if (this.posted && !this.told && prey.distance > course.length - TELL) {
      this.told = true;
      const count = this.foes.filter((r) => r.guard && r.flight.alive).length;
      if (count) this.events.push({ type: "guards", count });
    }
    if (this.posted || prey.distance < course.length - POST) return;
    this.posted = guardsAt(course.danger);
    const skill = clamp(0.3 + course.danger * 0.6, 0, 1);
    // They do not all come at once.
    const most = Math.ceil(this.posted * 0.6);
    const may = (): boolean => this.foes.filter((r) => r.guard && r.flight.alive && r.pilot.after).length < most;
    for (let i = 0; i < this.posted; i++) {
      const pilot = new Guard(seed * 37 + i * 11, skill, prey, may);
      const guard = this.raider(0.5 * course.danger);
      const a = (0.15 + i / this.posted) * Math.PI * 2;
      const at = new Vector3(core.pos.x + Math.sin(a) * ROUND, core.foot + 60, core.pos.z + Math.cos(a) * ROUND);
      guard.place(at, a - (pilot.turns * Math.PI) / 2, guard.loadout.ship.cruise);
      this.join(guard, pilot, true);
    }
  }

  /** A ship with a shield thicker than the first one's by this part. */
  private raider(more: number): Flight {
    const { shield } = RAIDER;
    const foe = new Flight(this.prey.world, { ...gentle(RAIDER, this.prey.loadout.pace ?? 1), shield: { ...shield, capacity: Math.round(shield.capacity * (1 + more) * (this.prey.world.course.easy ? 0.5 : 1)) } });
    foe.steady = false;
    return foe;
  }

  /** It comes from behind, high and fast, shooting, and goes past. */
  arrive(behind = 260): Flight {
    const { prey } = this;
    const { course } = prey.world;
    // Each one has a thicker shield than the last, and those far from home a thicker one still.
    const foe = this.raider(0.15 * Math.min(6, this.count) + 0.5 * course.danger);
    const d = Math.max(30, -prey.pos.z - behind);
    const best = new Vector3();
    let air = -Infinity;
    for (let i = -2; i <= 2; i++)
      for (let h = 35; h <= 95; h += 15) {
        this.a.set(course.centre(d) + (i / 3) * course.halfWidth(d), course.floor(d) + h, -d);
        const room = Math.min(20, prey.world.distance(this.a, foe.clearNormal)) + h * 0.05;
        if (room > air) {
          air = room;
          best.copy(this.a);
        }
      }
    foe.place(best, Math.atan(-course.slope(d)), RAIDER.ship.fast);
    const skill = clamp(0.35 + this.count * 0.15 + course.danger * 0.4, 0, 1) * (course.easy ? 0.5 : 1);
    this.join(foe, new Hunter(prey.world.seed * 31 + this.count * 7, skill, prey), false);
    this.events.push({ type: "arrive" });
    return foe;
  }

  /** Marks where the player has to shoot to hit the enemy closest to their nose. */
  private point(): void {
    const { prey } = this;
    prey.aim = undefined;
    if (!prey.alive) return;
    this.nose.set(0, 0, -1).applyQuaternion(prey.quat);
    const { spec } = prey.guns;
    let best = 1.4;
    for (const { flight: at } of this.foes) {
      if (!at.alive || at.safe) continue;
      const far = this.a.copy(at.pos).sub(prey.pos).length();
      const off = this.a.angleTo(this.nose);
      if (off >= best || far < 12 || far > spec.range * 0.75) continue;
      best = off;
      prey.aim = leadPoint(prey.pos, spec.speed + prey.speed, at.pos, at.vel, this.mark);
      this.aimed = at;
    }
    if (!prey.aim) this.aimed = undefined;
  }

  private touch(foe: Flight): void {
    const { prey } = this;
    this.a.copy(prey.pos).sub(foe.pos);
    const far = this.a.length();
    if (far > TOUCH || far < 0.01) return;
    const n = this.a.divideScalar(far).clone();
    prey.pos.addScaledVector(n, TOUCH - far + 0.5);
    prey.vel.addScaledVector(n, 26);
    foe.vel.addScaledVector(n, -26);
    const at = foe.pos.clone().addScaledVector(n, TOUCH / 2);
    prey.struck(RAM, at, n, "ship");
    foe.struck(RAM, at, n.clone().negate(), "ship");
  }
}

import { Vector3 } from "three";
import { FAR, Fighter } from "./fighter";
import type { Flight } from "./flight";
import { clamp, hash01, lerp } from "./noise";

/** `patrol`: rounds of the core. `attack`: straight at its prey, shooting. `away`: past it and off, for another run. */
export type GuardMode = "patrol" | "attack" | "away";

/** How far from the core its rounds are, and how far from it a prey is worth leaving them for. */
export const ROUND = 165;
const LEASH = 720;
/** Farther from the core than this it turns back: where the way narrows it could not turn any more. */
const HOME = 400;
/** An attack ends this close to its prey. */
const NEAR = 85;
/** Height above the floor that it keeps below. */
const TOP = 105;

/** A pilot who stays at the core. It flies in any direction, not along the way: attack, past, round, and again. */
export class Guard extends Fighter {
  mode: GuardMode = "patrol";
  /** Seconds left of what it is doing. */
  private left = 0;
  private due = 0;
  private hidden = false;
  private runs = 0;
  private dest = new Vector3();
  private way = new Vector3();
  private spot = new Vector3();

  constructor(
    seed: number,
    skill: number,
    prey: Flight,
    /** Whether one more may attack now. */
    private may: () => boolean,
  ) {
    super(seed, skill, prey);
    this.left = hash01(seed, 3) * 1.5;
  }

  /** Which way round the core it goes: 1 or -1. */
  get turns(): number {
    return hash01(this.seed, 4) < 0.5 ? -1 : 1;
  }

  get after(): boolean {
    return this.mode === "attack";
  }

  protected override plan(dt: number, me: Flight): void {
    this.sense(dt, me);
    this.left -= dt;
    if (this.flee(dt, me)) return;
    const { prey } = this;
    const c = this.controls;
    const { core } = me.world;
    this.due -= dt;
    if (this.due <= 0) {
      this.due = 0.08;
      // In a tunnel nobody sees it.
      this.hidden = !prey.alive || prey.safe || prey.pos.distanceTo(core.pos) > LEASH || !!me.world.within(prey.pos);
      this.decide(me);
      this.steer(me);
    }
    const dy = this.point(me);
    c.fire = c.boost = false;
    // Slow in the turns, fast on the straight.
    this.tilt = 0;
    const turn = Math.abs(dy);
    c.brake = clamp(Math.max(turn * 1.3 - 0.4, this.clear < 0.9 ? 0.8 : 0), 0, 1);
    c.throttle = turn < 0.4 && this.clear > 1.6 ? (this.mode === "away" ? 0.5 : 0.3) : 0;
    this.aim(dt, me, this.mode === "attack" && !this.hidden && prey.pos.distanceTo(me.pos) < FAR, c);
    this.shake(dt, me);
  }

  private decide(me: Flight): void {
    const { prey } = this;
    const { core } = me.world;
    const far = me.pos.distanceTo(prey.pos);
    if (this.hidden) this.mode = "patrol";
    else if (this.mode === "attack") {
      // Hit, or too close, or it has gone on for long enough: past it, and off.
      const strays = me.pos.distanceTo(core.pos) > HOME && this.spot.copy(me.pos).sub(core.pos).dot(me.vel) > 0;
      if (far < NEAR || strays || this.left <= 0 || (this.hurt > 0 && far < 260 && this.behind(me))) this.off(me);
    } else if (this.left <= 0 && this.may()) {
      this.mode = "attack";
      this.left = 8;
    }
    if (this.mode === "attack") this.dest.copy(prey.pos);
    else if (this.mode === "away") {
      if (me.pos.distanceTo(this.dest) < 50) this.left = Math.min(this.left, 0);
      if (this.left <= 0) this.mode = "patrol";
    }
    if (this.mode !== "patrol") return;
    // On round the core, always the same way.
    const a = Math.atan2(me.pos.x - core.pos.x, me.pos.z - core.pos.z) + this.turns * 0.6;
    this.dest.set(core.pos.x + Math.sin(a) * ROUND, core.foot + 46 + 16 * Math.sin(this.time * 0.6 + this.seed), core.pos.z + Math.cos(a) * ROUND);
  }

  /** Its prey sits behind it. */
  private behind(me: Flight): boolean {
    return this.spot.copy(this.prey.pos).sub(me.pos).dot(me.vel) < 0;
  }

  /** Off to somewhere around the core: far from its prey, and not straight back the way it came. */
  private off(me: Flight): void {
    const { core } = me.world;
    this.mode = "away";
    this.left = lerp(4.6, 3, this.skill);
    this.runs++;
    let best = -Infinity;
    for (let i = 0; i < 12; i++) {
      const a = hash01(this.seed + 5, this.runs, i) * Math.PI * 2;
      const r = lerp(120, 210, hash01(this.seed + 6, this.runs, i));
      this.spot.set(core.pos.x + Math.sin(a) * r, core.foot + lerp(28, 88, hash01(this.seed + 7, this.runs, i)), core.pos.z + Math.cos(a) * r);
      const far = Math.min(320, this.spot.distanceTo(this.prey.pos));
      const score = far - 45 * this.way.copy(this.spot).sub(me.pos).angleTo(me.vel);
      if (score <= best) continue;
      best = score;
      this.dest.copy(this.spot);
    }
  }

  private steer(me: Flight): void {
    const { core } = me.world;
    this.way.copy(this.dest).sub(me.pos).normalize();
    // Followed, it goes there in zigzags.
    const zig = this.chased ? 1 : 0;
    const yaw = Math.atan2(-this.way.x, -this.way.z) + this.dodge.x * zig;
    const pitch = Math.asin(clamp(this.way.y, -1, 1)) + this.dodge.y * 0.45 * zig;
    this.swerve(me, yaw, pitch, Math.min(core.foot + TOP, me.world.course.ceiling(-me.pos.z) - 6), this.prey);
  }
}

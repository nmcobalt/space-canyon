import { Vector3 } from "three";
import { Autopilot } from "./autopilot";
import type { Controls, Flight } from "./flight";
import { leadPoint } from "./guns";
import { clamp, ease, hash01, lerp, noise1, wrap } from "./noise";

/** It shoots at what is within this angle of its nose, and as far away as this. */
const CONE = 0.13;
export const FAR = 520;

/** `break`: a hard turn to somewhere else. `roll`: all the way round, in a corkscrew. `loop`: up, over, and down behind whoever follows. */
export type Trick = "break" | "roll" | "loop";

/** Somebody this close behind it, with their nose this near to it, is after it. */
const TAIL = 420;
const AT = 0.32;
/** How hard it leans into its turns when it is followed, and how wide the corkscrew is. */
const LEAN = 1.25;
/** With less clear air ahead than this, in seconds, the rock matters more than whoever is behind. */
export const TIGHT = 1.2;
const SCREW = 0.6;
/** Seconds between two loops, metres of air it needs all the way round, and how far below the ceiling it stays. */
const AGAIN = 14;
const SPACE = 9;
const BELOW = 5;

/** What every enemy pilot can do: watch its prey, look out for rock, aim and shoot. Where it flies is up to each kind. */
export abstract class Fighter extends Autopilot {
  /** 0 .. 1: how well it has its prey in its sights. */
  lock = 0;
  protected override careful = false;
  protected time = 0;
  /** Seconds since it was hit, counted down. */
  protected hurt = 0;
  /** Seconds of clear air straight ahead, as far as it has looked. */
  protected clear = 2;
  /** It is tuned to the straight look ahead: it flies closer to the walls that way. */
  protected override drift = 0;
  protected seen = new Vector3();
  protected seenVel = new Vector3();
  protected probe = new Vector3();
  protected out = new Vector3();
  /** What it does to shake off whoever follows it. */
  trick?: Trick;
  /** Where it wants to be instead, -1 .. 1 to the side and up. */
  protected dodge = { x: 0, y: 0 };
  /** Seconds it has been followed, and seconds until it tries the next thing. */
  private tailed = 0;
  private rest = 0;
  private think = 0;
  private tried = 0;
  /** How far round it is, and seconds since the last loop. */
  private round = 0;
  private looped = AGAIN * 0.8;
  /** Seconds left in which it levels its wings and waits for enough room to loop. */
  private wish = 0;
  private look = 0;
  private had = Infinity;
  private mark = new Vector3();
  private dir = new Vector3();
  private readonly reaction: number;
  private readonly wobble: number;

  constructor(
    readonly seed: number,
    /** 0 a beginner .. 1 an ace. */
    readonly skill: number,
    protected prey: Flight,
  ) {
    super();
    this.reaction = lerp(0.32, 0.13, skill);
    this.wobble = lerp(0.055, 0.01, skill);
    this.seenVel.copy(prey.vel);
  }

  /** It is after the player at this moment: what happens to it now is their doing. */
  abstract get after(): boolean;
  /** 0 .. 1: how close it is to a good shot. */
  get threat(): number {
    return this.lock;
  }

  protected sense(dt: number, me: Flight): void {
    const { prey } = this;
    this.time += dt;
    const has = me.shield + me.hull;
    this.hurt = has < this.had - 1 ? 1.6 : this.hurt - dt;
    this.had = has;
    // Where the prey is it sees at once, where it is going only after a moment. That is what a sharp turn wins.
    this.seen.copy(prey.pos);
    this.seenVel.lerp(prey.vel, ease(dt, this.reaction));
    this.look -= dt;
    if (this.look > 0) return;
    this.look = 0.1;
    this.clear = this.clearAhead(me);
  }

  /** Its prey has turned the tables, and it has noticed. */
  get chased(): boolean {
    return this.tailed > lerp(0.45, 0.15, this.skill);
  }

  /** Sees whether somebody is on its tail, and goes on with a loop, which nothing else may disturb: then it returns true. */
  protected flee(dt: number, me: Flight): boolean {
    const { prey } = this;
    this.spin = 0;
    this.raw = false;
    this.looped += dt;
    this.rest -= dt;
    this.probe.copy(me.pos).sub(prey.pos);
    const far = this.probe.length();
    const behind = this.probe.dot(me.vel) > 0;
    const on = prey.alive && !prey.safe && behind && far < TAIL && (this.hurt > 0 || this.probe.angleTo(this.out.set(0, 0, -1).applyQuaternion(prey.quat)) < AT);
    this.tailed = clamp(this.tailed + (on ? dt : -dt * 0.7), 0, 1.4);
    if (this.trick !== "loop") return false;
    this.round += Math.hypot(me.yawSpeed, me.pitchSpeed) * dt;
    if (this.round > Math.PI * 2 - 0.3) {
      this.trick = undefined;
      this.looped = this.rest = 0;
      return false;
    }
    this.over(this.controls);
    this.raw = true;
    this.lock = 0;
    me.aim = undefined;
    return true;
  }

  /** Pulls and brakes, so that the loop stays small. */
  private over(c: Controls): void {
    c.yaw = c.roll = c.throttle = 0;
    c.pitch = c.brake = 1;
    c.fire = c.boost = false;
  }

  /** Bends what the pilot has planned: into hard turns that lean, and now and then into a roll or a loop. */
  protected shake(dt: number, me: Flight): void {
    const c = this.controls;
    // With rock ahead, or on its way through a closing gap, it has other worries.
    if (!this.chased || this.tilt || this.clear < TIGHT) {
      this.trick = undefined;
      return;
    }
    if (this.trick === "roll") {
      this.round += Math.abs(me.rollSpeed) * dt;
      if (this.round > Math.PI * 2 - 0.5) this.trick = undefined;
    }
    if (this.wish > 0) {
      this.wish -= dt;
      this.think -= dt;
      if (this.think <= 0) {
        this.think = 0.1;
        if (this.fits(me)) {
          this.trick = "loop";
          this.round = this.wish = 0;
        }
      }
    } else if (this.rest <= 0 && this.trick !== "roll") this.next();
    if (this.trick === "loop") {
      this.over(c);
      this.raw = true;
    } else if (this.trick === "roll") {
      this.spin = this.dodge.x < 0 ? -1 : 1;
      // The nose goes round too: that makes a corkscrew of it.
      const wide = SCREW * clamp((this.clear - TIGHT) * 2, 0, 1);
      c.yaw = clamp(c.yaw + Math.cos(this.round) * this.spin * wide, -1, 1);
      c.pitch = clamp(c.pitch + Math.sin(this.round) * wide, -1, 1);
    } else if (this.wish <= 0) this.tilt = clamp(c.yaw * 1.6, -1, 1) * LEAN;
  }

  private next(): void {
    const n = this.tried++;
    const luck = (k: number): number => hash01(this.seed + 8, n, k);
    // Always away from where it is now, so that every one of them is a real change.
    const side = this.dodge.x > 0 ? -1 : this.dodge.x < 0 ? 1 : luck(0) < 0.5 ? -1 : 1;
    this.dodge.x = side * lerp(0.45, 1, luck(1));
    this.dodge.y = lerp(-1, 1, luck(2));
    this.round = 0;
    this.rest = lerp(1.2, 0.7, this.skill) * lerp(0.75, 1.25, luck(3));
    const what = luck(4);
    this.trick = what > 0.55 && this.clear > 1.5 ? "roll" : "break";
    if (what < lerp(0.08, 0.16, this.skill) && this.looped > AGAIN) this.wish = 1;
  }

  /** Flies the loop in its head first: it needs air all the way round. */
  private fits(me: Flight): boolean {
    if (Math.abs(me.roll) > 0.35 || Math.abs(me.pitch) > 0.3) return false;
    const { world } = me;
    const { ship } = me.loadout;
    const step = 0.1;
    let { speed, pitch } = me;
    let rate = 0;
    const at = this.probe.copy(me.pos);
    const vel = this.mark.copy(me.vel);
    for (let t = 0; t < 9 && pitch < Math.PI * 2; t += step) {
      speed = Math.max(ship.slow, speed - ship.thrust * 1.5 * step);
      const rush = clamp((speed - ship.slow) / (ship.boost - ship.slow), 0, 1);
      rate += (ship.pitchRate * me.loadout.agility * (1.12 - 0.42 * rush) - rate) * ease(step, ship.response);
      pitch += rate * step;
      this.dir.set(-Math.sin(me.yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(me.yaw) * Math.cos(pitch)).multiplyScalar(speed);
      vel.lerp(this.dir, ease(step, ship.drift));
      at.addScaledVector(vel, step);
      if (at.y > world.course.ceiling(-at.z) - BELOW || world.distance(at, this.out) < SPACE) return false;
    }
    return true;
  }

  /** Points the nose at its prey and fires as soon as it is in front of it, with nothing in between. It waits for no lock. */
  protected aim(dt: number, me: Flight, on: boolean, c: Controls): void {
    let lock = 0;
    me.aim = undefined;
    if (on) {
      leadPoint(me.pos, me.guns.spec.speed + me.speed, this.seen, this.seenVel, this.dir).sub(me.pos);
      const yaw = wrap(Math.atan2(-this.dir.x, -this.dir.z) - me.yaw);
      const pitch = Math.atan2(this.dir.y, Math.hypot(this.dir.x, this.dir.z)) - me.pitch;
      const dy = yaw + this.wobble * noise1(this.seed, this.time * 1.7);
      const dp = pitch + this.wobble * noise1(this.seed + 1, this.time * 1.9);
      const off = Math.hypot(yaw, pitch);
      if (off < 0.5 && this.sees(me)) {
        lock = clamp(1.15 - off / 0.3, 0, 1);
        if (this.clear > 1.25) {
          c.yaw = clamp(-dy * 5, -1, 1);
          c.pitch = clamp(dp * 5, -1, 1);
        }
        // Its guns turn the last bit, as the player's do, but to where it thinks its prey will be.
        const far = this.dir.length();
        const [ty, tp] = [me.yaw + dy, me.pitch + dp];
        me.aim = this.mark.set(-Math.sin(ty) * Math.cos(tp), Math.sin(tp), -Math.cos(ty) * Math.cos(tp)).multiplyScalar(far).add(me.pos);
        c.fire = Math.hypot(dy, dp) < CONE;
      }
    }
    this.lock += (lock - this.lock) * ease(dt, 0.12);
  }

  private sees(me: Flight): boolean {
    for (let i = 1; i < 8; i++) {
      this.probe.lerpVectors(me.pos, this.seen, i / 8);
      if (me.world.distance(this.probe, this.out) < 1) return false;
    }
    return true;
  }

  private clearAhead(me: Flight): number {
    const need = lerp(7, 8, this.skill);
    for (let t = 0.15; t < 1.9; t += 0.15) {
      this.probe.copy(me.pos).addScaledVector(me.vel, t);
      if (me.world.distance(this.probe, this.out) < need) return t;
    }
    return 2;
  }
}

import { FAR, Fighter, TIGHT } from "./fighter";
import type { Flight } from "./flight";
import { clamp, lerp, noise1 } from "./noise";

/** `lead`: ahead of its prey, running. `drop`: braking to fall in behind it. `chase`: behind it. */
export type HunterMode = "lead" | "drop" | "chase";

/** How far behind it waits between two attacks, and how close an attack brings it. */
const REST = 140;
const CLOSE = 55;
/** After a loop it does not shoot from farther away than this. */
const NEAR = 220;

/**
 * An enemy pilot. It flies by the same rules as the player and sees the canyon as the autopilot does, but late: it
 * reacts after a moment and leaves less room the bolder it is, so it can be led into the rock.
 */
export class Hunter extends Fighter {
  mode: HunterMode = "chase";
  /** True while it closes in. It shoots from farther back too. */
  attacking = true;
  /** The first attack, on arrival, ends with it going past. */
  private pass = true;
  private modeFor = 0;
  private left: number;
  private looping = false;
  /** A loop leaves it far behind: it catches up before it shoots. */
  private late = false;
  /** How far along its weaving it is. */
  private weave = 0;

  constructor(seed: number, skill: number, prey: Flight) {
    super(seed, skill, prey);
    this.room = lerp(15, 13, skill);
    this.left = 9;
  }

  get after(): boolean {
    return this.mode === "chase";
  }

  override get threat(): number {
    return this.mode === "lead" ? 0 : this.lock;
  }

  private turn(mode: HunterMode, seconds: number): void {
    this.mode = mode;
    this.left = seconds;
    this.modeFor = 0;
    this.attacking = false;
  }

  protected override plan(dt: number, me: Flight): void {
    this.sense(dt, me);
    if (this.flee(dt, me)) {
      this.looping = true;
      return;
    }
    super.plan(dt, me);
    const c = this.controls;
    const { prey } = this;
    // Out of a loop, and whoever was behind it may be in front of it now.
    if (this.looping) {
      this.looping = false;
      if (me.pos.z > prey.pos.z + 10) {
        // One attack, and then past it again: a loop must not win the fight for good.
        this.turn("chase", 5.5);
        this.pass = this.attacking = this.late = true;
      }
    }
    this.modeFor += dt;
    this.left -= dt;
    this.weave += dt * (this.hurt > 0 ? 2.4 : 1);
    // Under fire it does not stay in front.
    if (this.hurt > 0 && this.mode === "lead") this.left = Math.min(this.left, 0.7);
    const gap = me.pos.z - prey.pos.z;
    const pace = -this.seenVel.z;

    c.fire = false;
    const bend = c.brake;
    let want = pace;
    if (!prey.alive) want = me.loadout.ship.cruise;
    else if (this.mode === "lead") {
      // Overtakes, then stays in view for a while.
      want = pace + clamp((130 + gap) * 1.2, -60, 85);
      if (this.left <= 0 && gap < -70) this.turn("drop", 9);
    } else if (this.mode === "drop") {
      want = me.loadout.ship.slow;
      if (gap > 45) this.turn("chase", 1.6);
      else if (this.left <= 0) this.turn("lead", 4);
    } else {
      if (this.late) {
        this.left = 5.5;
        this.late = gap > NEAR;
      }
      if (this.pass && (gap < CLOSE || this.left <= 0)) {
        this.pass = false;
        this.turn("lead", lerp(4, 2.5, this.skill));
      } else if (this.left <= 0) {
        this.attacking = !this.attacking && prey.alive;
        this.left = this.attacking ? 5.5 : lerp(2.6, 1.2, this.skill);
      }
      if (this.attacking && gap < CLOSE) {
        this.attacking = false;
        this.left = lerp(2.6, 1.2, this.skill);
      }
      const goal = this.attacking ? CLOSE - 20 : REST;
      want = pace + clamp((gap - goal) * 0.75, -70, 130);
      // Its prey braked and it shot past.
      if (gap < -6) this.turn("lead", lerp(4.5, 3, this.skill));
    }
    const { ship } = me.loadout;
    // Rock coming up: off the throttle, whatever the plan was.
    if (this.clear < 1.2) want = Math.min(want, ship.cruise * 0.85);
    c.throttle = clamp((want - ship.cruise) / (ship.fast - ship.cruise), 0, 1);
    c.brake = Math.max(bend, clamp((ship.cruise - want) / (ship.cruise - ship.slow), 0, 1));
    const straight = Math.abs(c.yaw) < 0.5 && bend <= 0;
    c.boost = want > ship.fast + 25 && straight && this.clear > 1.7 && (me.boosting || me.boostFuel > 0.5);

    this.aim(dt, me, this.mode !== "lead" && !(this.mode === "chase" && this.late) && prey.alive && gap > 15 && gap < FAR, c);
    this.shake(dt, me);
  }

  /** Pulls the choice of the way towards its prey's line, or from side to side when it is the one being chased. */
  protected override lean(x: number, y: number, e: number, me: Flight): number {
    const { course } = me.world;
    const { prey } = this;
    const gap = me.pos.z - prey.pos.z;
    let wx: number;
    let wy: number;
    if (this.mode === "chase") {
      const d = -prey.pos.z;
      wx = course.centre(e) + (prey.pos.x - course.centre(d));
      wy = course.floor(e) + (prey.pos.y - course.floor(d));
    } else if (this.chased) {
      // Followed, it throws itself from one side to the other.
      wx = course.centre(e) + this.dodge.x * course.halfWidth(e) * 0.75;
      wy = course.floor(e) + 44 + this.dodge.y * 30;
    } else {
      wx = course.centre(e) + noise1(this.seed + 2, this.weave * 0.9) * course.halfWidth(e) * 0.9;
      wy = course.floor(e) + 40 + noise1(this.seed + 3, this.weave * 0.75) * 34;
    }
    let score = -Math.hypot(x - wx, y - wy) * (this.chased && this.mode !== "chase" && this.clear > TIGHT ? 0.3 : 0.16);
    // Going past, it keeps its distance.
    if (Math.abs(gap) < 80 && prey.alive) {
      const by = Math.hypot(x - prey.pos.x - (course.centre(e) - course.centre(-prey.pos.z)), y - prey.pos.y);
      if (by < 24) score -= (24 - by) * 1.6;
    }
    // With rock ahead, only the way out counts.
    return this.clear < 0.9 ? score * 0.25 : score;
  }
}

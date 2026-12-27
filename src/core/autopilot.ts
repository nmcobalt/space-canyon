import { Vector3 } from "three";
import type { Controls, Flight } from "./flight";
import { idle } from "./flight";
import { clamp, wrap } from "./noise";
import { Trench } from "./trench";

/** Free turns: metres of air it likes, how far it keeps from somebody else, and the seconds it looks ahead, in steps. */
const ROOM = 14;
const WIDE = 24;
const AHEAD = 1.65;
const STEP = 0.15;

/**
 * Flies a ship down a course: behind the title screen, in the tests that prove a course can be flown, and as
 * the eyes of the enemies. It tries a fan of points ahead and takes the one with most air on the way there.
 */
export class Autopilot {
  readonly controls: Controls = idle();
  /** Metres of air that are enough: more than this is not worth a detour. */
  protected room = 16;
  /** How much of the way to a point it thinks it goes on as it flies now, before it has turned there: 0 not at all, 0.5 all that it can.
   *  Only on the giant ship, where what stands in the way is wide and square. */
  protected drift = 0.4;
  /** The angle it wants to be rolled at: only to get through a standing gap. */
  protected tilt = 0;
  /** All the way round instead: 1 to the right, -1 to the left. */
  protected spin = 0;
  /** The controls are meant as they are, for the ship as it lies and not as if it were level. */
  protected raw = false;
  protected wait = 0;
  /** Where a free turn is to end. */
  private yaw = 0;
  private pitch = 0;
  /** It would rather be late than touch a wall. */
  protected careful = true;
  private goal = new Vector3();
  private p = new Vector3();
  private n = new Vector3();
  private to = new Vector3();

  step(dt: number, f: Flight): Controls {
    this.plan(dt, f);
    const c = this.controls;
    if (this.raw) return c;
    c.roll = this.spin || clamp(wrap(this.tilt - f.roll) * 2.6, -1, 1);
    // It thinks in left and right, up and down. The stick moves with the ship.
    const { yaw, pitch } = c;
    const cos = Math.cos(f.roll);
    const sin = Math.sin(f.roll);
    c.yaw = clamp(yaw * cos - pitch * sin, -1, 1);
    c.pitch = clamp(yaw * sin + pitch * cos, -1, 1);
    return c;
  }

  /** On its way in to the core, or out again for another run at it. */
  private going: "in" | "out" = "in";

  /** Runs at the core, shooting, turns away before it, and comes back. */
  private storm(f: Flight): void {
    const { core } = f.world;
    const c = this.controls;
    this.to.copy(core.pos).sub(f.pos);
    const far = Math.hypot(this.to.x, this.to.z);
    if (this.going === "in" && far < 85) {
      this.going = "out";
      // Past it on the side it is already on, towards where there is room.
      const s = Math.sign(this.p.set(1, 0, 0).applyQuaternion(f.quat).dot(this.to)) || 1;
      this.goal.set(-this.to.z, 0, this.to.x).normalize().multiplyScalar(-s * 125).addScaledVector(this.to.setY(0).normalize(), 60).add(core.pos);
    } else if (this.going === "out" && (f.pos.distanceTo(this.goal) < 45 || far > 165)) this.going = "in";
    this.to.copy(this.going === "in" ? core.pos : this.goal).sub(f.pos);
    const dy = wrap(Math.atan2(-this.to.x, -this.to.z) - f.yaw);
    const dp = Math.atan2(this.to.y, Math.hypot(this.to.x, this.to.z)) - f.pitch;
    c.yaw = clamp(-dy * 3.4, -1, 1);
    c.pitch = clamp(dp * 3.4, -1, 1);
    c.throttle = 0;
    c.brake = far < 330 ? 1 : 0;
    c.fire = this.going === "in" && Math.hypot(dy, dp) < 0.09 && far < 600;
    this.tilt = 0;
  }

  /** Where to go, as if the ship were always level. */
  protected plan(dt: number, f: Flight): void {
    const { core, course } = f.world;
    this.controls.fire = false;
    if (core.alive && -f.pos.z > course.length - 420) {
      this.storm(f);
      return;
    }
    this.wait -= dt;
    if (this.wait <= 0) {
      this.wait = 0.08;
      this.choose(f);
    }
    this.follow(f);
    const c = this.controls;
    const d = -f.pos.z;
    const door = f.world.doorAfter(d - 12, 700);
    if (!door?.closing) return;
    // Hurry while it closes, and go through on its side when it is too late for that.
    const t = (door.d - d) / f.speed;
    const gap = door.gapIn(t);
    if (gap < 12) c.throttle = 1;
    if (door.kind === "slide" && gap < 7 && t < 1) this.tilt = Math.PI / 2;
  }

  /** On to the point that it has chosen. */
  protected follow(f: Flight): void {
    const { course } = f.world;
    const c = this.controls;
    this.to.copy(this.goal).sub(f.pos);
    const wantYaw = Math.atan2(-this.to.x, -this.to.z);
    const wantPitch = Math.atan2(this.to.y, Math.hypot(this.to.x, this.to.z));
    const dy = wrap(wantYaw - f.yaw);
    c.yaw = clamp(-dy * 3.4, -1, 1);
    c.pitch = clamp((wantPitch - f.pitch) * 3.4, -1, 1);
    // Slower round a bend, much slower on the way between the walls.
    c.brake = clamp(Math.abs(dy) * (this.careful && -f.pos.z < course.length - 900 ? 5 : 2.2) - 0.55, 0, 1);
    c.throttle = 0;
    this.tilt = 0;
  }

  /** Turns to where `swerve` has decided. How far that still is to the side, in radians. */
  protected point(f: Flight): number {
    const dy = wrap(this.yaw - f.yaw);
    this.controls.yaw = clamp(-dy * 3.4, -1, 1);
    this.controls.pitch = clamp((this.pitch - f.pitch) * 3.4, -1, 1);
    return dy;
  }

  /**
   * Looks for a way to turn to a direction where there is no course to follow: tries a fan of turns, each flown out for a
   * moment, and takes the one that has room and leads there. It stays below `top`, and keeps clear of `other`.
   */
  protected swerve(me: Flight, wantYaw: number, up0: number, top: number, other?: Flight): void {
    const { world } = me;
    const { p, n, to } = this;
    const wantPitch = clamp(up0, -0.6, 0.6);
    const turn = me.loadout.ship.yawRate * 0.7 * STEP;
    let best = -Infinity;
    for (let i = -6; i <= 5; i++) {
      // The first one is straight at it.
      const off = i === -6 ? clamp(wrap(wantYaw - me.yaw), -2.4, 2.4) : i * 0.4;
      for (const pitch of [wantPitch, -0.4, -0.1, 0.2, 0.5]) {
        let yaw = 0;
        let up = me.pitch;
        let air = ROOM;
        let cost = 0;
        p.copy(me.pos);
        for (let t = STEP; t <= AHEAD; t += STEP) {
          yaw += clamp(off - yaw, -turn, turn);
          up += clamp(pitch - up, -turn, turn);
          const flat = Math.cos(up) * me.speed * STEP;
          p.x -= Math.sin(me.yaw + yaw) * flat;
          p.y += Math.sin(up) * me.speed * STEP;
          p.z -= Math.cos(me.yaw + yaw) * flat;
          air = Math.min(air, world.distance(p, n));
          if (other) {
            // Not into it, wherever that will be by then.
            const by = to.copy(other.vel).multiplyScalar(t).add(other.pos).distanceTo(p);
            if (by < WIDE) cost += (WIDE - by) * 1.5;
          }
          if (p.y > top) cost += (p.y - top) * 0.3;
          if (air > 3) continue;
          // The later it hits something, the more time there is to think again.
          cost += 90 - 45 * t;
          break;
        }
        const dir = Math.cos(pitch) * Math.cos(wantPitch) * Math.cos(wrap(me.yaw + off - wantYaw)) + Math.sin(pitch) * Math.sin(wantPitch);
        const score = air * 2.4 - Math.acos(clamp(dir, -1, 1)) * 15 - cost;
        if (score <= best) continue;
        best = score;
        this.yaw = me.yaw + off;
        this.pitch = pitch;
      }
    }
  }

  /** What else speaks for a point, in the same currency as the room around it. */
  protected lean(_x: number, _y: number, _e: number, _f: Flight): number {
    return 0;
  }

  /** The next point to fly to. `way` -1: back to where the course begins. */
  protected choose(f: Flight, way: 1 | -1 = 1): void {
    const { course } = f.world;
    const d = -f.pos.z;
    let best = -Infinity;
    // Faster, it has to look farther.
    const reach = Math.max(1, f.speed / 130);
    const drift = course instanceof Trench ? this.drift : 0;
    for (const near of [75, 135]) {
      const ahead = near * reach;
      const e = d + ahead * way;
      const looks = Math.ceil(ahead / 13);
      // In the wide place at the end the way goes on through one opening, and that is in the middle.
      const middle = way > 0 && e > course.length - 500 ? 9 : 0.6;
      this.to.copy(f.vel).normalize();
      const w = course.halfWidth(e);
      const cx = course.centre(e);
      const fy = course.floor(e);
      for (let i = -3; i <= 3; i++) {
        for (let j = 0; j < 5; j++) {
          const x = cx + (i / 3) * w * 0.75;
          const y = fy + 16 + j * 15;
          let air = Infinity;
          for (let s = 1; s <= looks && air > 0; s++) {
            // Not straight there: what flies one way takes a while to fly another.
            const u = s / looks;
            const mid = 2 * u * (1 - u);
            this.p.set(x, y, -e).sub(f.pos).multiplyScalar(u * u + mid * (0.5 - drift)).addScaledVector(this.to, mid * drift * ahead).add(f.pos);
            air = Math.min(air, f.world.distance(this.p, this.n));
          }
          // Room first, then the middle of the canyon, low, and not far from the last choice.
          const score =
            Math.min(air, this.room) * 3 - Math.abs(i) * middle - Math.abs(y - fy - 34) * 0.05 + (near > 100 ? 3 : 0) -
            Math.hypot(x - this.goal.x, y - this.goal.y) * 0.03 + this.lean(x, y, e, f);
          if (score > best) {
            best = score;
            this.goal.set(x, y, -e);
          }
        }
      }
    }
  }
}

/** So far from the core its hall is wide enough to turn round in, and from here on the way back can be followed. So far out it goes round the core. */
const HALL = 440;
const LANE = 300;
const ROUND = 340;

/** Takes a ship home when the work is done: up out of the canyon and away, or under a roof back out the way it came. */
export class Departure extends Autopilot {
  private way = new Vector3();
  /** It is on the way back, and stays on it. */
  private homing = false;

  /** Room to turn, but walls all round: to where the way goes on from here. */
  private turn(dt: number, f: Flight, x: number, y: number, z: number, top: number): void {
    const c = this.controls;
    this.wait -= dt;
    if (this.wait <= 0) {
      this.wait = 0.08;
      const to = this.way.set(x, y, z).sub(f.pos);
      this.swerve(f, Math.atan2(-to.x, -to.z), Math.atan2(to.y, Math.hypot(to.x, to.z)), top);
    }
    c.throttle = 0;
    c.brake = clamp(Math.abs(this.point(f)) * 1.3 - 0.4, 0, 1);
    this.tilt = 0;
  }

  /** Round the core to the opening that the way leads to, through that, and on until it is out in the open. */
  private back(dt: number, f: Flight): void {
    const { course, core } = f.world;
    const d = -f.pos.z;
    const left = course.length - d;
    const ahead = Math.cos(f.yaw);
    if (left > LANE && ahead < -0.8) this.homing = true;
    else if (left < LANE || (left > HALL && ahead > 0.3)) this.homing = false;
    if (this.homing || left > HALL) {
      // In the narrow part nobody can turn: on to the hall first, for whoever flies that way.
      this.wait -= dt;
      if (this.wait <= 0) {
        this.wait = 0.08;
        this.choose(f, this.homing ? -1 : 1);
      }
      this.follow(f);
      // There is no hurry any more.
      this.controls.brake = Math.max(this.controls.brake, 0.5);
      return;
    }
    const [x, z] = [f.pos.x - core.pos.x, f.pos.z - core.pos.z];
    const y = core.foot + 40;
    const top = core.foot + course.rim(d) - 30;
    const a = Math.atan2(x, z);
    // Behind the ring wall it goes round it, and in the lane and inside the ring straight to the way out.
    if (Math.hypot(x, z) > 262 && Math.abs(a) > 0.35) {
      const b = a - Math.sign(a) * 0.5;
      this.turn(dt, f, core.pos.x + Math.sin(b) * ROUND, y, core.pos.z + Math.cos(b) * ROUND, top);
    } else {
      const e = left < 230 ? course.length - 262 : d - 160;
      this.turn(dt, f, course.centre(e), y, -e, top);
    }
  }

  protected override plan(dt: number, f: Flight): void {
    const c = this.controls;
    const { course } = f.world;
    const d = -f.pos.z;
    c.fire = c.boost = false;
    // Out of the mouth of a cave there is nothing but air.
    const out = course.sealed && d < -90;
    if (course.sealed && !out) {
      this.back(dt, f);
      return;
    }
    const over = f.pos.y - course.ceiling(d);
    if (!out && f.pos.y < course.floor(d) + course.rim(d) + 12) {
      // Between the walls: up, on the side where there is room.
      this.turn(dt, f, f.pos.x - Math.sin(f.yaw) * 200, f.pos.y + 130, f.pos.z - Math.cos(f.yaw) * 200, Infinity);
      c.throttle = f.clearance > 25 ? 1 : 0;
      return;
    }
    c.yaw = clamp((out ? wrap(f.yaw - Math.PI) : f.yaw) * 2, -1, 1);
    c.pitch = clamp(((over < 260 ? 0.5 : 0.04) - f.pitch) * 2.4, -1, 1);
    c.throttle = 1;
    c.brake = 0;
    this.tilt = 0;
  }
}

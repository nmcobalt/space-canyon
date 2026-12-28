import { Quaternion, Vector3 } from "three";
import { MISSILES, type MissileSpec } from "./data";
import type { Flare } from "./flares";
import type { Flight } from "./flight";
import type { Target } from "./guns";
import type { Hunt, Raider } from "./hunt";
import { clamp, hash01, lerp } from "./noise";
import type { Battery } from "./turrets";

/** Its engine starts at this speed and pushes this hard, m/s². */
const START = 70;
const PUSH = 230;
/** It goes off this close to its target. */
const FUSE = 6;
/** How far its eye reaches for flares, and how wide it looks (the cosine of the angle). */
const EYE = 330;
const WIDE = 0.78;
/** A target farther round than this it has missed: it does not come back. */
const MISSED = 0.05;
/** An enemy ship fires between these distances, after it had its prey in its sights for so many seconds. */
const NEAR = 105;
const FAR = 480;
const HOLD = 0.9;

export type MissileEvent =
  | { type: "launch"; from: Vector3; by: "gun" | "ship" }
  /** It has taken a flare for the ship. */
  | { type: "fooled"; missile: Missile }
  /** It is gone. "hit": at the player. "shot": they shot it down. */
  | { type: "blast"; at: Vector3; how: "hit" | "rock" | "shot" | "flare" | "spent" };

/** One missile in the air. It can be shot down like anything else that flies. */
export class Missile implements Target {
  readonly pos = new Vector3();
  readonly vel = new Vector3();
  readonly quat = new Quaternion();
  readonly half = new Vector3(0.9, 0.9, 1.8);
  readonly wasPos = new Vector3();
  health = 10;
  speed = START;
  age = 0;
  gone = false;
  /** A flare it has fallen for. */
  decoy?: Flare;
  /** It has lost what it was after and only flies on. */
  blind = false;
  /** The flares it has looked at already: one look each. */
  readonly seen = new WeakSet<Flare>();
  /** The way out of rock that comes near, as far as it has looked. */
  readonly away = new Vector3();
  look = 0;

  constructor(
    readonly spec: MissileSpec,
    readonly nth: number,
  ) {}

  get alive(): boolean {
    return !this.gone && this.health > 0;
  }

  /** It is after the player. */
  get homing(): boolean {
    return this.alive && !this.blind && !this.decoy;
  }

  struck(damage: number): void {
    this.health -= damage;
  }
}

interface Rail {
  left: number;
  wait: number;
  held: number;
}

const NOSE = new Vector3(0, 0, -1);

/** All missiles of one flight: who fires them and when, how they fly, what fools them and what they hit. */
export class Missiles {
  readonly list: Missile[] = [];
  events: MissileEvent[] = [];
  /** How many the player has shaken off, by flares, by rock or by a turn. */
  dodged = 0;
  fired = 0;
  private rails = new WeakMap<Raider, Rail>();
  private at = new Vector3();
  private dir = new Vector3();
  private n = new Vector3();
  private axis = new Vector3();
  private q = new Quaternion();

  constructor(private prey: Flight) {}

  /** How many may be after the player at the same time: more, the farther from home. */
  get most(): number {
    return 1 + Math.round(this.prey.world.course.danger * 2);
  }

  /** The one that gets here first, and in how many seconds. */
  get next(): { missile: Missile; far: number; left: number } | undefined {
    let best: { missile: Missile; far: number; left: number } | undefined;
    for (const m of this.list) {
      if (!m.homing) continue;
      const far = this.at.copy(this.prey.pos).sub(m.pos).length();
      const closing = this.dir.copy(m.vel).sub(this.prey.vel).dot(this.at) / (far || 1);
      const left = far / Math.max(20, closing);
      if (!best || left < best.left) best = { missile: m, far, left };
    }
    return best;
  }

  /** Whether one is so near that a flare should go now: for those who have no thumb left for the button. One flare every so often, not a stream. */
  get flareNow(): boolean {
    const left = this.next?.left ?? Infinity;
    return left < 2 && left % 0.6 < 0.12;
  }

  /** What kind is fired at a pilot who is this far, by somebody who is `extra` better armed than most. */
  private kind(extra: number): MissileSpec {
    const { course } = this.prey.world;
    const level = course.danger * 1.5 + course.difficulty(-this.prey.pos.z) * 0.5 + extra;
    return MISSILES[level < 0.55 ? 0 : level < 1.2 ? 1 : 2]!;
  }

  launch(from: Vector3, dir: Vector3, speed: number, by: "gun" | "ship", spec = this.kind(hash01(this.prey.world.seed + 96, this.fired) * 0.35)): Missile {
    const m = new Missile(spec, this.fired++);
    m.pos.copy(from);
    m.wasPos.copy(from);
    m.speed = START + speed;
    m.vel.copy(dir).normalize();
    m.quat.setFromUnitVectors(NOSE, m.vel);
    m.vel.multiplyScalar(m.speed);
    this.list.push(m);
    this.prey.guns.targets.push(m);
    this.events.push({ type: "launch", from: from.clone(), by });
    return m;
  }

  step(dt: number, hunt?: Hunt, battery?: Battery): void {
    const { prey } = this;
    const hidden = !prey.alive || prey.safe || !!prey.world.within(prey.pos);
    let after = this.list.filter((m) => m.homing).length;
    if (battery) {
      for (const { from, dir } of battery.launches.splice(0)) {
        if (hidden || after >= this.most) continue;
        this.launch(from, dir, 0, "gun");
        after++;
      }
      battery.hold = after >= this.most;
    }
    for (const r of hunt?.foes ?? []) if (this.arm(dt, r) && !hidden && after < this.most) {
      const { flight } = r;
      const rail = this.rails.get(r)!;
      rail.left--;
      rail.held = 0;
      rail.wait = lerp(12, 7, r.pilot.skill);
      this.dir.copy(NOSE).applyQuaternion(flight.quat);
      this.launch(this.at.set(0, -1.6, -2).applyQuaternion(flight.quat).add(flight.pos).clone(), this.dir, flight.speed, "ship", this.kind(r.pilot.skill * 0.3));
      after++;
    }
    for (let i = this.list.length - 1; i >= 0; i--) {
      const m = this.list[i]!;
      this.fly(dt, m);
      if (!m.gone) continue;
      this.list.splice(i, 1);
      prey.guns.targets = prey.guns.targets.filter((t) => t !== m);
    }
  }

  /** Whether this enemy is ready to fire one: it has some left, and has had its prey in its sights long enough. */
  private arm(dt: number, r: Raider): boolean {
    let rail = this.rails.get(r);
    // The better the pilot, the more it carries.
    if (!rail) this.rails.set(r, (rail = { left: 1 + Math.floor(r.pilot.skill * 3), wait: 4, held: 0 }));
    rail.wait -= dt;
    const far = r.flight.pos.distanceTo(this.prey.pos);
    const ready = r.flight.alive && !r.flight.safe && rail.left > 0 && rail.wait <= 0 && far > NEAR && far < FAR && r.pilot.threat > 0.45;
    rail.held = ready ? rail.held + dt : 0;
    return rail.held > HOLD;
  }

  private end(m: Missile, how: Extract<MissileEvent, { type: "blast" }>["how"]): void {
    if (how !== "hit" && how !== "shot" && !m.blind && !m.decoy) this.dodged++;
    m.gone = true;
    this.events.push({ type: "blast", at: m.pos.clone(), how });
  }

  /** Every flare it can see gets one chance to look more like the ship than the ship does. */
  private tempt(m: Missile): void {
    const { prey } = this;
    const { lure } = prey.flares.spec;
    this.dir.copy(m.vel).normalize();
    for (const f of prey.flares.burning) {
      if (m.seen.has(f) || f.age < 0.12) continue;
      const far = this.at.copy(f.pos).sub(m.pos).length();
      if (far > EYE || this.at.dot(this.dir) < far * WIDE) continue;
      m.seen.add(f);
      // From far away a small light is not much.
      const chance = (lure / m.spec.wits) * lerp(1, 0.45, clamp((far - 60) / (EYE - 60), 0, 1));
      if (hash01(prey.world.seed + 97, m.nth, f.nth) >= chance) continue;
      m.decoy = f;
      this.dodged++;
      this.events.push({ type: "fooled", missile: m });
      return;
    }
  }

  private fly(dt: number, m: Missile): void {
    const { prey } = this;
    const { world } = prey;
    m.wasPos.copy(m.pos);
    if (m.health <= 0) return this.end(m, "shot");
    m.age += dt;
    if (m.age > m.spec.life) return this.end(m, "spent");
    m.speed = Math.min(m.spec.speed, m.speed + PUSH * dt);

    if (m.homing && (!prey.alive || prey.safe)) m.blind = true;
    if (m.homing) this.tempt(m);
    if (m.decoy && m.decoy.age >= m.decoy.life) {
      m.decoy = undefined;
      m.blind = true;
    }
    this.dir.copy(m.vel).normalize();
    const goal = m.decoy?.pos ?? (m.blind ? undefined : prey.pos);
    if (goal) {
      // Where the two will meet, if nothing changes.
      this.at.copy(goal).sub(m.pos);
      const far = this.at.length();
      if (this.at.dot(this.dir) < far * MISSED && m.age > 0.8) {
        if (!m.decoy) this.dodged++;
        m.decoy = undefined;
        m.blind = true;
      } else {
        if (!m.decoy) this.at.addScaledVector(prey.vel, Math.min(1.6, far / m.speed) * 0.85);
        this.at.normalize();
        m.look -= dt;
        if (m.look <= 0) {
          m.look = 0.05;
          // It sees rock coming, but not far enough for a sharp corner.
          const air = world.distance(this.axis.copy(m.pos).addScaledVector(m.vel, 0.3), this.n);
          m.away.copy(this.n).multiplyScalar(clamp((9 - air) / 9, 0, 1) * (far > 60 ? 1.1 : 0.2));
        }
        this.at.add(m.away).normalize();
        const angle = this.dir.angleTo(this.at);
        if (angle > 1e-4) {
          this.axis.crossVectors(this.dir, this.at).normalize();
          // Just out of the tube it cannot turn yet.
          const turn = m.spec.turn * clamp(m.age / 0.5, 0.15, 1);
          this.dir.applyQuaternion(this.q.setFromAxisAngle(this.axis, Math.min(angle, turn * dt)));
        }
      }
    } else this.dir.y -= 0.12 * dt;
    m.vel.copy(this.dir.normalize()).multiplyScalar(m.speed);
    m.quat.setFromUnitVectors(NOSE, this.dir);

    // Close enough on the way of this step.
    if (prey.alive && !prey.safe && !m.decoy) {
      this.at.copy(prey.pos).sub(m.pos);
      const by = this.axis.copy(m.vel).sub(prey.vel);
      const t = clamp(this.at.dot(by) / Math.max(1, by.lengthSq()), 0, dt);
      const miss = this.at.addScaledVector(by, -t).length();
      // It waits for the moment it is closest.
      if (miss < FUSE && (t < dt || miss < 2.5)) {
        m.pos.addScaledVector(m.vel, t);
        this.n.copy(prey.pos).sub(m.pos).normalize();
        prey.struck(m.spec.damage * lerp(1, 0.6, miss / FUSE), prey.pos.clone().addScaledVector(this.n, -2), this.n, "bolt");
        return this.end(m, "hit");
      }
    }
    m.pos.addScaledVector(m.vel, dt);
    if (m.decoy && m.decoy.pos.distanceTo(m.pos) < 4) return this.end(m, "flare");
    if (world.distance(m.pos, this.n) < 0.4) this.end(m, "rock");
  }
}

import { Euler, Quaternion, Vector3 } from "three";
import type { Loadout } from "./data";
import { Dispenser } from "./flares";
import { Guns, type Impact, type Target } from "./guns";
import { clamp, ease, lerp, wrap } from "./noise";
import { ARENA_LONG } from "./course";
import type { World } from "./world";

/** What the pilot asks for, whoever the pilot is. */
export interface Controls {
  /** -1 left .. 1 right, and -1 nose down .. 1 nose up. */
  yaw: number;
  pitch: number;
  /** How fast to roll: -1 left .. 1 right. At 0 the ship stays at the angle it has. */
  roll: number;
  throttle: number;
  brake: number;
  /** Throttle and brake are held, not set: let go, and in a canyon the ship keeps the speed it has. Without it, it goes back to cruise. */
  keeps?: boolean;
  /** The brake goes all the way down to a crawl, slow enough to turn round between the walls. Other pilots stop at the slowest speed of their ship. */
  crawls?: boolean;
  boost: boolean;
  fire: boolean;
  /** Throw flares, for as long as this is on. */
  flare: boolean;
  /** Small thrusters: -1 left .. 1 right, and -1 down .. 1 up. */
  side: number;
  lift: number;
}

export const idle = (): Controls => ({ side: 0, lift: 0, yaw: 0, pitch: 0, roll: 0, throttle: 0, brake: 0, boost: false, fire: false, flare: false });

/** What the instruments, the hologram and the sound need to know of a ship, wherever it flies. */
export interface Craft {
  readonly loadout: Loadout;
  readonly pos: Vector3;
  readonly vel: Vector3;
  readonly quat: Quaternion;
  readonly yaw: number;
  readonly roll: number;
  readonly yawSpeed: number;
  readonly pitchSpeed: number;
  readonly rollSpeed: number;
  readonly speed: number;
  /** 0 at rest .. 1 at full boost. */
  readonly rush: number;
  readonly shield: number;
  readonly hull: number;
  readonly boostFuel: number;
  readonly boosting: boolean;
  readonly alive: boolean;
  readonly calm: number;
  readonly clearance: number;
  readonly clearNormal: Vector3;
  readonly altitude: number;
  readonly guns: { readonly heat: number; readonly jammed: boolean; readonly bolts: readonly unknown[] };
  /** 0 .. 1: how hard the small thrusters work. */
  readonly jets?: number;
}

/** What a ship was hurt by. */
export type Cause = "rock" | "bolt" | "ship";

export type FlightEvent =
  | { type: "hit"; by: Cause; on: "shield" | "hull"; damage: number; point: Vector3; normal: Vector3 }
  | { type: "shieldDown" }
  | { type: "shieldFull" }
  | { type: "boost" }
  | { type: "shot"; side: number }
  | ({ type: "impact" } & Impact)
  | { type: "overheat" }
  | { type: "flare"; side: number }
  /** The pilot asked for one, and there are none left. */
  | { type: "noFlares" }
  | { type: "crash" };

/** Radians it leans into a full turn by itself. Small, or it would feel like the ship levelling. */
const AUTO_BANK = 0.3;
/** How fast the small thrusters take it to the sides, up and down: m/s, and more for every m/s that it goes ahead. */
const SLIDE = { least: 22, more: 0.08 };
/** Seconds to start and stop rolling. Short, so that a pilot can stop at the angle they want. */
const ROLL_RESPONSE = 0.07;
/** The part of its slowest speed that a ship can still crawl at. */
export const CRAWL = 0.36;
/** After a blow the nose comes round until it points this much away from the rock, at this many radians a second or more, in this many seconds at most. */
export const AWAY = 0.16;
export const SHOVE = { rate: 1.8, time: 0.45 };
/** What rock costs: a graze this much at least, and flying straight into it at 110 m/s the two together. */
const SCRAPE = 14;
const DAMAGE = 195;
/** The part of a hit that is left over when the shield breaks reaches the hull weakened. */
const LEAK = 0.6;
/** Two scrapes closer than this count as one hit. */
const GRACE = 0.28;
/** The guns sit under the wings. With nothing to aim at, their bolts meet this far ahead, on the nose mark. */
const MEET = 380;
/** Seconds of flying the wrong way before the warning comes: enough for a turn. */
export const ASTRAY = 0.7;
/** Metres before the beginning at which the way back ends, where there are no guns to end it. */
const LEAVE = 500;
/** Radians off the mark at which the guns still help. */
export const ASSIST = 0.045;

/** One ship in the air: how it flies, what hits it, and what its shield takes. No graphics, no input devices. */
export class Flight implements Target {
  readonly pos = new Vector3();
  readonly vel = new Vector3();
  /** How hard the small thrusters work, 0 .. 1. */
  jets = 0;
  private aside = new Vector3();
  readonly quat = new Quaternion();
  readonly half: Vector3;
  yaw = 0;
  pitch = 0;
  /** Roll from the shoulder buttons, -PI .. PI, and from leaning into turns. */
  roll = 0;
  bank = 0;
  rollSpeed = 0;
  yawSpeed = 0;
  pitchSpeed = 0;
  speed: number;
  /** The speed it comes back to after a boost or a blow. */
  private kept: number;
  shield: number;
  hull: number;
  readonly guns: Guns;
  readonly flares: Dispenser;
  /** Seconds until an empty dispenser is mentioned again. */
  private told = 0;
  boostFuel = 1;
  boosting = false;
  alive = true;
  /** It is on its way home: nothing hurts it, and it may leave the course. */
  safe = false;
  /** Seconds since the last hit, and since the last one from the rock. */
  calm = 99;
  private scraped = 99;
  hurtBy: Cause = "rock";
  /** Where the nose is being turned after a blow, how fast, and for how long still. */
  private shove = { to: new Vector3(), yaw: 0, pitch: 0, rate: 0, left: 0 };
  /** A blow turns it softly, so that whoever sits in it knows where they are. Without it, it is thrown round, clear of the rock: so are the enemies. */
  steady = true;
  /** The part of what rock costs that this pilot has to pay. */
  bruise = 1;
  /** The same for bolts, missiles and other ships. */
  sting = 1;
  /** Somebody has hit it with a bolt. */
  shotAt = false;
  /** Where to shoot to hit what is ahead. Bolts fired close to it bend that way. */
  aim?: Vector3;
  /** The same for something that stands still. */
  mark?: Vector3;
  /** Where it was one step ago, to draw it in between. */
  readonly wasPos = new Vector3();
  readonly wasQuat = new Quaternion();
  /** Metres of air between the ship and the nearest rock, and the way out of it. */
  clearance = 99;
  readonly clearNormal = new Vector3(0, 1, 0);
  altitude = 0;
  /** Farthest it has been along the course. */
  distance = 0;
  events: FlightEvent[] = [];

  /** Seconds it has been flying the wrong way. */
  astray = 0;

  private euler = new Euler(0, 0, 0, "YXZ");
  private turned = new Quaternion();
  private forward = new Vector3();
  private p = new Vector3();
  private n = new Vector3();
  private worst = new Vector3();
  private worstPoint = new Vector3();
  private way = new Vector3();
  private agility: number;

  constructor(
    readonly world: World,
    readonly loadout: Loadout,
  ) {
    const { ship, shield } = loadout;
    this.guns = new Guns(loadout.weapon, world);
    this.flares = new Dispenser(loadout.decoy, world);
    this.half = new Vector3(ship.halfSpan, ship.halfHeight, 4);
    this.speed = this.kept = ship.cruise;
    this.shield = shield.capacity;
    this.hull = ship.hull;
    this.agility = loadout.agility;
    const d = 60;
    this.place(new Vector3(world.course.centre(d), world.course.floor(d) + 45, -d), 0, this.speed);
  }

  /** Puts it somewhere, level, already flying. */
  place(at: Vector3, yaw: number, speed: number): void {
    this.pos.copy(at);
    this.yaw = yaw;
    this.speed = this.kept = speed;
    this.quat.setFromEuler(this.euler.set(0, yaw, 0));
    this.vel.set(0, 0, -speed).applyQuaternion(this.quat);
    this.distance = -at.z;
    this.wasPos.copy(this.pos);
    this.wasQuat.copy(this.quat);
  }

  /** 0 at rest .. 1 at full boost. */
  get rush(): number {
    const { slow, boost } = this.loadout.ship;
    return clamp((this.speed - slow) / (boost - slow), 0, 1);
  }

  step(dt: number, c: Controls): void {
    this.wasPos.copy(this.pos);
    this.wasQuat.copy(this.quat);
    // Bolts in the air fly on, also when the ship that fired them is gone.
    for (const hit of this.guns.step(dt)) this.events.push({ type: "impact", ...hit });
    this.flares.step(dt);
    if (!this.alive) return;
    const { ship } = this.loadout;

    this.steer(dt, c);

    // Speed.
    if (c.boost && !this.boosting && this.boostFuel > 0.15) {
      this.boosting = true;
      this.events.push({ type: "boost" });
    }
    if (!c.boost || this.boostFuel <= 0) this.boosting = false;
    this.boostFuel = clamp(this.boostFuel + (this.boosting ? -dt / ship.boostTime : dt / ship.boostRefill), 0, 1);
    const least = c.crawls ? ship.slow * CRAWL : ship.slow;
    let want = ship.cruise + (ship.fast - ship.cruise) * c.throttle - (ship.cruise - least) * c.brake;
    let thrust = ship.thrust * (c.brake > 0.1 ? 1.5 : 1);
    // -1 brake .. 1 throttle, for a pilot who holds them: how hard, and not how fast.
    const push = !c.keeps ? 0 : c.brake > 0.05 ? -c.brake : c.throttle > 0.05 ? c.throttle : 0;
    if (c.keeps) want = push > 0 ? ship.fast : push < 0 ? least : this.kept;
    if (push) thrust = ship.thrust * (push < 0 ? 1.5 : 1) * Math.abs(push);
    if (this.boosting) [want, thrust] = [ship.boost, ship.thrust * 2.4];
    this.speed += clamp(want - this.speed, -thrust * dt, thrust * dt);
    if (!this.boosting && (push || !c.keeps)) this.kept = push ? clamp(this.speed, least, ship.fast) : want;

    // The ship goes where it points, a moment later: that slide is all the weight it has.
    // After a blow it goes along the rock at once, and the nose follows.
    if (this.shove.left > 0) this.forward.copy(this.shove.to);
    else this.forward.set(0, 0, -1).applyQuaternion(this.quat);
    this.p.copy(this.forward).multiplyScalar(this.speed);
    // The small thrusters take it to the side, up and down, wherever the nose points.
    const pushed = Math.hypot(c.side, c.lift);
    if (pushed) this.p.add(this.aside.set(c.side, c.lift, 0).applyQuaternion(this.quat).multiplyScalar((SLIDE.least + this.speed * SLIDE.more) / Math.max(1, pushed)));
    this.jets += (Math.min(1, pushed) * 0.7 - this.jets) * ease(dt, 0.06);
    this.vel.lerp(this.p, ease(dt, ship.drift));

    // Thin air above the rim: the canyon is where the flying is.
    const course = this.world.course;
    const d = -this.pos.z;
    const over = this.pos.y - course.ceiling(d);
    if (over > 0 && !this.safe) {
      this.vel.y -= over * 2.2 * dt * 4;
      if (this.pitch > -0.12) this.pitch -= Math.min(1.6, over * 0.05) * dt;
    }
    const aside = this.pos.x - course.centre(d);
    const far = Math.abs(aside) - course.leash(d);
    if (far > 0 && !this.safe && !this.world.within(this.pos)) this.vel.x -= Math.sign(aside) * far * 1.5 * dt;

    // Where nobody waits for whoever leaves by the way they came, the air holds them back before the ground ends.
    const behind = -LEAVE - d;
    if (behind > 0 && this.world.peace && !this.safe) this.vel.z -= behind * 1.5 * dt;

    this.pos.addScaledVector(this.vel, dt);
    this.distance = Math.min(course.length, Math.max(this.distance, -this.pos.z));
    this.calm += dt;
    this.scraped += dt;
    this.collide();
    this.charge(dt);
    this.shoot(dt, c.fire);
    this.release(dt, c.flare);
    this.altitude = this.world.above(this.pos);
    // Back towards the start, longer than a turn takes. Around the core every way is right.
    const back = this.vel.z - this.vel.x * course.slope(d) > this.speed * 0.25;
    // The upper half of a loop goes backwards too: upside down it takes much longer to count.
    const flipped = this.p.set(0, 1, 0).applyQuaternion(this.quat).y < 0;
    this.astray = back && !this.safe && this.distance < course.length - ARENA_LONG ? this.astray + dt * (flipped ? 0.15 : 1) : 0;
  }

  private steer(dt: number, c: Controls): void {
    const { ship } = this.loadout;
    this.rollSpeed += (c.roll * ship.rollRate * this.agility - this.rollSpeed) * ease(dt, ROLL_RESPONSE / this.agility);
    // Faster is heavier; braking tightens the turn. On its side it still turns as well as it does level.
    let cos = Math.cos(this.roll);
    let sin = Math.sin(this.roll);
    const grip = this.agility * (1.12 - 0.42 * this.rush);
    const answer = ease(dt, ship.response / this.agility);
    const across = lerp(ship.yawRate, ship.pitchRate, sin * sin);
    const along = lerp(ship.pitchRate, ship.yawRate, sin * sin);
    this.pushed(dt);
    // The stick moves the nose where it points on the screen, whatever way up the ship is.
    let turn = this.yawSpeed * cos + this.pitchSpeed * sin;
    let lift = this.pitchSpeed * cos - this.yawSpeed * sin;
    turn += (-c.yaw * across * grip - turn) * answer;
    lift += (c.pitch * along * grip - lift) * answer;

    // A turn with the nose up or down would tilt the horizon little by little. It does not, except where the nose
    // points nearly straight up or down: there is no horizon there, and the ship goes over the top into a loop.
    const tilt = Math.min(1, Math.max(0, (1.25 - Math.abs(this.pitch)) / 0.35));
    const level = (turn * cos - lift * sin) * Math.tan(this.pitch) * tilt;
    this.quat.setFromEuler(this.euler.set(this.pitch, this.yaw, -this.roll));
    const angle = Math.hypot(turn, lift) * dt;
    if (angle > 1e-9) this.quat.multiply(this.turned.setFromAxisAngle(this.p.set(lift, turn, 0).normalize(), angle));
    this.quat.multiply(this.turned.setFromAxisAngle(this.p.set(0, 0, 1), -(this.rollSpeed + level) * dt));
    this.euler.setFromQuaternion(this.quat);
    this.pitch = this.euler.x;
    this.yaw += wrap(this.euler.y - this.yaw);
    this.roll = wrap(-this.euler.z);

    cos = Math.cos(this.roll);
    sin = Math.sin(this.roll);
    this.yawSpeed = turn * cos - lift * sin;
    this.pitchSpeed = turn * sin + lift * cos;
    // The top of the ship leans to the inside of the turn, so upside down it leans the other way.
    this.bank += (-(this.yawSpeed / ship.yawRate) * AUTO_BANK * cos - this.bank) * ease(dt, 0.2);
    this.quat.multiply(this.turned.setFromAxisAngle(this.p.set(0, 0, 1), -this.bank));
  }

  /** The nose comes round after a blow: not at once, or the pilot would no longer know where they are. */
  private pushed(dt: number): void {
    const { shove } = this;
    if (shove.left <= 0) return;
    shove.left -= dt;
    const [y, p] = [wrap(shove.yaw - this.yaw), shove.pitch - this.pitch];
    const far = Math.hypot(y * Math.cos(this.pitch), p);
    const part = far > 1e-4 ? Math.min(1, (shove.rate * dt) / far) : 1;
    this.yaw += y * part;
    this.pitch += p * part;
    if (part === 1) shove.left = 0;
  }

  private collide(): void {
    const { halfSpan, halfHeight } = this.loadout.ship;
    // Body, nose and both wing tips. On its side, the wings stop reaching for the walls.
    const probes = [0, 0, 0, halfHeight + 0.4, 0, 0, -3.5, 0.9, -(halfSpan - 0.7), 0, 0.6, 0.7, halfSpan - 0.7, 0, 0.6, 0.7];
    let deepest = Infinity;
    this.clearance = Infinity;
    for (let i = 0; i < probes.length; i += 4) {
      this.p.set(probes[i]!, probes[i + 1]!, probes[i + 2]!).applyQuaternion(this.quat).add(this.pos);
      const dist = this.world.distance(this.p, this.n) - probes[i + 3]!;
      if (dist < deepest) {
        deepest = dist;
        this.worst.copy(this.n);
        this.worstPoint.copy(this.p).addScaledVector(this.n, -probes[i + 3]!);
      }
    }
    this.clearance = deepest;
    this.clearNormal.copy(this.worst);
    if (deepest >= 0) return;

    const n = this.worst;
    this.pos.addScaledVector(n, -deepest + 0.05);
    const into = -this.vel.dot(n);
    if (into <= 0) return;

    // Thrown back into the canyon.
    this.vel.addScaledVector(n, into * 1.35 + 9);
    const head = Math.min(1, into / Math.max(1, this.speed));
    this.speed = Math.max(Math.min(this.speed, this.loadout.ship.slow * 0.6), this.speed * (1 - 0.65 * head));
    this.yawSpeed *= 0.2;
    this.pitchSpeed *= 0.2;
    // While the nose is still coming round it is the same blow.
    const same = this.shove.left > 0;
    if (this.steady) this.along(n, head);
    else this.thrown(head);

    if (same || this.scraped < GRACE) return;
    this.scraped = 0;
    this.struck((SCRAPE + DAMAGE * (into / 110) ** 1.5) * this.bruise, this.worstPoint, n, "rock");
  }

  /** The nose goes at once most of the way to where the blow sends the ship. */
  private thrown(head: number): void {
    this.p.copy(this.vel).normalize();
    this.forward.set(0, 0, -1).applyQuaternion(this.quat).lerp(this.p, 0.55 + 0.4 * head).normalize();
    this.yaw += wrap(Math.atan2(-this.forward.x, -this.forward.z) - this.yaw);
    this.pitch = Math.asin(clamp(this.forward.y, -0.94, 0.94));
  }

  /** Turns the nose no more than it takes to fly on along the rock, and on the way it was going. */
  private along(n: Vector3, head: number): void {
    const f = this.forward.set(0, 0, -1).applyQuaternion(this.quat);
    const inward = f.dot(n);
    const go = this.p.copy(f);
    if (inward < AWAY) this.past(n, head, go.addScaledVector(n, -inward), f);
    const { shove } = this;
    shove.to.copy(go);
    shove.yaw = Math.atan2(-go.x, -go.z);
    shove.pitch = Math.asin(clamp(go.y, -0.94, 0.94));
    // Once it turns, it keeps to its time.
    if (shove.left > 0) return;
    shove.rate = Math.max(SHOVE.rate, f.angleTo(go) / SHOVE.time);
    shove.left = SHOVE.time * 1.3;
  }

  /** Nearly straight into it there is hardly a way along the rock: then along the course, or past what stands across it, to the middle. */
  private past(n: Vector3, head: number, go: Vector3, f: Vector3): void {
    const course = this.world.course;
    const d = -this.pos.z;
    const way = this.way.set(course.slope(d), 0, -1).normalize();
    if (way.dot(f) < 0) way.negate();
    way.addScaledVector(n, -way.dot(n));
    if (way.length() < 0.3) {
      way.set(course.centre(d) < this.pos.x ? -1 : 1, 0, 0);
      way.addScaledVector(n, -way.dot(n));
    }
    if (head > 0.6) go.addScaledVector(way, (head - 0.6) * 2);
    if (go.lengthSq() < 1e-4) go.copy(way);
    go.normalize().addScaledVector(n, AWAY).normalize();
  }

  /** Takes a hit at `point`. `normal` points from what hit it to the ship. */
  struck(damage: number, point: Vector3, normal: Vector3, by: Cause): void {
    if (!this.alive || this.safe) return;
    this.calm = 0;
    this.hurtBy = by;
    if (by === "bolt") this.shotAt = true;
    if (by !== "rock") damage *= this.sting;
    const on = this.shield > 0 ? "shield" : "hull";
    this.events.push({ type: "hit", by, on, damage, point: point.clone(), normal: normal.clone() });
    const absorbed = Math.min(this.shield, damage);
    this.shield -= absorbed;
    if (absorbed > 0 && this.shield <= 0) this.events.push({ type: "shieldDown" });
    this.hull = Math.max(0, this.hull - (damage - absorbed) * (absorbed > 0 ? LEAK : 1));
    if (this.hull <= 0) {
      this.alive = false;
      this.events.push({ type: "crash" });
    }
  }

  private shoot(dt: number, held: boolean): void {
    if (!this.alive) return;
    const muzzle = this.guns.trigger(dt, held);
    if (!muzzle) return;
    this.events.push({ type: "shot", side: Math.sign(muzzle.x) });
    if (this.guns.jammed) this.events.push({ type: "overheat" });
    this.forward.set(0, 0, -1).applyQuaternion(this.quat);
    muzzle.applyQuaternion(this.quat).add(this.pos);
    this.p.copy(this.pos).addScaledVector(this.forward, MEET);
    // Close to the mark is close enough: the guns turn the last bit themselves.
    for (const at of [this.mark, this.aim]) {
      if (!at) continue;
      const far = this.n.copy(at).sub(this.pos).length();
      if (this.n.angleTo(this.forward) < ASSIST * (this.world.course.easy ? 2 : 1)) this.p.copy(at);
      else if (at === this.aim && !this.mark) this.p.copy(this.pos).addScaledVector(this.forward, far);
    }
    this.guns.launch(muzzle, this.p, this.speed);
  }

  private release(dt: number, held: boolean): void {
    if (!this.alive) return;
    const flare = this.flares.trigger(dt, held, this.pos, this.vel, this.quat);
    if (flare) this.events.push({ type: "flare", side: flare.nth % 2 ? 1 : -1 });
    this.told = held && !this.flares.left ? this.told - dt : 0;
    if (this.told >= 0) return;
    this.told = 1.2;
    this.events.push({ type: "noFlares" });
  }

  private charge(dt: number): void {
    const { capacity, delay, rate } = this.loadout.shield;
    if (this.shield >= capacity || this.calm < delay) return;
    this.shield = Math.min(capacity, this.shield + rate * dt);
    if (this.shield >= capacity) this.events.push({ type: "shieldFull" });
  }
}

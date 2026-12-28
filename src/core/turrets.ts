import { Euler, Quaternion, Vector3 } from "three";
import { SEGMENT } from "./course";
import { FLAK } from "./data";
import { ASSIST, type Flight } from "./flight";
import { Guns, leadPoint, passing, type Impact, type Target } from "./guns";
import { clamp, ease, hash01, lerp, wrap } from "./noise";
import type { Core } from "./reactor";
import type { Mount } from "./structures";

/** They shoot between these distances, and never at somebody who is past them. */
const NEAR = 55;
const FAR = 430;
/** Seconds of glowing before a burst: the warning. */
const CHARGE = 0.7;
const SHOTS = 3;
/** The same for those that fire missiles: from farther away, and with a longer warning. */
const ROCKET_NEAR = 150;
const ROCKET_FAR = 620;
const ROCKET_CHARGE = 1.5;
/** Metres from the middle of the head to the end of the barrels. */
const BARREL = 5.2;
/** Height of the middle of the head above its feet. */
export const HEAD = 3;

const EULER = new Euler(0, 0, 0, "YXZ");

/** One gun on a foot. It turns slowly and its bolts are slow: what beats it is not flying straight. */
export class Turret implements Target {
  readonly pos: Vector3;
  readonly quat = new Quaternion();
  readonly half = new Vector3(2.8, 2.4, 2.8);
  health = 30;
  /** 0 .. 1: how close it is to firing. */
  charge = 0;
  yaw = Math.PI;
  pitch = 0;
  /** Shots left in this burst, and seconds until the next thing it does. */
  shots = 0;
  wait: number;
  sees = false;
  look = 0;

  constructor(
    readonly mount: Mount,
    /** 0 .. 1, its own number: they do not all act at once. */
    readonly salt: number,
    readonly size = 1,
  ) {
    this.pos = new Vector3(mount.x, mount.y + HEAD * size, mount.z);
    this.half.multiplyScalar(size);
    this.wait = salt * 0.8;
  }

  get alive(): boolean {
    return this.health > 0;
  }

  /** Turns towards `dir`, by `most` radians at most. */
  face(dir: Vector3, most = Math.PI): void {
    this.yaw = wrap(this.yaw + clamp(wrap(Math.atan2(-dir.x, -dir.z) - this.yaw), -most, most));
    const up = clamp(Math.atan2(dir.y, Math.hypot(dir.x, dir.z)), -0.55, 1.2);
    this.pitch += clamp(up - this.pitch, -most, most);
    this.quat.setFromEuler(EULER.set(this.pitch, this.yaw, 0));
  }

  struck(damage: number): void {
    this.health = Math.max(0, this.health - damage);
  }
}

export type BatteryEvent =
  | { type: "shot"; from: Vector3 }
  | { type: "down"; turret: Turret }
  | { type: "near"; side: number }
  /** The player has left the course: the guns outside are about to fire. */
  | { type: "outside" }
  /** Something far away has fired at whoever got past all the guns, and has hit. */
  | { type: "doom"; from: Vector3 }
  | { type: "doomed"; at: Vector3 }
  | { type: "coreHit" | "coreDown"; core: Core }
  | ({ type: "impact" } & Impact);

/** The turrets around the player, and the core they guard: who is awake, who shoots, and what became of them. */
export class Battery {
  readonly guns: Guns;
  turrets: Turret[] = [];
  downs = 0;
  events: BatteryEvent[] = [];
  /** Missiles that have just left a launcher, for `Missiles` to take over. While `hold` is on, none are fired. */
  launches: { from: Vector3; dir: Vector3 }[] = [];
  hold = false;
  private fired = 0;
  /** Kept to the end of the flight: who is shot down stays down, also for somebody who flies back. */
  private known = new Map<number, Turret[]>();
  private at = new Vector3();
  private seen = new Vector3();
  private dir = new Vector3();
  private muzzle = new Vector3();
  private n = new Vector3();
  private coreHealth: number;

  constructor(private prey: Flight) {
    this.guns = new Guns(FLAK, prey.world);
    this.guns.targets = [prey];
    this.seen.copy(prey.vel);
    this.coreHealth = this.core.health;
  }

  get core(): Core {
    return this.prey.world.core;
  }

  /** `most` is how many may shoot at the same time. Around the core more of them do, the farther from home. */
  step(dt: number, most = 2): void {
    const { prey } = this;
    if (this.prey.world.course.easy) most = 1;
    if (this.atCore) most += Math.round(prey.world.course.danger * 2);
    this.gather();
    this.watch();
    for (const hit of this.guns.step(dt)) this.events.push({ type: "impact", ...hit });
    for (const side of passing(this.guns.bolts, prey)) this.events.push({ type: "near", side });

    // They see where the player is, but only after a moment where that is going.
    this.seen.lerp(prey.vel, ease(dt, 0.28));
    let busy = this.turrets.filter((t) => t.alive && !t.mount.rocket && (t.charge > 0 || t.shots > 0)).length;
    for (const t of this.turrets) {
      if (!t.alive) continue;
      const gap = prey.pos.z - t.pos.z;
      const far = t.pos.distanceTo(prey.pos);
      t.wait -= dt;
      const { rocket } = t.mount;
      const near = rocket ? ROCKET_NEAR : NEAR;
      const round = t.mount.round && this.core.alive;
      const reach = prey.alive && !prey.safe && (round ? far > near : gap > near) && far < (rocket ? ROCKET_FAR : FAR);
      if ((gap > 0 || round) && far < FAR * 1.5) this.turn(t, dt);
      t.look -= dt;
      if (t.look <= 0) {
        t.look = 0.12;
        t.sees = reach && this.clear(t);
      }
      if (rocket) {
        t.charge = t.sees && t.wait <= 0 && !this.hold ? t.charge + dt / ROCKET_CHARGE : 0;
        if (t.charge >= 1) this.rocket(t);
      } else if (t.shots > 0) {
        if (t.wait <= 0) this.fire(t);
      } else if (t.charge > 0) {
        t.charge = t.sees ? t.charge + dt / CHARGE : 0;
        if (t.charge >= 1) t.shots = SHOTS;
      } else if (t.sees && t.wait <= 0 && busy < most) {
        t.charge = 0.01;
        busy++;
      }
    }
    this.help();
  }

  /** The player is close enough to fight for the core. */
  get atCore(): boolean {
    return this.core.alive && -this.prey.pos.z > this.prey.world.course.length - 700;
  }

  private watch(): void {
    const { core, prey } = this;
    if (this.atCore && !prey.guns.targets.includes(core)) prey.guns.targets.push(core);
    if (core.health === this.coreHealth) return;
    this.coreHealth = core.health;
    this.events.push({ type: core.alive ? "coreHit" : "coreDown", core });
  }

  /** Wakes the turrets that come into reach and forgets those that are past. */
  private gather(): void {
    const { prey } = this;
    const { world } = prey;
    const d = -prey.pos.z;
    const awake: Turret[] = [];
    for (let k = Math.max(0, Math.floor((d - (this.atCore ? 500 : 120)) / SEGMENT)); k <= (d + 900) / SEGMENT; k++) {
      let list = this.known.get(k);
      if (!list) this.known.set(k, (list = world.partsIn(k).mounts.map((m, i) => new Turret(m, hash01(world.seed + 80, k, i)))));
      awake.push(...list);
    }

    for (const t of this.turrets) {
      if (t.alive || t.health < 0) continue;
      // Counted once: below 0 it has been.
      t.health = -1;
      t.charge = t.shots = 0;
      this.downs++;
      this.events.push({ type: "down", turret: t });
    }
    if (awake.length === this.turrets.length && awake.every((t, i) => t === this.turrets[i])) return;
    const { guns } = prey;
    guns.targets = [...guns.targets.filter((t) => !this.turrets.includes(t as Turret)), ...awake];
    this.turrets = awake;
  }

  private turn(t: Turret, dt: number): void {
    const { speed } = this.guns.spec;
    this.dir.copy(leadPoint(t.pos, speed, this.prey.pos, this.seen, this.at)).sub(t.pos);
    // A missile starts upwards, away from the rock around.
    if (t.mount.rocket) this.dir.normalize().y += 0.18;
    t.face(this.dir, 1.5 * dt);
  }

  private barrel(t: Turret): Vector3 {
    return this.muzzle.set(0, 0, -BARREL).applyQuaternion(t.quat).add(t.pos);
  }

  private clear(t: Turret): boolean {
    this.barrel(t);
    // As far as there is air around it, and then on from there.
    const far = this.muzzle.distanceTo(this.prey.pos);
    for (let s = 0; s < far - 3; ) {
      const air = this.prey.world.distance(this.at.lerpVectors(this.muzzle, this.prey.pos, s / far), this.n);
      if (air < 0.5) return false;
      s += clamp(air, 3, 40);
    }
    return true;
  }

  private rocket(t: Turret): void {
    this.barrel(t);
    this.launches.push({ from: this.muzzle.clone(), dir: this.dir.set(0, 0, -1).applyQuaternion(t.quat).clone() });
    t.charge = 0;
    t.wait = lerp(9, 6, this.prey.world.course.difficulty(-this.prey.pos.z)) + t.salt * 2;
    this.hold = true;
  }

  private fire(t: Turret): void {
    const hard = this.prey.world.course.difficulty(-this.prey.pos.z);
    this.barrel(t);
    // Along the barrel, and a little off: worse at the start of the way.
    const miss = lerp(0.017, 0.009, hard);
    this.fired++;
    const off = (n: number): number => (hash01(this.prey.world.seed + 81, this.fired, n) - 0.5) * 2 * miss;
    this.dir.set(off(1), off(2), -1).applyQuaternion(t.quat);
    this.guns.launch(this.muzzle, this.at.copy(this.muzzle).add(this.dir), 0);
    this.events.push({ type: "shot", from: t.pos });
    t.shots--;
    t.wait = 1 / this.guns.spec.rate;
    if (t.shots > 0) return;
    t.charge = 0;
    t.wait = lerp(1.9, 1, hard) + t.salt * 0.6;
  }

  /** Marks the turret nearest to the player's nose, if it is close enough for the guns to help. */
  private help(): void {
    const { prey } = this;
    this.dir.set(0, 0, -1).applyQuaternion(prey.quat);
    prey.mark = undefined;
    let best = ASSIST * 1.6;
    for (const t of [...this.turrets, this.core]) {
      if (!t.alive || !prey.alive || t.pos.distanceTo(prey.pos) > prey.guns.spec.range * 0.7) continue;
      const off = this.at.copy(t.pos).sub(prey.pos).angleTo(this.dir);
      if (off < best) {
        best = off;
        prey.mark = t.pos;
      }
    }
  }
}

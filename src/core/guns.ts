import { Quaternion, Vector3 } from "three";
import type { WeaponSpec } from "./data";
import { clamp } from "./noise";
import type { World } from "./world";

export interface Bolt {
  pos: Vector3;
  vel: Vector3;
  /** Seconds left before it burns out. */
  life: number;
  /** Metres it can still go before the rock has to be measured again. */
  free: number;
  /** Its way past the player has been heard. */
  heard?: boolean;
}

export interface Impact {
  point: Vector3;
  normal: Vector3;
  /** It landed on a ship or a turret, not on what stands still. */
  ship: boolean;
}

/** Something bolts can hit. `half` is half the box around it, turned as it is. */
export interface Target {
  readonly alive: boolean;
  readonly pos: Vector3;
  readonly quat: Quaternion;
  readonly half: Vector3;
  struck(damage: number, point: Vector3, normal: Vector3, by: "bolt"): void;
}

/** Below this heat, guns that overheated fire again. */
const COOLED = 0.35;

/** Where to aim a bolt from `from` to meet something that keeps flying as it does now. */
export const leadPoint = (from: Vector3, speed: number, at: Vector3, vel: Vector3, out: Vector3): Vector3 => {
  out.copy(at);
  for (let i = 0; i < 4; i++) out.copy(at).addScaledVector(vel, out.distanceTo(from) / speed);
  return out;
};

/** The bolts that have just gone past somebody, once each: on which side, -1 left .. 1 right. */
export const passing = (bolts: Bolt[], who: Target): number[] => {
  const sides: number[] = [];
  for (const b of bolts) {
    if (b.heard || b.pos.distanceToSquared(who.pos) > 14 * 14) continue;
    b.heard = true;
    sides.push(clamp(b.pos.clone().sub(who.pos).applyQuaternion(who.quat.clone().invert()).x / 8, -1, 1));
  }
  return sides;
};

/** The guns of one ship and the bolts they have in the air. */
export class Guns {
  readonly bolts: Bolt[] = [];
  /** 0 cold .. 1 overheated. */
  heat = 0;
  jammed = false;
  /** Seconds since the last bolt left. */
  since = 99;
  /** What its bolts can hit, and by how many metres they may miss and still count. */
  targets: Target[] = [];
  help = 0;
  private wait = 0;
  private side = 1;
  private n = new Vector3();
  private a = new Vector3();
  private b = new Vector3();
  private q = new Quaternion();
  /** How far along its step the bolt met the ship, 0 .. 1. */
  private entry = 0;

  constructor(
    readonly spec: WeaponSpec,
    private world: World,
  ) {}

  /** Fires if it can. Returns where the bolt left the ship, in the ship's own directions, or nothing. */
  trigger(dt: number, held: boolean): Vector3 | undefined {
    this.wait -= dt;
    this.heat = Math.max(0, this.heat - this.spec.cooling * dt);
    if (this.jammed && this.heat < COOLED) this.jammed = false;
    if (!held || this.jammed || this.wait > 0) return undefined;
    this.wait = 1 / this.spec.rate;
    this.heat = Math.min(1, this.heat + this.spec.heat);
    if (this.heat >= 1) this.jammed = true;
    this.side = -this.side;
    return new Vector3(this.side * 2.9, -1.15, -2.5);
  }

  /** From `muzzle` towards `at`, both in the world. */
  launch(muzzle: Vector3, at: Vector3, shipSpeed: number): void {
    const vel = at.clone().sub(muzzle).normalize();
    vel.multiplyScalar(this.spec.speed + shipSpeed);
    this.since = 0;
    this.bolts.push({ pos: muzzle.clone(), vel, life: this.spec.range / this.spec.speed, free: 0 });
  }

  /** Moves the bolts and returns what they hit. */
  step(dt: number): Impact[] {
    this.since += dt;
    const hits: Impact[] = [];
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i]!;
      const speed = b.vel.length();
      let left = speed * dt;
      let hit = false;
      let onShip = false;
      while (left > 0 && !hit) {
        if (b.free <= 0) {
          const air = this.world.distance(b.pos, this.n);
          hit = air < 0.4;
          b.free = Math.max(0.5, air * 0.8);
        }
        if (hit) break;
        const go = Math.min(left, b.free);
        const ship = this.targets.find((t) => t.alive && this.meets(b, go / speed, t));
        if (ship) {
          b.pos.addScaledVector(b.vel, (this.entry * go) / speed);
          this.n.copy(b.vel).negate().normalize();
          ship.struck(this.spec.damage, b.pos, this.b.copy(b.vel).normalize(), "bolt");
          onShip = hit = true;
          break;
        }
        b.pos.addScaledVector(b.vel, go / speed);
        b.free -= go;
        left -= go;
      }
      b.life -= dt;
      if (hit) hits.push({ point: b.pos.clone(), normal: this.n.clone(), ship: onShip });
      if (hit || b.life <= 0) this.bolts.splice(i, 1);
    }
    return hits;
  }

  /** Whether a bolt meets the box around a ship within the next `t` seconds. */
  private meets(b: Bolt, t: number, ship: Target): boolean {
    if (b.pos.distanceToSquared(ship.pos) > 1600) return false;
    this.q.copy(ship.quat).invert();
    this.a.copy(b.pos).sub(ship.pos).applyQuaternion(this.q);
    this.b.copy(b.vel).multiplyScalar(t).applyQuaternion(this.q);
    let from = 0;
    let to = 1;
    for (let i = 0; i < 3; i++) {
      const p = this.a.getComponent(i);
      const v = this.b.getComponent(i);
      const half = ship.half.getComponent(i) + this.help;
      if (Math.abs(v) < 1e-9) {
        if (Math.abs(p) > half) return false;
        continue;
      }
      const t0 = (-half - p) / v;
      const t1 = (half - p) / v;
      from = Math.max(from, Math.min(t0, t1));
      to = Math.min(to, Math.max(t0, t1));
    }
    this.entry = from;
    return from <= to;
  }
}

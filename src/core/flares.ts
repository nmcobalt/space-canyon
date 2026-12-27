import { Quaternion, Vector3 } from "three";
import type { DecoySpec } from "./data";
import { hash01 } from "./noise";
import type { World } from "./world";

/** One burning flare. A missile that looks at it may take it for the ship. */
export interface Flare {
  readonly pos: Vector3;
  readonly vel: Vector3;
  /** Seconds it has burned, and how many it can. */
  age: number;
  readonly life: number;
  /** Its number in this flight. */
  readonly nth: number;
}

/** How fast the air stops one, and how fast it falls. */
const DRAG = 1.15;
const FALL = 13;

/** The flares of one ship: how many are left, and those that burn behind it. */
export class Dispenser {
  readonly burning: Flare[] = [];
  left: number;
  private wait = 0;
  private count = 0;
  private n = new Vector3();

  constructor(
    readonly spec: DecoySpec,
    private world: World,
  ) {
    this.left = spec.count;
  }

  /** Throws one out if it is time: to the left and to the right in turn, for as long as the button is held. */
  trigger(dt: number, held: boolean, pos: Vector3, vel: Vector3, quat: Quaternion): Flare | undefined {
    this.wait = Math.max(0, this.wait - dt);
    if (!held || this.wait > 0 || this.left <= 0) return undefined;
    this.wait = 1 / this.spec.rate;
    this.left--;
    const nth = this.count++;
    const side = nth % 2 ? 1 : -1;
    const off = (k: number): number => hash01(41, nth, k) - 0.5;
    // From under the nose, so that the pilot sees them go.
    const flare: Flare = {
      pos: new Vector3(side * 1.6, -1, -5).applyQuaternion(quat).add(pos),
      vel: new Vector3(side * (30 + off(1) * 12), -5 + off(2) * 16, off(3) * 14).applyQuaternion(quat).add(vel),
      age: 0,
      life: this.spec.burn * (0.9 + 0.3 * hash01(42, nth)),
      nth,
    };
    this.burning.push(flare);
    return flare;
  }

  step(dt: number): void {
    const slow = Math.exp(-DRAG * dt);
    for (let i = this.burning.length - 1; i >= 0; i--) {
      const f = this.burning[i]!;
      f.age += dt;
      if (f.age > f.life) {
        this.burning.splice(i, 1);
        continue;
      }
      f.vel.multiplyScalar(slow);
      f.vel.y -= FALL * dt;
      f.pos.addScaledVector(f.vel, dt);
      // On the ground it lies and burns on. Looked at now and then: nobody flies into one.
      if ((i + Math.floor(f.age / dt)) % 6 === 0 && this.world.distance(f.pos, this.n) < 0.4) f.vel.set(0, 0, 0);
    }
  }
}

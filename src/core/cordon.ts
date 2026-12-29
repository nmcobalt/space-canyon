import { Vector3 } from "three";
import type { WeaponSpec } from "./data";
import { PATROL } from "./data";
import { GATE } from "./course";
import type { Flight } from "./flight";
import { Guns, leadPoint, passing } from "./guns";
import { EVERY } from "./course";
import { hash01 } from "./noise";
import { Turret, type BatteryEvent } from "./turrets";

/** How far they shoot. */
const REACH = 640;
/** Seconds above the edge before they all open fire: enough for a hop over a rock. */
export const PATIENCE = 0.7;
/** Metres from the beginning of the way at which something far away hits whoever has got past the guns there. */
export const LIMIT = 640;
/** Seconds that its shot is in the air, and how far off it comes from. */
export const DOOM = 0.45;
const DEEP = 1500;

/**
 * The guns outside: they stand along both edges and do not care about who flies between the walls. Whoever comes out
 * is shot at by all of them at once. More of them wait where the way begins, for whoever turns back and leaves. And who
 * gets past those as well is hit by something that nobody has ever seen.
 */
export class Cordon {
  readonly guns: Guns;
  turrets: Turret[] = [];
  events: BatteryEvent[] = [];
  /** Seconds the player has been outside. */
  out = 0;
  /** The one big shot, while it is in the air: where it comes from, and the seconds that are left. */
  doom?: { from: Vector3; left: number };
  private gate: Turret[];
  private known = new Map<number, Turret>();
  private fired = 0;
  private dir = new Vector3();
  private at = new Vector3();

  constructor(
    private prey: Flight,
    spec: WeaponSpec = PATROL,
  ) {
    this.guns = new Guns(spec, prey.world);
    this.guns.targets = [prey];
    this.gate = prey.world.gate.map((g, i) => new Turret(g.mount, hash01(prey.world.seed + 85, i), 1.9));
  }

  /** 0 inside .. 1 when they start to shoot. */
  get alarm(): number {
    return Math.min(1, this.out / PATIENCE);
  }

  private far(dt: number): void {
    const { prey } = this;
    const { course } = prey.world;
    const d = -prey.pos.z;
    if (this.doom) {
      this.doom.left -= dt;
      if (this.doom.left > 0) return;
      const from = this.dir.copy(this.doom.from).sub(prey.pos).normalize();
      this.doom = undefined;
      this.events.push({ type: "doomed", at: prey.pos.clone() });
      prey.struck(1e6, prey.pos, from, "bolt");
    } else if (d < GATE && prey.alive && !prey.safe && Math.hypot(prey.pos.x - course.centre(0), prey.pos.y - course.floor(0) - 40, d) > LIMIT) {
      // From ahead and above, so that it is seen, if only for a moment.
      this.dir.set(hash01(this.fired, 1) - 0.5, 0.35, 0).addScaledVector(this.at.copy(prey.vel).normalize(), 1).normalize();
      const from = this.dir.clone().multiplyScalar(DEEP).add(prey.pos);
      this.doom = { from, left: DOOM };
      this.events.push({ type: "doom", from });
    }
  }

  step(dt: number): void {
    if (this.prey.world.peace) return;
    this.far(dt);
    const { prey } = this;
    const { course, seed } = prey.world;
    for (const hit of this.guns.step(dt)) this.events.push({ type: "impact", ...hit });
    for (const side of passing(this.guns.bolts, prey)) this.events.push({ type: "near", side });

    const d = -prey.pos.z;
    const outside = prey.alive && !prey.safe && course.outside(prey.pos.x, prey.pos.y, d);
    if (outside && this.out === 0) this.events.push({ type: "outside" });
    this.out = outside ? this.out + dt : Math.max(0, this.out - dt * 2);

    const awake: Turret[] = [];
    if (d < REACH + 700) awake.push(...this.gate);
    // Out of a closed course there is no other way.
    const last = course.sealed ? -1 : (d + REACH + 500) / EVERY;
    for (let i = Math.max(0, Math.floor((d - REACH) / EVERY)); i <= last; i++)
      for (const s of [0, 1]) {
        const key = i * 2 + s;
        let t = this.known.get(key);
        if (!t) {
          const p = course.post(key);
          t = new Turret({ x: p.x, y: p.y, z: -p.d }, hash01(seed + 82, key), 1.7);
          this.known.set(key, t);
        }
        awake.push(t);
      }
    for (const [key, t] of this.known) if (-t.pos.z < d - 2 * REACH) this.known.delete(key);
    this.turrets = awake;

    for (const t of awake) {
      t.wait -= dt;
      const near = t.pos.distanceTo(prey.pos) < REACH && (d < GATE || !this.gate.includes(t));
      t.charge = near && prey.alive ? this.alarm : 0;
      if (!outside || !near) continue;
      this.dir.copy(leadPoint(t.pos, this.guns.spec.speed, prey.pos, prey.vel, this.at)).sub(t.pos);
      t.face(this.dir);
      if (this.out < PATIENCE || t.wait > 0) continue;
      // Whoever is still there after two seconds has a lot of shield: then they fire faster and faster.
      const haste = 1 + Math.max(0, this.out - 2) * 0.6;
      t.wait = (0.8 + 0.4 * hash01(seed + 83, this.fired)) / this.guns.spec.rate / haste;
      const miss = 0.02 * this.dir.length();
      const off = (n: number): number => (hash01(seed + 84, this.fired, n) - 0.5) * miss;
      this.at.x += off(1);
      this.at.y += off(2);
      this.at.z += off(3);
      this.guns.launch(this.dir.normalize().multiplyScalar(9).add(t.pos), this.at, 0);
      // Ten guns at once: every third one is enough to hear.
      if (this.fired++ % 3 === 0) this.events.push({ type: "shot", from: t.pos });
    }
  }
}

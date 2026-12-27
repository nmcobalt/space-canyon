import { Quaternion, Vector3 } from "three";
import { PATIENCE, type Cordon } from "./cordon";
import type { Flight } from "./flight";
import { clamp } from "./noise";
import type { Hunt } from "./hunt";
import type { Missile, Missiles } from "./missiles";
import type { Battery } from "./turrets";
import type { World } from "./world";

/** From how far away the warning receiver hears somebody. */
export const HEARS = 900;
/** Seconds a contact stays on the scope after it was last heard, and seconds after its last shot that it counts as firing. */
const STAYS = 1.4;
const ECHO = 0.6;
/** After this long without a shot, the next one is news again. */
const QUIET = 2.5;
/** Seconds between two looks, and how many it can keep apart. */
const LOOK = 0.1;
const MOST = 12;

/** 0 lost, 1 it sees you, 2 it takes aim, 3 it shoots. */
export type Threat = 0 | 1 | 2 | 3;

export interface Contact {
  readonly kind: "ship" | "gun" | "missile";
  readonly pos: Vector3;
  threat: Threat;
  /** Seconds since it was last heard, and since it last shot. */
  age: number;
  shot: number;
}

export type RwrEvent = { type: "new" | "aims" | "fires"; kind: Contact["kind"]; side: number };

interface Source {
  key: object;
  kind: Contact["kind"];
  pos: Vector3;
  threat: Threat;
}

/** Where a point lies as the pilot sits: round from the nose, right is positive, and up from the wings, in radians. */
export const bearing = (pos: Vector3, me: Vector3, quat: Quaternion, v = new Vector3()): { round: number; up: number; far: number } => {
  v.copy(pos).sub(me).applyQuaternion(new Quaternion().copy(quat).invert());
  const far = v.length();
  return { round: Math.atan2(v.x, -v.z), up: Math.asin(clamp(v.y / (far || 1), -1, 1)), far };
};

/**
 * The radar warning receiver: it only listens. Whoever has a free line to the ship is on it, from every side, with what
 * they are about to do. What hides behind rock it does not know, and in a tunnel it is silent, but for missiles: their
 * engines it hears everywhere.
 */
export class Rwr {
  readonly contacts = new Map<object, Contact>();
  events: RwrEvent[] = [];
  private wait = 0;
  private at = new Vector3();
  private n = new Vector3();

  constructor(private me: Flight) {}

  /** The worst of what is going on. */
  get threat(): Threat {
    let worst: Threat = 0;
    for (const c of this.contacts.values()) if (c.threat > worst) worst = c.threat;
    return worst;
  }

  step(dt: number, hunt: Hunt, battery: Battery, cordon: Cordon, missiles?: Missiles): void {
    // They are fast: where they are is always fresh.
    for (const [key, c] of this.contacts) {
      if (c.kind !== "missile") continue;
      if ((key as Missile).homing) c.pos.copy((key as Missile).pos);
      else this.contacts.delete(key);
    }
    for (const [key, c] of this.contacts) {
      c.age += dt;
      c.shot += dt;
      if (c.age > STAYS) this.contacts.delete(key);
    }
    this.wait -= dt;
    if (this.wait > 0) return;
    this.wait = LOOK;
    const { me } = this;
    if (!me.alive || me.safe) return this.contacts.clear();
    const heard = this.listen(hunt, battery, cordon, missiles).sort((a, b) => Number(b.kind === "missile") - Number(a.kind === "missile") || b.threat - a.threat || a.pos.distanceToSquared(me.pos) - b.pos.distanceToSquared(me.pos));
    const now = new Set<object>();
    for (const s of heard.slice(0, MOST)) {
      now.add(s.key);
      let c = this.contacts.get(s.key);
      if (!c) {
        this.contacts.set(s.key, (c = { kind: s.kind, pos: new Vector3(), threat: 0, age: 0, shot: 99 }));
        if (s.kind !== "missile") this.tell("new", s);
      }
      if (s.threat === 3) {
        if (c.shot > QUIET) this.tell("fires", s);
        c.shot = 0;
      } else if (s.threat === 2 && c.threat < 2 && c.shot > QUIET) this.tell("aims", s);
      c.pos.copy(s.pos);
      c.age = 0;
      // Between two bolts it has not stopped.
      c.threat = c.shot < ECHO ? 3 : s.threat;
    }
    for (const [key, c] of this.contacts) if (!now.has(key)) c.threat = 0;
  }

  private tell(type: RwrEvent["type"], s: Source): void {
    this.events.push({ type, kind: s.kind, side: Math.sin(bearing(s.pos, this.me.pos, this.me.quat, this.at).round) });
  }

  private listen(hunt: Hunt, battery: Battery, cordon: Cordon, missiles?: Missiles): Source[] {
    const { me } = this;
    const out: Source[] = [];
    for (const m of missiles?.list ?? []) if (m.homing) out.push({ key: m, kind: "missile", pos: m.pos, threat: 3 });
    // The guns outside hear nothing of who flies below the edge, and see everybody above it.
    if (cordon.out > 0)
      for (const t of cordon.turrets) if (t.charge > 0) out.push({ key: t, kind: "gun", pos: t.pos, threat: cordon.out >= PATIENCE ? 3 : 2 });
    if (me.world.within(me.pos)) return out;
    for (const { flight, pilot } of hunt.foes) {
      if (!flight.alive || flight.safe || flight.pos.distanceTo(me.pos) > HEARS || !this.free(flight.pos, me.world)) continue;
      out.push({ key: flight, kind: "ship", pos: flight.pos, threat: flight.guns.since < LOOK * 1.5 ? 3 : pilot.threat > 0.35 ? 2 : 1 });
    }
    // A turret that has not turned its eye on the ship yet is not heard.
    for (const t of battery.turrets) if (t.alive && (t.sees || t.shots > 0)) out.push({ key: t, kind: "gun", pos: t.pos, threat: t.shots > 0 ? 3 : t.charge > 0 ? 2 : 1 });
    return out;
  }

  /** Whether nothing solid stands between the ship and a point. */
  private free(to: Vector3, world: World): boolean {
    const far = to.distanceTo(this.me.pos);
    for (let s = 3; s < far - 3; ) {
      const air = world.distance(this.at.lerpVectors(this.me.pos, to, s / far), this.n);
      if (air < 0.3) return false;
      s += clamp(air, 3, 40);
    }
    return true;
  }
}

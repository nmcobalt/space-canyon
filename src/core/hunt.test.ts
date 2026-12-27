import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { Autopilot } from "./autopilot";
import { RAIDER, STARTER } from "./data";
import { Flight, idle } from "./flight";
import { Hunt } from "./hunt";
import type { CourseKind } from "./course";
import type { Fighter, Trick } from "./fighter";
import { World } from "./world";

const DT = 1 / 120;

/** The player on autopilot with an enemy about; stops when `until` says so. */
const duel = (seed: number, seconds: number, until: (h: Hunt, f: Flight) => boolean): { f: Flight; h: Hunt } => {
  const f = new Flight(new World(seed), STARTER);
  const h = new Hunt(f);
  const pilot = new Autopilot();
  for (let t = 0; t < seconds && !until(h, f); t += DT) {
    f.step(DT, pilot.step(DT, f));
    h.step(DT);
  }
  return { f, h };
};

describe("enemy", () => {
  it("comes after a while, goes past, then gets behind again and hits a pilot who does nothing about it", () => {
    const { h } = duel(42, 60, (h) => !!h.foe);
    expect(h.foe).toBeDefined();
    let wasAhead = false;
    let shot = false;
    const { f } = duel(42, 60, (h, f) => {
      f.shield = 100;
      if (h.foe && h.foe.pos.z < f.pos.z - 60) wasAhead = true;
      // It shoots on the way in too: what counts here is what comes after it has been in front.
      shot ||= wasAhead && f.events.some((e) => e.type === "hit" && e.by === "bolt");
      f.events.length = 0;
      return shot;
    });
    expect(wasAhead).toBe(true);
    expect(shot).toBe(true);
    expect(f.alive).toBe(true);
  });

  const face = (gap: number): { f: Flight; foe: Flight; h: Hunt } => {
    const f = new Flight(new World(1), STARTER);
    const h = new Hunt(f);
    const foe = h.arrive();
    foe.place(f.pos.clone().add(new Vector3(0, 0, -gap)), 0, f.speed);
    return { f, foe, h };
  };

  it("bolts take its shield, then its hull, and it counts once", () => {
    const { f, foe, h } = face(120);
    for (let i = 0; i < 360 && foe.alive; i++) {
      f.step(DT, { ...idle(), fire: true });
      foe.vel.copy(f.vel);
      foe.pos.addScaledVector(foe.vel, DT);
    }
    expect(foe.alive).toBe(false);
    expect(foe.hurtBy).toBe("bolt");
    for (let i = 0; i < 10; i++) h.step(DT);
    expect(h.downs).toBe(1);
    expect(h.events.filter((e) => e.type === "down")).toEqual([{ type: "down", by: "bolt", led: false, nth: 0 }]);
  });

  it("the guns help only close to the mark", () => {
    const shoot = (off: number): boolean => {
      const { f, foe } = face(150);
      foe.pos.x += Math.tan(off) * 150;
      foe.vel.set(0, 0, 0);
      f.aim = foe.pos.clone();
      f.step(DT, { ...idle(), fire: true });
      for (let i = 0; i < 60; i++) f.guns.step(DT);
      return foe.shield < RAIDER.shield.capacity;
    };
    expect(shoot(0.035)).toBe(true);
    expect(shoot(0.12)).toBe(false);
  });

  it("two ships that touch both pay for it", () => {
    const { f, foe, h } = face(3);
    h.step(DT);
    expect(f.shield).toBeLessThan(STARTER.shield.capacity);
    expect(foe.shield).toBeLessThan(RAIDER.shield.capacity);
  });

  it("gives up when it is left behind, and another one comes later", () => {
    const { f, h } = face(-700);
    h.step(DT);
    expect(h.foe).toBeUndefined();
    expect(h.events.at(-1)).toEqual({ type: "lost" });
    f.distance += 2000;
    h.step(DT);
    expect(h.foe).toBeDefined();
  });

  it("shoots past a pilot who brakes when it attacks", () => {
    let passed = 0;
    for (const seed of [1, 42, 90210]) {
      const f = new Flight(new World(seed), STARTER);
      const h = new Hunt(f);
      const pilot = new Autopilot();
      let braked = 0;
      for (let t = 0; t < 60; t += DT) {
        const c = pilot.step(DT, f);
        if (h.lock > 0.5 || (braked > 0 && braked < 5)) {
          c.brake = 1;
          braked += DT;
        }
        f.step(DT, c);
        h.step(DT);
        if (braked > 0 && h.foe && h.foe.pos.z < f.pos.z - 10) {
          passed++;
          break;
        }
      }
    }
    expect(passed).toBe(3);
  });

  it("shoots as soon as it is there, without waiting for a lock, and hits often", () => {
    let hits = 0;
    let shots = 0;
    for (const seed of [1, 5, 42]) {
      let since = 0;
      let first = Infinity;
      let before = 0;
      duel(seed, 60, (h, f) => {
        f.shield = 1e4;
        if (!h.foe) return since > 0;
        since += DT;
        const n = h.foe.guns.bolts.length;
        if (n > before) {
          shots++;
          first = Math.min(first, since);
        }
        before = n;
        hits += f.events.filter((e) => e.type === "hit" && e.by === "bolt").length;
        f.events.length = 0;
        return since > 25;
      });
      expect(first, `seed ${seed}`).toBeLessThan(3);
    }
    expect(shots).toBeGreaterThan(60);
    expect(hits / shots).toBeGreaterThan(0.25);
  });

  it("takes a good many hits, and each one more than the last", () => {
    const strength = (danger: number, nth: number): number => {
      const h = new Hunt(new Flight(new World(1, "canyon", danger), STARTER));
      let foe = h.arrive();
      for (let i = 0; i < nth; i++) foe = h.arrive();
      return foe.shield + foe.hull;
    };
    expect(strength(0, 0) / STARTER.weapon.damage).toBeGreaterThan(15);
    expect(strength(0, 3)).toBeGreaterThan(strength(0, 0) * 1.2);
    expect(strength(1, 0)).toBeGreaterThan(strength(0, 0) * 1.2);
  });

  /** An enemy with the player held 130 m from it, behind it or ahead, for so many seconds. */
  const follow = (kind: CourseKind, seed: number, seconds: number, gap = 130): { tricks: Set<Trick>; flips: number; scrapes: number; swing: number } => {
    const f = new Flight(new World(seed, kind), STARTER);
    const { course } = f.world;
    f.pos.z = -600;
    const h = new Hunt(f);
    const foe = h.arrive();
    const pilot = h.foes[0]!.pilot as Fighter;
    const out = { tricks: new Set<Trick>(), flips: 0, scrapes: 0, swing: 0 };
    let down = false;
    for (let t = 0; t < seconds && foe.alive && -foe.pos.z < course.length - 1200; t += DT) {
      const d = -foe.pos.z - gap;
      f.pos.set(course.centre(d), course.floor(d) + 45, -d);
      const to = foe.pos.clone().sub(f.pos);
      f.place(f.pos, gap > 0 ? Math.atan2(-to.x, -to.z) : 0, 120);
      f.shield = 1e4;
      h.step(DT);
      if (pilot.trick) out.tricks.add(pilot.trick);
      const up = new Vector3(0, 1, 0).applyQuaternion(foe.quat).y;
      if (up < -0.9 && !down) out.flips++;
      down = up < -0.9 || (down && up < 0);
      out.swing += (Math.abs(foe.rollSpeed) * DT) / seconds;
      out.scrapes += foe.events.filter((e) => e.type === "hit" && e.by === "rock").length;
      foe.events.length = 0;
    }
    return out;
  };

  it("followed, it breaks, rolls and now and then loops, and does not hit the rock for it", () => {
    const all = [1, 5, 42].map((seed) => follow("canyon", seed, 30));
    for (const a of all) {
      expect(a.tricks).toContain("break");
      expect(a.tricks).toContain("roll");
      expect(a.flips).toBeGreaterThan(3);
      expect(a.scrapes).toBeLessThan(4);
    }
    expect(all.some((a) => a.tricks.has("loop"))).toBe(true);
  });

  it("does not loop where there is a roof, and flies calmly when nobody is behind it", () => {
    for (const kind of ["cave", "shaft"] as const) {
      const a = follow(kind, 5, 25);
      expect(a.tricks, kind).toContain("roll");
      expect(a.tricks, kind).not.toContain("loop");
    }
    const calm = follow("canyon", 5, 20, -150);
    expect([...calm.tricks]).toEqual([]);
    expect(calm.flips).toBe(0);
  });

  it("does not shoot at somebody who is gone", () => {
    const { f, foe, h } = face(-120);
    f.alive = false;
    for (let i = 0; i < 600; i++) h.step(DT);
    expect(foe.guns.bolts).toHaveLength(0);
  });
});

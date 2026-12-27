import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { Autopilot } from "./autopilot";
import { Cordon, PATIENCE } from "./cordon";
import type { CourseKind } from "./course";
import { BOOSTERS, ENGINES, outfit, SHIELDS, SHIPS, STARTER, WEAPONS } from "./data";
import { Flight, idle } from "./flight";
import { Hunt } from "./hunt";
import { Battery } from "./turrets";
import { World } from "./world";

const DT = 1 / 120;
const KINDS: CourseKind[] = ["canyon", "moon", "ice", "cave", "trench", "shaft"];
const SEEDS = [1, 7, 42, 1234, 90210];
const cases = KINDS.flatMap((kind) => SEEDS.map((seed) => [kind, seed] as const));
const STRONG = outfit(SHIPS.condor, SHIELDS.obsidian, WEAPONS.anvil, ENGINES.forge, BOOSTERS.flare);

/** A flight that begins `before` metres from the core. */
const late = (kind: CourseKind, seed: number, before: number, loadout = STARTER): Flight => {
  const f = new Flight(new World(seed, kind), loadout);
  const { course } = f.world;
  const d = course.length - before;
  f.place(new Vector3(course.centre(d), course.floor(d) + 45, -d), Math.atan(-course.slope(d)), 110);
  return f;
};

describe("the end of the way", () => {
  it.each(cases)("%s %i: a clear stretch, then a wide place with the core in the middle", (kind, seed) => {
    const w = new World(seed, kind);
    const { course, core } = w;
    const n = new Vector3();
    expect(course.length).toBeGreaterThan(7500);
    expect(course.length).toBeLessThan(10500);
    expect(course.halfWidth(course.length)).toBeGreaterThan(400);
    for (let k = course.last - 1; k <= course.last + 1; k++) {
      expect(course.narrow(k)).toBe(false);
      const { rocks, boxes, door } = w.partsIn(k);
      expect([rocks.length, boxes.length, door]).toEqual([0, 0, undefined]);
    }
    // Seen from where the clear stretch begins.
    const from = new Vector3(course.centre(course.length - 330), course.floor(course.length - 330) + 45, 330 - course.length);
    for (let t = 0; t < 0.94; t += 0.01) expect(w.distance(from.clone().lerp(core.pos, t), n)).toBeGreaterThan(0);
    // Room to fly around it.
    for (let a = 0; a < 6.28; a += 0.2)
      expect(w.distance(new Vector3(core.pos.x + Math.cos(a) * 110, core.pos.y, core.pos.z + Math.sin(a) * 110), n)).toBeGreaterThan(12);
    // Through every opening of the ring, straight out, and all the way round behind it.
    for (let i = 0; i < 8; i++)
      for (let r = 120; r <= 330; r += 5)
        for (const y of [15, 40]) {
          const a = (i * Math.PI) / 4;
          const p = new Vector3(core.pos.x + Math.sin(a) * r, core.foot + y, core.pos.z + Math.cos(a) * r);
          expect(w.distance(p, n)).toBeGreaterThan(9);
        }
    for (let a = 0; a < 6.28; a += 0.1)
      expect(w.distance(new Vector3(core.pos.x + Math.sin(a) * 345, core.foot + 45, core.pos.z + Math.cos(a) * 345), n)).toBeGreaterThan(25);
    for (const p of core.piers) expect(w.distance(new Vector3(p.x, core.foot + 45, p.z), n)).toBeLessThan(0);
    for (const m of core.mounts) expect(Math.abs(w.distance(new Vector3(m.x, m.y, m.z), n))).toBeLessThan(6);
    // Nothing gets past the wall.
    for (let y = 5; y < course.rim(course.length) + 40; y += 10) {
      const d = course.length + 480;
      expect(w.distance(new Vector3(course.centre(d), course.floor(d) + y, -d), n)).toBeLessThan(0);
    }
  });

  it.each(KINDS.flatMap((kind) => [SHIPS.kestrel, SHIPS.condor].map((ship) => [kind, ship.name, ship] as const)))(
    "%s: a %s flies past the core, out of the ring, turns round without braking and is back in front of it",
    (kind, _name, ship) => {
      const f = late(kind, 7, 100, outfit(ship, SHIELDS.basic, WEAPONS.pulse, ENGINES.ember, BOOSTERS.flint));
      const { core } = f.world;
      core.mounts.length = 0;
      // Beside the mast, and out through the opening at the back.
      f.place(core.pos.clone().add(new Vector3(-40, -12, 100)), 0, ship.cruise);
      let t = 0;
      const fly = (yaw: number): void => {
        f.step(DT, { ...idle(), yaw, pitch: Math.max(-1, Math.min(1, -f.pitch * 3)) });
        t += DT;
      };
      while (-f.pos.z < f.world.course.length + 285 && t < 9) fly(0);
      while (Math.abs(f.yaw) < Math.PI && t < 9) fly(1);
      expect(f.events.filter((e) => e.type === "hit")).toEqual([]);
      // Far enough to aim, near enough to hit.
      const far = f.pos.distanceTo(core.pos);
      expect(far).toBeGreaterThan(200);
      expect(far).toBeLessThan(450);
    },
  );

  it("the core takes many hits, and is gone once", () => {
    const f = late("canyon", 1, 400);
    const b = new Battery(f);
    const { core } = f.world;
    for (let t = 0; t < 60 && core.alive; t += DT) {
      f.shield = 100;
      f.step(DT, new Autopilot().step(DT, f));
      f.place(core.pos.clone().add(new Vector3(0, 0, 200)), 0, 60);
      f.step(DT, { ...idle(), fire: true });
      b.step(DT);
    }
    expect(core.alive).toBe(false);
    expect(b.events.filter((e) => e.type === "coreHit").length).toBeGreaterThan(20);
    for (let i = 0; i < 10; i++) b.step(DT);
    expect(b.events.filter((e) => e.type === "coreDown")).toHaveLength(1);
  });

  it.each(cases)("%s %i: a strong ship can win", (kind, seed) => {
    const f = late(kind, seed, 700, STRONG);
    const b = new Battery(f);
    const pilot = new Autopilot();
    for (let t = 0; t < 60 && f.alive && f.world.core.alive; t += DT) {
      f.step(DT, pilot.step(DT, f));
      b.step(DT);
    }
    expect(f.alive).toBe(true);
    expect(f.world.core.alive).toBe(false);
  });

  it("the enemy that came along leaves before the core, and only the guards are there", () => {
    const f = late("canyon", 7, 1200);
    const h = new Hunt(f);
    h.arrive();
    const pilot = new Autopilot();
    f.world.core.mounts.length = 0;
    for (let t = 0; t < 14; t += DT) {
      f.shield = 100;
      f.step(DT, pilot.step(DT, f));
      h.step(DT);
    }
    expect(h.foes.map((r) => r.guard)).toEqual([true]);
    expect(h.downs).toBe(0);
    expect(h.events.filter((e) => e.type === "lost")).toHaveLength(1);
  });
});

describe("outside", () => {
  /** Seconds a ship lasts above the edge, at most 20. */
  const lasts = (kind: CourseKind, loadout = STARTER, safe = false): number => {
    const f = new Flight(new World(42, kind), loadout);
    const { course } = f.world;
    f.place(new Vector3(course.centre(2300), course.ceiling(2300) - 5, -2300), 0, 110);
    f.safe = safe;
    const c = new Cordon(f);
    let t = 0;
    for (; t < 20 && f.alive; t += DT) {
      f.step(DT, { ...idle(), pitch: Math.max(-1, Math.min(1, (0.1 - f.pitch) * 3)) });
      c.step(DT);
    }
    return t;
  };

  const OPEN = KINDS.filter((kind) => !new World(1, kind).course.sealed);
  it.each(OPEN)("above the %s nobody lasts, but there is a moment to dive back", (kind) => {
    const weak = lasts(kind);
    expect(weak).toBeGreaterThan(PATIENCE + 0.4);
    expect(weak).toBeLessThan(3.5);
    const strong = lasts(kind, STRONG);
    expect(strong).toBeGreaterThan(weak);
    expect(strong).toBeLessThan(7);
    expect(lasts(kind, STARTER, true)).toBeGreaterThanOrEqual(20);
  });

  it.each(OPEN)("inside the %s they leave everybody alone", (kind) => {
    const f = new Flight(new World(7, kind), STARTER);
    const c = new Cordon(f);
    const pilot = new Autopilot();
    for (let t = 0; t < 30 && f.alive; t += DT) {
      f.world.step(DT, -f.pos.z);
      f.step(DT, pilot.step(DT, f));
      c.step(DT);
    }
    expect(f.distance).toBeGreaterThan(2500);
    expect(c.events).toEqual([]);
    // They stand on solid ground, outside.
    for (const t of c.turrets) {
      const d = -t.pos.z;
      expect(Math.abs(t.pos.x - f.world.course.centre(d))).toBeGreaterThan(f.world.course.halfWidth(d) + 20);
      expect(Math.abs(f.world.course.ground(t.mount.x, t.mount.y + 1, t.mount.z) - t.mount.y)).toBeLessThan(1);
    }
  });
});

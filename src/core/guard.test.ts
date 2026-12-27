import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import type { CourseKind } from "./course";
import { STARTER } from "./data";
import { Flight, idle } from "./flight";
import type { Guard } from "./guard";
import { guardsAt, Hunt } from "./hunt";
import { Battery } from "./turrets";
import { World } from "./world";

const DT = 1 / 120;
const KINDS: CourseKind[] = ["canyon", "moon", "ice", "cave", "trench", "shaft"];
const n = new Vector3();

/** The player, held `before` metres from the core on the way in, and the guards that are there. */
const visit = (kind: CourseKind, seed: number, danger: number, before = 340): { f: Flight; h: Hunt; hold(): void } => {
  const f = new Flight(new World(seed, kind, danger), STARTER);
  const { course } = f.world;
  const d = course.length - before;
  const at = new Vector3(course.centre(d), course.floor(d) + 45, -d);
  const hold = (): void => {
    f.place(at, 0, 60);
    f.shield = 1e4;
  };
  hold();
  const h = new Hunt(f);
  h.step(DT);
  h.step(DT);
  return { f, h, hold };
};

describe("the guards of the core", () => {
  it("are one near home, and more the farther out", () => {
    expect([0, 0.2, 0.3, 0.6, 0.7, 1].map(guardsAt)).toEqual([1, 1, 2, 2, 3, 3]);
    for (const danger of [0, 0.4, 1]) {
      const { h } = visit("canyon", 7, danger);
      expect(h.foes.filter((r) => r.guard)).toHaveLength(guardsAt(danger));
      expect(h.events).toContainEqual({ type: "guards", count: guardsAt(danger) });
    }
    expect(visit("canyon", 7, 1, 1200).h.foes).toEqual([]);
  });

  // How often they hit is luck too: from one seed to the next it is anything from 6 to 30, on every course.
  const seen = new Map<CourseKind, number[]>();
  it.each(KINDS.flatMap((kind) => [1, 42, 90210].map((seed) => [kind, seed] as const)))("%s %i: attack, shoot and hit, and stay clear of the walls", (kind, seed) => {
    const { f, h, hold } = visit(kind, seed, 1);
    let hits = 0;
    let scrapes = 0;
    for (let t = 0; t < 25; t += DT) {
      hold();
      h.step(DT);
      hits += f.events.filter((e) => e.type === "hit" && e.by === "bolt").length;
      for (const r of h.foes) {
        scrapes += r.flight.events.filter((e) => e.type === "hit" && e.by === "rock").length;
        r.flight.events.length = 0;
        expect(r.flight.pos.distanceTo(f.world.core.pos)).toBeLessThan(1000);
      }
      f.events.length = 0;
    }
    expect(hits).toBeGreaterThan(3);
    const all = [...(seen.get(kind) ?? []), hits];
    seen.set(kind, all);
    if (all.length === 3) expect((all[0]! + all[1]! + all[2]!) / 3).toBeGreaterThan(10);
    expect(scrapes).toBeLessThan(3);
    expect(h.foes.filter((r) => r.flight.alive)).toHaveLength(3);
  });

  it("lose sight of somebody in a tunnel, and leave them alone there", () => {
    const { f, h } = visit("canyon", 7, 1);
    const loop = f.world.tunnels.find((t) => t.home)!;
    const mid = loop.points[Math.floor(loop.points.length / 2)]!;
    for (let t = 0; t < 6; t += DT) {
      f.place(mid, 0, 60);
      h.step(DT);
      if (t > 0.2) for (const r of h.foes) expect((r.pilot as Guard).mode).toBe("patrol");
    }
    expect(h.lock).toBeLessThan(0.05);
  });

  it("do not all attack at once", () => {
    const { h, hold } = visit("trench", 7, 1);
    let most = 0;
    for (let t = 0; t < 15; t += DT) {
      hold();
      h.step(DT);
      most = Math.max(most, h.foes.filter((r) => r.pilot.after).length);
    }
    expect(most).toBe(2);
  });

  it("can be shot down one by one, and are gone when the core is", () => {
    const { f, h, hold } = visit("canyon", 7, 0.4);
    const [first] = h.foes;
    first!.flight.struck(999, first!.flight.pos, n, "bolt");
    first!.flight.struck(999, first!.flight.pos, n, "bolt");
    h.step(DT);
    expect(h.downs).toBe(1);
    expect(h.about).toBe(1);
    expect(h.foe).not.toBe(first!.flight);
    f.world.core.struck(1e4);
    for (let t = 0; t < 8; t += DT) {
      hold();
      h.step(DT);
    }
    expect(h.foes).toEqual([]);
    expect(h.downs).toBe(1);
  });

  it("the mark is on the one nearest to the nose, whichever way the ship looks", () => {
    const { f, h } = visit("canyon", 7, 0.4);
    const [a, b] = h.foes.map((r) => r.flight);
    f.place(f.world.core.pos.clone().add(new Vector3(0, 0, -200)), Math.PI, 60);
    a!.place(f.pos.clone().add(new Vector3(60, 0, 150)), 0, 60);
    b!.place(f.pos.clone().add(new Vector3(5, 0, 200)), 0, 60);
    h.step(DT);
    expect(h.aimed).toBe(b);
    f.place(f.pos, 0, 60);
    a!.place(f.pos.clone().add(new Vector3(0, 0, 90)), 0, 60);
    b!.place(f.pos.clone().add(new Vector3(0, 0, 90)), 0, 60);
    h.step(DT);
    expect(f.aim).toBeUndefined();
  });
});

describe("the turrets of the core", () => {
  it.each(KINDS)("%s: more of them the farther out, free to shoot down into the ring", (kind) => {
    const count = [0, 0.5, 1].map((danger) => new World(7, kind, danger).core.mounts.length);
    expect(count).toEqual([6, 9, 11]);
    const w = new World(7, kind, 1);
    for (const m of w.core.mounts.slice(3)) {
      expect(w.distance(new Vector3(m.x, m.y + 0.5, m.z), n)).toBeCloseTo(0.5, 1);
      expect(w.course.outside(m.x, m.y + 4, -m.z)).toBe(false);
    }
  });

  it("shoot from the ring at somebody inside it, more at a time far from home", () => {
    const most = (danger: number): number => {
      const f = new Flight(new World(7, "canyon", danger), STARTER);
      const { core } = f.world;
      const b = new Battery(f);
      const from = new Set<Vector3>();
      let top = 0;
      for (let t = 0; t < 8; t += DT) {
        f.place(core.pos.clone().add(new Vector3(20, -15, 40)), 0, 60);
        f.shield = 1e4;
        f.step(DT, idle());
        b.step(DT, 1);
        for (const e of b.events) if (e.type === "shot") from.add(e.from);
        top = Math.max(top, b.turrets.filter((q) => q.charge > 0 && !q.mount.rocket).length);
      }
      expect([...from].some((p) => p.y > core.foot + 60)).toBe(true);
      return top;
    };
    expect(most(0)).toBe(1);
    expect(most(1)).toBe(3);
  });
});

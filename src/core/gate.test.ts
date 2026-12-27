import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { Cordon, LIMIT } from "./cordon";
import { GATE, KINDS } from "./course";
import { STARTER } from "./data";
import { Flight, idle } from "./flight";
import { World } from "./world";

const DT = 1 / 120;
const SEEDS = [1, 7, 42, 1234, 90210];
const n = new Vector3();
const p = new Vector3();

/** Turned round at the start, and straight out. */
const leave = (seed: number, kind: (typeof KINDS)[number], shield: number): { f: Flight; c: Cordon; t: number } => {
  const f = new Flight(new World(seed, kind), STARTER);
  f.place(f.pos.clone(), Math.PI, 110);
  const c = new Cordon(f);
  let t = 0;
  for (; f.alive && t < 30; t += DT) {
    if (shield) f.shield = shield;
    f.step(DT, idle());
    c.step(DT);
  }
  return { f, c, t };
};

describe.each(KINDS)("the beginning of the %s", (kind) => {
  it("is open: straight back out there is nothing in the way", () => {
    for (const s of SEEDS) {
      const w = new World(s, kind);
      const y = w.course.floor(60) + 45;
      for (let d = 60; d > -1700; d -= 10) expect(w.distance(p.set(w.course.centre(60), y, -d), n), `seed ${s} at ${d}`).toBeGreaterThan(4);
    }
  });

  it("is outside, and the start is not", () => {
    const { course } = new World(1, kind);
    expect(course.outside(course.centre(60), course.floor(60) + 45, 60)).toBe(false);
    expect(course.outside(course.centre(0), course.floor(0) + 45, GATE - 5)).toBe(true);
  });

  it("has guns that stand free and see who leaves", () => {
    for (const s of SEEDS) {
      const w = new World(s, kind);
      expect(w.gate.length).toBeGreaterThan(10);
      for (const { mount: m } of w.gate) {
        expect(-m.z).toBeLessThan(GATE);
        expect(w.course.distance(m.x, m.y + 3, m.z, n), `seed ${s}`).toBeGreaterThan(1);
      }
    }
  });

  it("they leave alone who stays inside", () => {
    const f = new Flight(new World(1, kind), STARTER);
    const c = new Cordon(f);
    for (let t = 0; t < 4; t += DT) c.step(DT);
    expect(c.guns.bolts.filter((b) => b.life > 0)).toHaveLength(0);
    expect(c.out).toBe(0);
  });

  it("bring the first ship down before it gets away", () => {
    for (const s of SEEDS) {
      const { f } = leave(s, kind, 0);
      expect(f.alive).toBe(false);
      expect(f.hurtBy).toBe("bolt");
      expect(-f.pos.z, `seed ${s}`).toBeGreaterThan(-LIMIT);
    }
  });

  it("whoever gets past them is hit by something else", () => {
    const { f, c } = leave(1, kind, 1e4);
    expect(f.alive).toBe(false);
    expect(-f.pos.z).toBeLessThan(-LIMIT * 0.8);
    expect(c.events.some((e) => e.type === "doom")).toBe(true);
    expect(c.events.some((e) => e.type === "doomed")).toBe(true);
  });
});

import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { Autopilot } from "./autopilot";
import type { Canyon } from "./canyon";
import { KINDS } from "./course";
import { gentle, STARTER } from "./data";
import { Flight, idle } from "./flight";
import { Hunt } from "./hunt";
import type { Fittings } from "./fittings";
import { DECK, type Trench } from "./trench";
import { World } from "./world";

const DT = 1 / 120;

describe("the slower game of a phone", () => {
  it.each(KINDS)("can be flown: %s", (kind) => {
    const f = new Flight(new World(42, kind), gentle(STARTER, 0.68));
    const pilot = new Autopilot();
    for (let t = 0; t < 40 && f.alive; t += DT) f.step(DT, pilot.step(DT, f));
    expect(f.alive).toBe(true);
    expect(f.distance).toBeGreaterThan(2000);
    expect(f.distance).toBeLessThan(3800);
  });

  it("has enemies that keep to its pace, stay about and hit", () => {
    const f = new Flight(new World(42), gentle(STARTER, 0.68));
    const h = new Hunt(f);
    const pilot = new Autopilot();
    let [near, about, hits] = [0, 0, 0];
    for (let t = 0; t < 60; t += DT) {
      f.shield = 100;
      f.step(DT, pilot.step(DT, f));
      h.step(DT);
      if (h.foe) {
        about++;
        if (Math.abs(h.foe.pos.z - f.pos.z) < 400) near++;
      }
      hits += f.events.filter((e) => e.type === "hit" && e.by === "bolt").length;
      f.events.length = 0;
    }
    expect(about).toBeGreaterThan(0);
    expect(near / about).toBeGreaterThan(0.7);
    expect(hits).toBeGreaterThan(0);
  });

  it("forgives more of what the rock does", () => {
    const loss = (bruise: number): number => {
      const f = new Flight(new World(42), STARTER);
      f.bruise = bruise;
      f.place(new Vector3(f.world.course.centre(300), f.world.course.floor(300) + 40, -300), Math.PI / 2, 60);
      for (let t = 0; t < 6 && f.calm > 6; t += DT) f.step(DT, idle());
      return 160 - f.shield - f.hull;
    };
    expect(loss(1)).toBeGreaterThan(20);
    expect(loss(0.5)).toBeLessThan(loss(1) * 0.6);
  });
});

describe("a world with nothing outside", () => {
  it("has no rocks on the edge of an open canyon, and all of them inside", () => {
    const [full, bare] = [new World(42), new World(42, "canyon", 0, true)];
    let rim = 0;
    for (let k = 0; k < full.course.last; k++) {
      if ((full.course as Canyon).segment(k) !== "cover") {
        rim += full.partsIn(k).rim.length;
        expect(bare.partsIn(k).rim).toHaveLength(0);
      } else expect(bare.partsIn(k).rim).toHaveLength(full.partsIn(k).rim.length);
      expect(bare.partsIn(k).rocks).toHaveLength(full.partsIn(k).rocks.length);
    }
    expect(rim).toBeGreaterThan(5);
  });

  it("has no houses on the skin of the giant ship, but all that lines the trench", () => {
    const [full, bare] = [new World(42, "trench"), new World(42, "trench", 0, true)];
    const trench = full.course as Trench;
    const out = (b: { x: number; z: number }): boolean => Math.abs(b.x - trench.line(-b.z, 0)) > trench.halfWidth(-b.z) + 45;
    const low = (b: { y: number; hy: number }): boolean => b.y + b.hy < DECK - 1;
    const count = (w: World, which: (b: Fittings["solid"][number]) => boolean): number => {
      let n = 0;
      for (let p = 2; p < 12; p++) n += w.fittings(p).solid.concat(w.fittings(p).small).filter(which).length;
      return n;
    };
    expect(count(full, out)).toBeGreaterThan(50);
    expect(count(bare, out)).toBe(0);
    const lining = (b: Fittings["solid"][number]): boolean => low(b) && !out(b);
    expect(count(full, lining)).toBeGreaterThan(200);
    expect(count(bare, lining)).toBe(count(full, lining));
  });
});

import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { Autopilot } from "./autopilot";
import { KINDS, type CourseKind } from "./course";
import { gentle, STARTER } from "./data";
import { Flight } from "./flight";
import { Hunt } from "./hunt";
import { Missiles } from "./missiles";
import { Battery } from "./turrets";
import { World } from "./world";

const DT = 1 / 120;

/** What stands in the way of a course, and how many guns there are before its core. */
const standing = (kind: CourseKind, easy: boolean): { things: number; guns: number } => {
  let [things, guns] = [0, 0];
  for (const seed of [1, 42, 90210]) {
    const w = new World(seed, kind, 0, true, easy);
    for (let k = 0; k < w.course.last; k++) {
      const p = w.partsIn(k);
      things += p.rocks.length + (w.course.sealed || kind === "trench" ? p.boxes.length : 0);
      guns += p.mounts.length;
    }
  }
  return { things, guns };
};

describe("the easier way of a phone", () => {
  it.each(KINDS)("has far less in it: %s", (kind) => {
    const [hard, easy] = [standing(kind, false), standing(kind, true)];
    expect(easy.things).toBeLessThan(hard.things * 0.7);
    expect(easy.things).toBeGreaterThan(hard.things * 0.2);
    expect(easy.guns).toBeLessThan(hard.guns * 0.75);
    expect(easy.guns).toBeGreaterThan(0);
  });

  it.each(KINDS)("can be flown: %s", (kind) => {
    const f = new Flight(new World(42, kind, 1, true, true), gentle(STARTER, 0.68));
    const pilot = new Autopilot();
    for (let t = 0; t < 40 && f.alive; t += DT) f.step(DT, pilot.step(DT, f));
    expect(f.alive).toBe(true);
    expect(f.distance).toBeGreaterThan(2000);
  });

  it("lets less through of what others fire, but nothing of what waits outside", () => {
    const loss = (sting: number, damage: number, by: "bolt" | "rock"): number => {
      const f = new Flight(new World(42), STARTER);
      const all = f.shield + f.hull;
      f.sting = sting;
      f.struck(damage, new Vector3(), new Vector3(0, 0, 1), by);
      return all - f.shield - f.hull;
    };
    expect(loss(0.3, 20, "bolt")).toBeCloseTo(6);
    expect(loss(0.3, 20, "rock")).toBeCloseTo(20);
    const f = new Flight(new World(42), STARTER);
    f.sting = 0.3;
    f.struck(1e6, new Vector3(), new Vector3(0, 0, 1), "bolt");
    expect(f.alive).toBe(false);
  });

  it("throws flares by itself, and saves some", () => {
    let [dodged, used, fired] = [0, 0, 0];
    for (const seed of [1, 7, 42]) {
      const f = new Flight(new World(seed, "canyon", 0, true, true), gentle(STARTER, 0.68));
      const m = new Missiles(f);
      const pilot = new Autopilot();
      const had = f.flares.left;
      for (let t = 0; t < 30; t += DT) {
        f.shield = 100;
        const c = pilot.step(DT, f);
        f.step(DT, m.flareNow ? { ...c, flare: true } : c);
        if (Math.floor(t / 10) > Math.floor((t - DT) / 10) && t > 5) m.launch(f.pos.clone().add(new Vector3(0, 20, -400)), new Vector3(0, 0, 1), 0, "gun");
        m.step(DT);
      }
      dodged += m.dodged;
      fired += m.fired;
      used += had - f.flares.left;
    }
    expect(fired).toBeGreaterThan(3);
    expect(dodged / fired).toBeGreaterThan(0.6);
    expect(used).toBeGreaterThan(0);
    expect(used / fired).toBeLessThanOrEqual(4);
  });

  it("costs far less to fly, with everybody shooting", () => {
    const loss = (easy: boolean): number => {
      let sum = 0;
      for (const seed of [42]) {
        const f = new Flight(new World(seed, "canyon", 0, true, easy), gentle(STARTER, 0.68));
        f.bruise = easy ? 0.25 : 0.5;
        f.sting = easy ? 0.3 : 1;
        const [h, b, m, pilot] = [new Hunt(f), new Battery(f), new Missiles(f), new Autopilot()];
        for (let t = 0; t < 45; t += DT) {
          f.shield = 200;
          f.hull = 100;
          const c = pilot.step(DT, f);
          f.step(DT, easy && m.flareNow ? { ...c, flare: true } : c);
          h.step(DT);
          b.step(DT, h.about ? 1 : 2);
          m.step(DT, h, b);
          sum += 300 - f.shield - f.hull;
        }
      }
      return sum;
    };
    const [hard, easy] = [loss(false), loss(true)];
    expect(hard).toBeGreaterThan(50);
    expect(easy).toBeLessThan(hard * 0.3);
  });
});

import { describe, expect, it } from "vitest";
import { Autopilot } from "./autopilot";
import { Cordon } from "./cordon";
import { KINDS } from "./course";
import { STARTER } from "./data";
import { Flight } from "./flight";
import { Hunt } from "./hunt";
import { Missiles } from "./missiles";
import { Battery } from "./turrets";
import { World } from "./world";

const DT = 1 / 120;
const peaceful = (kind: (typeof KINDS)[number], danger = 1): World => new World(42, kind, danger, true, false, true);

describe("a course without enemies", () => {
  it.each(KINDS)("has no guns, and all the rest where it was: %s", (kind) => {
    const [war, peace] = [new World(42, kind, 1), new World(42, kind, 1, false, false, true)];
    let guns = 0;
    for (let k = 0; k <= war.course.last; k++) {
      const [a, b] = [war.partsIn(k), peace.partsIn(k)];
      guns += a.mounts.length;
      expect(b.mounts).toEqual([]);
      expect(b.rocks).toEqual(a.rocks);
      expect(b.boxes).toEqual(a.boxes);
      expect(!!b.door).toBe(!!a.door);
    }
    expect(guns).toBeGreaterThan(5);
    expect(peace.gate).toEqual([]);
  });

  it.each(KINDS)("nobody comes and nobody shoots, and the core can be destroyed: %s", (kind) => {
    const f = new Flight(peaceful(kind), STARTER);
    const { course, core } = f.world;
    const [h, b, c, m, pilot] = [new Hunt(f), new Battery(f), new Cordon(f), new Missiles(f), new Autopilot()];
    const step = (): void => {
      h.step(DT);
      b.step(DT);
      c.step(DT);
      m.step(DT, h, b);
      expect(h.foes.length + b.turrets.length + c.turrets.length + b.guns.bolts.length + c.guns.bolts.length + m.fired).toBe(0);
    };
    for (let t = 0; t < 25 && f.alive; t += DT) {
      f.step(DT, pilot.step(DT, f));
      step();
    }
    expect(f.distance).toBeGreaterThan(1500);
    // Before the core, where its guards would be told of.
    const d = course.length - 600;
    f.distance = d;
    f.pos.set(course.centre(d), course.floor(d) + 56, -d);
    step();
    expect(f.guns.targets).toEqual([core]);
    core.struck(1e6);
    step();
    expect(b.events.map((e) => e.type)).toContain("coreDown");
  });

  it("lets nobody shoot at who flies above the edge, and holds back who leaves by the way they came", () => {
    const f = new Flight(peaceful("canyon"), STARTER);
    const c = new Cordon(f);
    f.place(f.pos.clone().setY(f.world.course.ceiling(0) - 10), Math.PI, f.loadout.ship.fast);
    const pull = { pitch: 0, yaw: 0, roll: 0, throttle: 1, brake: 0, boost: true, fire: false, flare: false, side: 0, lift: 0 };
    let farthest = 0;
    for (let t = 0; t < 40; t += DT) {
      f.step(DT, pull);
      c.step(DT);
      farthest = Math.max(farthest, f.pos.z);
    }
    expect(f.alive).toBe(true);
    expect(c.events).toEqual([]);
    expect(farthest).toBeGreaterThan(400);
    expect(farthest).toBeLessThan(-f.world.course.back);
  });
});

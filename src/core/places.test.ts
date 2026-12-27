import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { Autopilot } from "./autopilot";
import type { Canyon } from "./canyon";
import { Cordon } from "./cordon";
import { GATE, SEGMENT, type CourseKind } from "./course";
import { STARTER } from "./data";
import { Flight } from "./flight";
import { World } from "./world";

const DT = 1 / 120;
const SEEDS = [1, 7, 42, 1234, 90210];
const NEW: CourseKind[] = ["moon", "ice", "cave", "shaft"];
const n = new Vector3();
const p = new Vector3();

describe.each(NEW)("%s", (kind) => {
  it.each([0, 1])("always leaves a way through, with every door closed, danger %i", (danger) => {
    for (const s of SEEDS) {
      const w = new World(s, kind, danger);
      for (let d = 100; d < w.course.length - 30; d += 20) {
        const { door } = w.partsIn(Math.floor(d / SEGMENT));
        if (door && !door.shut) {
          door.closing = true;
          door.step(99);
        }
        const half = Math.min(60, w.course.halfWidth(d));
        let air = -Infinity;
        for (let i = -8; i <= 8; i++)
          for (let h = 8; h < 80; h += 6) air = Math.max(air, w.distance(p.set(w.course.centre(d) + (i / 8) * half, w.course.floor(d) + h, -d), n));
        expect(air, `seed ${s} at ${d}`).toBeGreaterThan(door && Math.abs(door.d - d) < 20 ? 3.4 : 6);
      }
    }
  });

  it.each([...SEEDS.map((s) => [s, 0]), [1, 1], [42, 1]] as [number, number][])("an ordinary pilot can fly number %i, danger %i", (seed, danger) => {
    const f = new Flight(new World(seed, kind, danger), STARTER);
    const pilot = new Autopilot();
    for (let t = 0; f.distance < 6000 && t < 110; t += DT) {
      f.shield = 1e4;
      f.world.step(DT, -f.pos.z);
      f.step(DT, pilot.step(DT, f));
    }
    expect(f.distance).toBeGreaterThanOrEqual(6000);
    expect(f.events.filter((e) => e.type === "hit").length).toBeLessThan(6);
  });
});

describe.each(["cave", "shaft"] as const)("the %s", (kind) => {
  it("is closed all round, from the start to behind the core", () => {
    for (const s of SEEDS) {
      const { course } = new World(s, kind);
      for (let d = 0; d < course.length + 450; d += 15)
        for (let a = 0; a < 6.28; a += 0.4) {
          let closed = false;
          for (let r = 5; r < 1100 && !closed; r += 6) closed = course.distance(course.centre(d) + Math.cos(a) * r, course.floor(d) + 43 + Math.sin(a) * r, -d, n) < 0;
          expect(closed, `seed ${s} at ${d}, towards ${a}`).toBe(true);
        }
    }
  });

  it("has a roof over the core, and guns outside only where it begins", () => {
    const w = new World(1, kind);
    expect(w.distance(p.copy(w.core.pos).setY(w.core.foot + 190), n)).toBeGreaterThan(15);
    expect(w.distance(p.copy(w.core.pos).setY(w.core.foot + 275), n)).toBeLessThan(0);
    const c = new Cordon(new Flight(w, STARTER));
    c.step(DT);
    expect(c.turrets).toHaveLength(w.gate.length);
    for (const t of c.turrets) expect(-t.pos.z).toBeLessThan(GATE);
  });
});

describe("water", () => {
  it("the sea under the ice lies level, from wall to wall", () => {
    for (const s of SEEDS) {
      const { course } = new World(s, "ice");
      for (let d = 0; d < course.length + 300; d += 50) for (const t of [-0.9, 0, 0.9]) expect(course.ground(course.centre(d) + t * course.halfWidth(d), 30, -d)).toBeCloseTo(0, 3);
    }
  });

  it("the river of the red canyon stays between the walls and lies below its banks", () => {
    for (const s of SEEDS) {
      const course = new World(s).course as Canyon;
      for (let d = 0; d < course.length; d += 30) {
        const { half, off } = course.river(d);
        expect(Math.abs(off) + half, `seed ${s} at ${d}`).toBeLessThan(course.halfWidth(d));
        const { y } = course.row(d / 6);
        const mid = (course.cols - 1) / 2;
        expect(y[mid - 1]).toBeCloseTo(y[mid + 1]!, 3);
        for (const side of [-2, 2]) expect(y[mid + side]! - y[mid]!).toBeGreaterThan(0.6);
      }
    }
  });
});

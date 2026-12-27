import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { SEGMENT } from "./course";
import { FITTED, PART } from "./fittings";
import type { Trench } from "./trench";
import { World } from "./world";

const n = new Vector3();
const p = new Vector3();

describe.each(["trench", "shaft"] as const)("fittings of the %s", (kind) => {
  const worlds = [1, 42].map((seed) => new World(seed, kind));

  it("are many, and the same every time", () => {
    for (const w of worlds) {
      const f = w.fittings(12);
      expect(f.solid.length).toBeGreaterThan(120);
      expect(new World(w.seed, kind).fittings(12)).toEqual(f);
    }
  });

  it("are hit where they are seen, and stay close to the walls", () => {
    for (const w of worlds)
      for (let k = 1; k < 20; k += 3)
        for (const f of w.fittings(k).solid) {
          expect(w.distance(p.set(f.x, f.y, f.z), n)).toBeLessThan(0);
          // The far side of the check in `World.distance`: farther out than this it would not know of them.
          for (const s of [-1, 1]) expect(w.course.distance(f.x + s * f.hx, f.y + f.hy, f.z, n), `${w.seed} part ${k}`).toBeLessThan(FITTED * 1.8);
        }
  });

  it("leave the way itself free", () => {
    for (const w of worlds) {
      const trench = w.course as Trench;
      for (let k = 0; k < 30; k++)
        for (const f of w.fittings(k).solid) {
          if (f.y + f.hy < 9 || (kind === "shaft" && f.y > 70)) continue;
          expect(Math.abs(f.x - trench.centre(-f.z)) - f.hx, `${w.seed} part ${k}`).toBeGreaterThan(trench.halfWidth(-f.z) - 6);
        }
    }
  });

  it("do not stand before a gun", () => {
    for (const w of worlds)
      for (let k = 1; k < 12; k++)
        for (const m of w.partsIn(k).mounts) {
          // A little out of its foot, towards the middle.
          const mid = w.course.centre(-m.z);
          const way = p.set(mid - m.x, 0, 0);
          const step = Math.sign(way.x) * Math.min(4, Math.abs(way.x));
          for (const f of w.fittings(Math.floor(-m.z / PART)).solid) {
            const inside = Math.abs(m.x + step - f.x) < f.hx && Math.abs(m.y + 3 - f.y) < f.hy && Math.abs(m.z - f.z) < f.hz;
            expect(inside, `${w.seed} gun at ${-m.z} of ${k * SEGMENT}`).toBe(false);
          }
        }
  });
});

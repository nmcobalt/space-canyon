import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { Autopilot } from "./autopilot";
import type { Canyon } from "./canyon";
import { SEGMENT } from "./course";
import { STARTER } from "./data";
import { Flight } from "./flight";
import { roofOver } from "./lid";
import { World } from "./world";

const DT = 1 / 120;
const SEEDS = [1, 7, 42, 1234, 90210];
const n = new Vector3();
const p = new Vector3();

describe.each(["canyon", "moon", "ice"] as const)("variety: %s", (kind) => {
  it("never the same thing twice in a row, and most of what there is on every course", () => {
    for (const s of SEEDS) {
      const c = new World(s, kind).course as Canyon;
      const plan = Array.from({ length: c.last + 1 }, (_, k) => c.segment(k));
      for (let k = 3; k < c.last - 1; k++) if (plan[k] !== "cover") expect(plan[k], `seed ${s}: ${plan}`).not.toBe(plan[k - 1]);
      expect(new Set(plan).size, `seed ${s}: ${plan}`).toBeGreaterThanOrEqual(6);
    }
  });

  it("goes about a kilometre under a roof once, closed above and open below", () => {
    for (const s of SEEDS) {
      const w = new World(s, kind);
      const c = w.course as Canyon;
      const long = c.covers.filter((o) => o.to - o.from > 1000);
      expect(long).toHaveLength(1);
      for (const { from, to } of c.covers)
        for (let d = from + 100; d < to - 100; d += 20) {
          const x = c.centre(d);
          expect(w.lids.some((l) => l.distance(x, c.floor(d) + roofOver(c, d, x) + 5, -d, n) < 0), `seed ${s} at ${d}`).toBe(true);
          expect(w.lids.every((l) => l.distance(x, c.floor(d) + 40, -d, n) > 15), `seed ${s} at ${d}`).toBe(true);
        }
    }
  });

  it.each([0, 1])("always leaves a way through, danger %i", (danger) => {
    for (const s of SEEDS) {
      const w = new World(s, kind, danger);
      for (let d = 100; d < w.course.length - 30; d += 20) {
        const half = Math.min(80, w.course.halfWidth(d));
        let air = -Infinity;
        for (let i = -10; i <= 10; i++) for (let h = 8; h < 80; h += 6) air = Math.max(air, w.distance(p.set(w.course.centre(d) + (i / 10) * half, w.course.floor(d) + h, -d), n));
        expect(air, `seed ${s} at ${d}, ${(w.course as Canyon).segment(Math.floor(d / SEGMENT))}`).toBeGreaterThan(6);
      }
    }
  });

  it.each([...SEEDS.map((s) => [s, 0]), [1, 1], [42, 1]] as [number, number][])("an ordinary pilot can fly number %i, danger %i", (seed, danger) => {
    const f = new Flight(new World(seed, kind, danger), STARTER);
    const pilot = new Autopilot();
    const where: string[] = [];
    for (let t = 0; f.distance < 7600 && t < 110; t += DT) {
      f.shield = 1e4;
      f.step(DT, pilot.step(DT, f));
      while (where.length < f.events.filter((e) => e.type === "hit").length) where.push(`${Math.round((f.events.filter((e) => e.type === "hit")[where.length] as { damage: number }).damage)} x${Math.round(f.pos.x - f.world.course.centre(-f.pos.z))} y${Math.round(f.pos.y - f.world.course.floor(-f.pos.z))} ${(f.world.course as Canyon).segment(Math.floor(-f.pos.z / SEGMENT))} ${Math.round(-f.pos.z)}`);
    }
    expect(f.distance).toBeGreaterThanOrEqual(7600);
    expect(where.length, where.join(", ")).toBeLessThan(6);
  });
});

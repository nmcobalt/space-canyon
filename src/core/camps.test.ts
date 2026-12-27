import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import type { Canyon } from "./canyon";
import { SEGMENT, type CourseKind } from "./course";
import { barDistance } from "./obstacles";
import { World } from "./world";

const worlds = (["canyon", "moon", "ice"] as CourseKind[]).flatMap((kind) => [1, 2, 3, 7, 12, 42, 1234, 90210].map((s) => new World(s, kind)));
const n = new Vector3();
const stretches = (w: World): number[] => Array.from({ length: w.course.last + 1 }, (_, k) => k);

describe("camps", () => {
  it("are in every canyon, but not in slots, at the core or on the giant ship", () => {
    for (const w of worlds) {
      expect(stretches(w).filter((k) => w.partsIn(k).camp.length).length, `seed ${w.seed}`).toBeGreaterThan(3);
      for (const k of stretches(w)) if ((w.course as Canyon).segment(k) === "slot" || k >= w.course.last - 1) expect(w.partsIn(k).camp).toEqual([]);
    }
    const ship = new World(1, "trench");
    for (const k of stretches(ship)) expect(ship.partsIn(k).camp).toEqual([]);
  });

  it("stand on the ledges, away from guns, rocks and the mouths of tunnels", () => {
    for (const w of worlds)
      for (const k of stretches(w))
        for (const { box, kind } of w.partsIn(k).camp) {
          const what = `${kind}, seed ${w.seed}, at ${-box.z}`;
          expect(w.course.distance(box.x, box.y - box.hy - 1, box.z, n), what).toBeLessThan(0.5);
          expect(w.course.distance(box.x, box.y + box.hy, box.z, n), what).toBeGreaterThan(0);
          for (const m of w.partsIn(k).mounts) expect(Math.hypot(m.x - box.x, m.y - box.y, m.z - box.z), what).toBeGreaterThan(15);
          for (const t of w.tunnels) if (t.near(-box.z, 30)) expect(t.air(box.x, box.y - box.hy, box.z, n), what).toBeLessThan(0);
          expect(w.distance(new Vector3(box.x, box.y, box.z), n), what).toBeLessThan(0);
        }
  });
});

describe("pillars on the edge", () => {
  it("stand outside, and never lean over the canyon", () => {
    for (const w of worlds)
      for (const k of stretches(w).filter((k) => (w.course as Canyon).segment(k) !== "cover"))
        for (const rock of w.partsIn(k).rim)
          for (const b of rock) {
            const side = Math.sign(rock[0]!.ax - w.course.centre(-rock[0]!.az));
            const edge = w.course.perch(-b.bz, side, 26);
            expect(side * (b.bx - edge.x) - b.br, `seed ${w.seed}, at ${-b.bz}`).toBeGreaterThan(-1);
          }
  });

  it("can be hit wherever they are drawn", () => {
    for (const w of worlds.filter((_, i) => i % 4 === 0))
      for (const k of stretches(w))
        for (const rock of w.partsIn(k).rim)
          for (const b of rock)
            for (const off of [0, b.br + 2, b.br + 20]) {
              const p = new Vector3(b.bx + off, b.by, b.bz);
              if (Math.abs(p.z + (k + 0.5) * SEGMENT) > SEGMENT / 2 + 40) continue;
              expect(w.distance(p, n)).toBeLessThanOrEqual(barDistance(b, p.x, p.y, p.z, n) + 1e-6);
            }
  });
});

import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import type { CourseKind } from "./course";
import { World } from "./world";

const KINDS: CourseKind[] = ["canyon", "moon", "ice", "cave", "trench", "shaft"];
const cases = KINDS.flatMap((kind) => [1, 7, 42].map((seed) => [kind, seed] as const));
const n = new Vector3();

describe("the works around the core", () => {
  it("are the same every time, and others elsewhere", () => {
    const all = (seed: number): string => JSON.stringify(new World(seed, "canyon").plant.bricks);
    expect(all(3)).toBe(all(3));
    expect(all(3)).not.toBe(all(4));
  });

  it.each(cases)("%s %i: a whole city, and more than houses in it", (kind, seed) => {
    const { plant, core } = new World(seed, kind);
    expect(plant.bricks.length).toBeGreaterThan(3500);
    expect(plant.bricks.length + plant.drums.length).toBeLessThan(16000);
    expect(plant.drums.length).toBeGreaterThan(500);
    expect(plant.vents.length).toBeGreaterThan(15);
    // All round, not only on one side.
    for (let i = 0; i < 8; i++) {
      const a = ((i + 0.5) * Math.PI) / 4;
      const near = plant.bricks.filter((b) => Math.hypot(b.x - core.pos.x - Math.sin(a) * 235, b.z - core.pos.z - Math.cos(a) * 235) < 60);
      expect(near.length).toBeGreaterThan(30);
      expect(Math.max(...near.map((b) => b.y + b.hy - core.foot))).toBeGreaterThan(25);
    }
  });

  it.each(cases)("%s %i: leave the lanes free", (kind, seed) => {
    const w = new World(seed, kind);
    const { plant, core } = w;
    for (const b of [...plant.bricks, ...plant.drums]) expect(b.y + b.hy - core.foot).toBeLessThanOrEqual(plant.most(b.x - core.pos.x, b.z - core.pos.z) + 0.02);
    // The way in, wherever it comes from.
    for (let d = w.course.length - 640; d < w.course.length - 90; d += 10) for (const s of [-40, 0, 40]) expect(plant.gap(w.course.centre(d) + s, core.foot + 30, -d, n)).toBeGreaterThan(20);
    const at = (r: number, a: number, h: number): number => w.distance(new Vector3(core.pos.x + Math.sin(a) * r, core.foot + h, core.pos.z + Math.cos(a) * r), n);
    for (let i = 0; i < 8; i++) for (let r = 60; r < 400; r += 10) expect(at(r, (i * Math.PI) / 4, 20)).toBeGreaterThan(9);
    // Once round outside the ring, and once round the core.
    for (let i = 0; i < 120; i++) {
      expect(at(345, (i * Math.PI) / 60, 45)).toBeGreaterThan(20);
      expect(at(130, (i * Math.PI) / 60, 40)).toBeGreaterThan(20);
    }
  });

  it.each(cases)("%s %i: nothing stands in a tunnel or on a gun", (kind, seed) => {
    const w = new World(seed, kind);
    const out = new Vector3();
    for (const t of w.tunnels)
      t.points.forEach((p, i) => {
        if (Math.abs(p.z - w.core.pos.z) > 620) return;
        for (const [x, y] of [[0, 0], [0.8, 0], [-0.8, 0], [0, 0.8], [0, -0.8]] as const) {
          const [px, py] = [p.x + x * t.radii[i]!, p.y + y * t.radii[i]!];
          if (t.air(px, py, p.z, out) > 1) expect(w.plant.gap(px, py, p.z, out)).toBeGreaterThan(0);
        }
      });
    for (const m of w.core.mounts) expect(w.plant.gap(m.x, m.y + 3, m.z, out)).toBeGreaterThan(1);
    if (!w.course.sealed && kind !== "trench")
      for (let key = Math.floor((2 * (w.course.length - 500)) / 120); key * 60 < w.course.length + 440; key++) {
        const p = w.course.post(key);
        expect(w.plant.gap(p.x, p.y + 3, -p.d, out)).toBeGreaterThan(1);
      }
  });

  it("are hit where they are seen", () => {
    const w = new World(7, "canyon");
    const { plant } = w;
    const out = new Vector3();
    for (const b of plant.bricks.filter((_, i) => i % 7 === 0)) expect(plant.gap(b.x, b.y, b.z, out)).toBeLessThan(0);
    for (const b of plant.drums.filter((_, i) => i % 5 === 0)) {
      expect(plant.gap(b.x, b.y, b.z, out)).toBeLessThan(0);
      // Round, not square: the corner of the square around it is free, unless something else stands there.
      const alone = [...plant.bricks, ...plant.drums].every((o) => o === b || Math.hypot(o.x - b.x, o.z - b.z) > b.hx * 1.5 + Math.hypot(o.hx, o.hz) || Math.abs(o.y - b.y) > o.hy + 1);
      if (alone) expect(plant.gap(b.x + b.hx * 0.98, b.y, b.z + b.hx * 0.98, out)).toBeGreaterThan(0);
    }
    // The way out leads out.
    const b = plant.drums.find((d) => d.hy > 25 && d.hx > 2.5)!;
    plant.gap(b.x + b.hx * 0.9, b.y, b.z, out);
    expect(out.x).toBeGreaterThan(0.9);
  });
});

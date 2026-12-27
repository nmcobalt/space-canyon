import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { BOOSTERS, ENGINES, outfit, SHIELDS, SHIPS, STARTER, WEAPONS } from "./data";
import { CRAWL, Flight, idle } from "./flight";
import { lerp } from "./noise";
import { World } from "./world";

const DT = 1 / 120;
const nose = (f: Flight): Vector3 => new Vector3(0, 0, -1).applyQuaternion(f.quat);

describe("a blow in the canyon", () => {
  const world = new World(1);

  it.each([0.2, 0.5, 0.9, 1.25, 1.55, -0.5, -1.55])("turns the ship softly, and no more than it takes to fly on (%f)", (angle) => {
    const f = new Flight(world, STARTER);
    f.yaw = -angle;
    while (!f.events.some((e) => e.type === "hit")) f.step(DT, idle());
    const from = nose(f);
    const was = from.clone();
    for (let t = 0; t < 1; t += DT) {
      f.step(DT, idle());
      const now = nose(f);
      // Never a jump: less than 270 degrees a second, also from straight into the wall.
      expect(now.angleTo(was)).toBeLessThan(4.7 * DT);
      was.copy(now);
    }
    // From the wall it hit to a little way off it, and never round to where it came from.
    expect(was.angleTo(from)).toBeLessThan(Math.abs(angle) + 0.75);
    expect(-was.z).toBeGreaterThan(0.6);
    expect(Math.abs(f.roll)).toBeLessThan(0.1);
    expect(f.events.filter((e) => e.type === "hit" && e.by === "rock")).toHaveLength(1);
  });
});

describe("flying at a crawl", () => {
  it.each(["canyon", "moon", "ice", "cave", "trench", "shaft"] as const)("turns round between the walls, and back again (%s)", (kind) => {
    const out = new Vector3();
    let [places, free] = [0, 0];
    for (const seed of [1, 2])
      for (const hull of Object.values(SHIPS)) {
        const world = new World(seed, kind);
        const { course } = world;
        const loadout = outfit(hull, SHIELDS.basic, WEAPONS.pulse, ENGINES.ember, BOOSTERS.flint);
        const crawl = loadout.ship.slow * CRAWL;
        for (let at = 500; at < course.length - 1200; at += 610) {
          const from = new Vector3(course.centre(at), lerp(course.floor(at), course.rim(at), 0.4), -at);
          places++;
          // Where a pillar stands in the middle, one turns elsewhere.
          if (world.distance(from, out) < 27) continue;
          free++;
          const f = new Flight(world, loadout);
          f.place(from, Math.atan2(-course.slope(at), 1), crawl);
          const yaw = f.yaw;
          for (const round of [1, 2]) {
            for (let t = 0; t < 8 && Math.abs(f.yaw - yaw) < Math.PI * round; t += DT) {
              f.step(DT, { ...idle(), keeps: true, crawls: true, brake: 1, yaw: 1 });
              expect(f.pos.y).toBeLessThan(course.rim(-f.pos.z));
            }
            expect(Math.abs(f.yaw - yaw), `${at} m`).toBeGreaterThan(Math.PI * round - 0.1);
          }
          expect(f.events.filter((e) => e.type === "hit"), `${seed}, ${hull.name}, ${at} m`).toHaveLength(0);
        }
      }
    // A cave has low and narrow places too.
    expect(free / places).toBeGreaterThan(0.6);
  });

  it("is for the pilot alone: the others stop at the slowest speed of their ship", () => {
    const f = new Flight(new World(1), STARTER);
    const home = f.pos.clone();
    for (let t = 0; t < 4; t += DT) (f.step(DT, { ...idle(), brake: 1 }), f.pos.copy(home));
    expect(f.speed).toBeCloseTo(STARTER.ship.slow, 5);
    for (let t = 0; t < 4; t += DT) (f.step(DT, { ...idle(), crawls: true, brake: 1 }), f.pos.copy(home));
    expect(f.speed).toBeCloseTo(STARTER.ship.slow * CRAWL, 5);
  });
});

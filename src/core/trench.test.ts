import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { Autopilot } from "./autopilot";
import { boxDistance } from "./boxes";
import { ROW, SEGMENT } from "./course";
import { STARTER } from "./data";
import { Door, SLIT } from "./door";
import { Flight, idle } from "./flight";
import { Trench } from "./trench";
import { Battery } from "./turrets";
import { World } from "./world";

const SEEDS = [1, 7, 42, 1234, 90210];
const DT = 1 / 120;

/** The first door of a kind in some trench. */
const findDoor = (kind: Door["kind"]): { w: World; door: Door } => {
  for (let seed = 1; seed < 60; seed++) {
    const w = new World(seed, "trench");
    for (let k = 0; k < 30; k++) {
      const { door } = w.partsIn(k);
      if (door?.kind === kind) return { w, door };
    }
  }
  throw new Error(`no ${kind}`);
};

describe("trench", () => {
  it("measures 0 on its own walls, and air or metal on the right side of them", () => {
    const n = new Vector3();
    for (const s of SEEDS) {
      const c = new Trench(s);
      for (let i = 20; i < 1500; i += 23) {
        const row = c.row(i);
        const d = i * ROW;
        for (let k = 0; k < c.cols; k += 3) expect(Math.abs(c.distance(row.x[k]!, row.y[k]!, -d, n))).toBeLessThan(0.01);
        expect(c.distance(c.centre(d), 40, -d, n), `seed ${s} at ${d}`).toBeGreaterThan(12);
        expect(c.distance(c.centre(d), -10, -d, n)).toBeLessThan(-5);
      }
    }
  });

  it("points in one row never cross over, corners included", () => {
    for (const s of SEEDS) {
      const c = new Trench(s);
      for (let i = 0; i < 2500; i++) {
        const { x } = c.row(i);
        for (let k = 1; k < c.cols; k++) expect(x[k]! - x[k - 1]!, `seed ${s} row ${i} point ${k}`).toBeGreaterThan(-0.01);
      }
    }
  });

  it("turns sharply and has every kind of stretch", () => {
    const kinds = new Set<string>();
    for (const s of SEEDS) for (let k = 0; k < 40; k++) kinds.add(new Trench(s).kind(k));
    expect([...kinds].sort()).toEqual(["battery", "bridges", "corner", "gate", "run", "towers"]);
    const c = new Trench(42);
    const k = [...Array(20).keys()].find((k) => c.kind(k) === "corner")!;
    const [first] = c.bendsBetween(k * SEGMENT, (k + 1) * SEGMENT);
    expect(c.slope(first!.d - 12)).toBeCloseTo(0);
    expect(Math.abs(Math.atan(c.slope(first!.d + 12)))).toBeGreaterThan(0.7);
  });

  it.each([0, 1])("always leaves a way through, with every door closed, danger %i", (danger) => {
    const n = new Vector3();
    const p = new Vector3();
    for (const s of SEEDS) {
      const w = new World(s, "trench", danger);
      for (let d = 100; d < w.course.length - 30; d += 10) {
        const { door } = w.partsIn(Math.floor(d / SEGMENT));
        if (door && !door.shut) {
          door.closing = true;
          door.step(99);
        }
        let air = -Infinity;
        for (let i = -8; i <= 8; i++)
          for (let h = 8; h < 80; h += 4) air = Math.max(air, w.distance(p.set(w.course.centre(d) + (i / 8) * 30, h, -d), n));
        expect(air, `seed ${s} at ${d}`).toBeGreaterThan(door && Math.abs(door.d - d) < 20 ? 3.4 : 7);
      }
    }
  });

  it.each([...SEEDS.map((s) => [s, 0]), [1, 1], [7, 1], [42, 1]] as [number, number][])("an ordinary pilot can fly trench %i, danger %i", (seed, danger) => {
    const f = new Flight(new World(seed, "trench", danger), STARTER);
    const pilot = new Autopilot();
    let t = 0;
    // One knock can be the end of a ship, so here they are counted instead.
    while (f.distance < 6000 && t < 110) {
      f.shield = 1e4;
      f.world.step(DT, -f.pos.z);
      f.step(DT, pilot.step(DT, f));
      t += DT;
    }
    expect(f.distance).toBeGreaterThanOrEqual(6000);
    expect(f.events.filter((e) => e.type === "hit").length).toBeLessThan(6);
  });
});

describe("box", () => {
  it("knows its distance and its way out, also when it is turned", () => {
    const n = new Vector3();
    const b = { x: 10, y: 0, z: 0, hx: 4, hy: 2, hz: 1, yaw: Math.PI / 2 };
    // Turned a quarter: long along z, thin along x.
    expect(boxDistance(b, 14, 0, 0, n)).toBeCloseTo(3);
    expect(n.x).toBeCloseTo(1);
    expect(boxDistance(b, 10, 0, 9, n)).toBeCloseTo(5);
    expect(n.z).toBeCloseTo(1);
    expect(boxDistance(b, 10.5, 0, 0, n)).toBeCloseTo(-0.5);
    expect(n.x).toBeCloseTo(1);
  });
});

describe("door", () => {
  it("starts when the player comes near, and stops at a slit", () => {
    const { w, door } = findDoor("slide");
    w.step(DT, door.d - 900);
    expect(door.closing).toBe(false);
    for (let t = 0; t < 12; t += DT) w.step(DT, door.d - 600);
    expect(door.gap).toBe(SLIT.slide);
    expect(w.events.map((e) => e.type)).toEqual(["doorCloses", "doorShut"]);
  });

  /** Flies straight through the middle of a door that has closed. */
  const through = (kind: Door["kind"], roll: number): Flight => {
    const { w, door } = findDoor(kind);
    door.closing = true;
    door.step(99);
    const f = new Flight(w, STARTER);
    f.place(new Vector3(door.x, door.y, -door.d + 60), 0, 110);
    f.roll = roll;
    for (let t = 0; t < 1; t += DT) f.step(DT, idle());
    return f;
  };

  it("lets a ship on its side through the standing slit, and scrapes a level one", () => {
    const full = STARTER.shield.capacity;
    expect(through("slide", Math.PI / 2).shield).toBe(full);
    expect(through("slide", 0).shield).toBeLessThan(full);
    expect(through("jaw", 0).shield).toBe(full);
    expect(through("jaw", Math.PI / 2).shield).toBe(full);
  });

  it("is wide enough for whoever hurries", () => {
    for (const kind of ["slide", "jaw"] as const) {
      const { door } = findDoor(kind);
      door.closing = true;
      expect(door.gapIn(640 / STARTER.ship.fast)).toBeGreaterThan(11);
    }
  });
});

describe("turrets", () => {
  /** In front of the first turret of a trench, on its line of fire. */
  const face = (gap: number): { f: Flight; b: Battery } => {
    const w = new World(42, "trench");
    const k = [...Array(20).keys()].find((k) => w.partsIn(k).mounts.length > 2)!;
    const [m] = w.partsIn(k).mounts;
    const f = new Flight(w, STARTER);
    f.place(new Vector3(w.course.centre(-m!.z), 40, m!.z + gap), 0, 110);
    return { f, b: new Battery(f) };
  };

  it("glow first, then shoot, and hit somebody who does not move", () => {
    const { f, b } = face(250);
    const from = f.pos.clone();
    let glowed = 0;
    for (let t = 0; t < 8 && !b.events.some((e) => e.type === "shot"); t += DT) {
      b.step(DT);
      if (b.turrets.some((t) => t.charge > 0)) glowed += DT;
    }
    expect(glowed).toBeGreaterThan(0.5);
    f.vel.set(0, 0, 0);
    for (let t = 0; t < 10; t += DT) b.step(DT);
    expect(f.pos).toEqual(from);
    expect(f.shield).toBeLessThan(STARTER.shield.capacity);
  });

  it("three hits bring one down, once, and it stops shooting", () => {
    const { f, b } = face(150);
    b.step(DT);
    const t = b.turrets.reduce((a, c) => (c.pos.distanceTo(f.pos) < a.pos.distanceTo(f.pos) ? c : a));
    f.guns.help = 1.3;
    const at = t.pos.clone().add(new Vector3(0, 3, 60));
    let shots = 0;
    for (; shots < 9 && t.alive; shots++) {
      f.guns.launch(at, t.pos, 0);
      for (let i = 0; i < 20; i++) f.guns.step(DT);
    }
    expect(shots).toBe(3);
    for (let i = 0; i < 10; i++) b.step(DT);
    expect(b.downs).toBe(1);
    expect(b.events.filter((e) => e.type === "down")).toHaveLength(1);
    expect(t.shots).toBe(0);
  });

  it("do not shoot at what is hidden or has gone past", () => {
    const hidden = face(250);
    hidden.f.pos.y = -20;
    for (let i = 0; i < 480; i++) hidden.b.step(DT);
    expect(hidden.b.guns.bolts).toHaveLength(0);
    const { f, b } = face(-30);
    for (let i = 0; i < 240; i++) {
      b.step(DT);
      for (const t of b.turrets) if (t.pos.z > f.pos.z) expect(t.charge + t.shots).toBe(0);
    }
  });
});

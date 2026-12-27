import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { Autopilot, Departure } from "./autopilot";
import { Canyon } from "./canyon";
import { ROW, type CourseKind } from "./course";
import { STARTER } from "./data";
import { Flight, idle, type Controls } from "./flight";
import { World } from "./world";

const SEEDS = [1, 7, 42, 1234, 90210];

/** The way home from a place in the hall of a core that is gone. How often it hits something, and where it gets. */
const home = (w: World, back: number, side: number, yaw: number, seconds: number): { knocks: number; d: number; high: number } => {
  const { course } = w;
  const f = new Flight(w, STARTER);
  const at = course.length - back;
  f.place(new Vector3(course.centre(at) + side, course.floor(at) + 45, -at), yaw, 110);
  f.safe = true;
  const pilot = new Departure();
  let [knocks, last] = [0, -1];
  for (let t = 0; t < seconds && -f.pos.z > -400; t += 1 / 120) {
    w.step(1 / 120, -f.pos.z);
    f.step(1 / 120, pilot.step(1 / 120, f));
    if (f.clearance >= 0 || t - last < 0.3) continue;
    knocks++;
    last = t;
  }
  return { knocks, d: -f.pos.z, high: f.pos.y - course.floor(-f.pos.z) };
};

describe("the way home after the core", () => {
  it.each(["cave", "shaft"] as const)("%s: back out the way it came, for there is a roof, without banging into it", (kind) => {
    const w = new World(5, kind, 0.5);
    w.core.struck(1e9);
    const h = home(w, 420, 0, 0, 36);
    expect(h.d).toBeLessThan(w.course.length - 1800);
    // The last part of it, out of the mouth and into the open.
    const end = home(w, w.course.length - 300, 0, Math.PI, 12);
    expect(end.d).toBeLessThan(-300);
    expect(end.knocks).toBeLessThan(2);
    expect(h.knocks).toBeLessThan(3);
    let all = 0;
    for (const [back, side, yaw] of [[150, 0, 0], [80, 60, 0.8], [-330, 0, 0], [0, -330, -1.5]] as const) all += home(w, back, side, yaw, 14).knocks;
    expect(all).toBeLessThan(4);
  });

  it.each(["canyon", "moon", "ice", "trench"] as CourseKind[])("%s: up and away", (kind) => {
    const w = new World(5, kind, 0.5);
    w.core.struck(1e9);
    for (const [back, side, yaw] of [[150, 0, 0], [420, 0, 0], [0, -330, -1.5]] as const) {
      const h = home(w, back, side, yaw, 14);
      expect(h.knocks).toBeLessThan(3);
      expect(h.high).toBeGreaterThan(w.course.rim(h.d) + 100);
    }
  });

  it("the doors inside the ship open again for it", () => {
    const w = new World(5, "shaft", 0.5);
    let door = w.doorAfter(0, 9000)!;
    for (let d = 0; !door; d += 400) door = w.doorAfter(d, 9000)!;
    for (let t = 0; t < 20; t += 1 / 60) w.step(1 / 60, door.d - 300);
    expect(door.shut).toBe(true);
    w.core.struck(1e9);
    w.step(1 / 60, door.d + 300);
    expect(door.gap).toBe(door.open);
  });
});

describe("canyon", () => {
  it("is the same for the same seed and different for another", () => {
    expect(new Canyon(5).row(200).x).toEqual(new Canyon(5).row(200).x);
    expect(new Canyon(5).row(200).x).not.toEqual(new Canyon(6).row(200).x);
  });

  it("measures 0 on its own rock, and air or rock on the right side of it", () => {
    const c = new Canyon(42);
    const n = new Vector3();
    for (let i = 20; i < 900; i += 37) {
      const row = c.row(i);
      const z = -i * ROW;
      for (let k = 6; k < c.cols - 6; k += 5) expect(Math.abs(c.distance(row.x[k]!, row.y[k]!, z, n))).toBeLessThan(0.01);
      const d = i * ROW;
      expect(c.distance(c.centre(d), c.floor(d) + 40, z, n)).toBeGreaterThan(5);
      expect(c.distance(c.centre(d), c.floor(d) - 20, z, n)).toBeLessThan(-8);
      expect(c.distance(c.centre(d) + 170, c.floor(d) + 30, z, n)).toBeLessThan(-5);
    }
  });

  it("points the way out of the rock", () => {
    const c = new Canyon(7);
    const n = new Vector3();
    const p = new Vector3();
    let wrong = 0;
    for (let d = 300; d < 6000; d += 53) {
      p.set(c.centre(d) + c.halfWidth(d) * 0.8, c.floor(d) + 25, -d);
      const before = c.distance(p.x, p.y, p.z, n);
      p.addScaledVector(n, 1.5);
      if (c.distance(p.x, p.y, p.z, n) < before) wrong++;
    }
    expect(wrong).toBeLessThan(6);
  });

  it("has every kind of stretch and starts calm", () => {
    const kinds = new Set<string>();
    for (const s of SEEDS) for (let k = 0; k < 40; k++) kinds.add(new Canyon(s).segment(k));
    expect([...kinds].sort()).toEqual(["arches", "calm", "cover", "island", "leaners", "slot", "spires", "stacks"]);
    for (const s of SEEDS) expect(new Canyon(s).segment(0)).toBe("calm");
  });

  it.each([0, 1])("always leaves a way through, danger %i", (danger) => {
    const n = new Vector3();
    const p = new Vector3();
    for (const s of SEEDS) {
      const w = new World(s, "canyon", danger);
      for (let d = 100; d < w.course.length - 30; d += 20) {
        let air = -Infinity;
        const half = w.course.halfWidth(d);
        for (let i = -4; i <= 4; i++)
          for (let h = 12; h < 100; h += 11)
            air = Math.max(air, w.distance(p.set(w.course.centre(d) + (i / 4) * half, w.course.floor(d) + h, -d), n));
        expect(air, `seed ${s} at ${d}`).toBeGreaterThan(6);
      }
    }
  });
});

describe("flight", () => {
  const fly = (f: Flight, seconds: number, c = idle()): void => {
    for (let i = 0; i < seconds * 120; i++) f.step(1 / 120, c);
  };

  it.each([1, 7, 42, 90210])("canyon %i can be flown 50 light years from home too", (seed) => {
    const f = new Flight(new World(seed, "canyon", 1), STARTER);
    const pilot = new Autopilot();
    for (let t = 0; f.distance < 6000 && t < 110; t += 1 / 120) {
      f.shield = 1e4;
      f.step(1 / 120, pilot.step(1 / 120, f));
    }
    expect(f.distance).toBeGreaterThanOrEqual(6000);
    expect(f.events.filter((e) => e.type === "hit").length).toBeLessThan(6);
  });

  it.each(SEEDS)("an ordinary pilot can fly canyon %i", (seed) => {
    const f = new Flight(new World(seed), STARTER);
    const pilot = new Autopilot();
    let t = 0;
    while (f.alive && t < 100) {
      f.step(1 / 120, pilot.step(1 / 120, f));
      t += 1 / 120;
    }
    expect(f.distance).toBeGreaterThan(6000);
  });

  it("nose goes where the stick points, also on its side", () => {
    const f = new Flight(new World(1), STARTER);
    fly(f, 0.4, { ...idle(), yaw: 1 });
    expect(f.yaw).toBeLessThan(-0.2);
    const g = new Flight(new World(1), STARTER);
    fly(g, Math.PI / 2 / STARTER.ship.rollRate, { ...idle(), roll: 1 });
    fly(g, 0.3);
    fly(g, 0.4, { ...idle(), pitch: 1 });
    expect(g.yaw).toBeLessThan(-0.2);
    expect(Math.abs(g.pitch)).toBeLessThan(0.15);
  });

  it("holds speed between brake and boost, and boost runs out", () => {
    const { ship } = STARTER;
    const f = new Flight(new World(1), STARTER);
    fly(f, 1.2, { ...idle(), boost: true, pitch: 0.12 });
    expect(f.speed).toBeCloseTo(ship.boost, 0);
    for (let i = 0; i < 360; i++) f.step(1 / 120, { ...idle(), boost: true });
    expect(f.boosting).toBe(false);
  });

  it("keeps the speed at which throttle and brake are let go, also after a boost", () => {
    const { ship } = STARTER;
    const f = new Flight(new World(1), STARTER);
    const home = f.pos.clone();
    const hold = (seconds: number, c: Partial<Controls> = {}): number => {
      for (let i = 0; i < seconds * 120; i++) (f.step(1 / 120, { ...idle(), keeps: true, ...c }), f.pos.copy(home));
      return f.speed;
    };
    expect(hold(1)).toBeCloseTo(ship.cruise, 5);
    const faster = hold(0.5, { throttle: 1 });
    expect(faster).toBeGreaterThan(ship.cruise + 5);
    expect(faster).toBeLessThan(ship.fast);
    expect(hold(5)).toBeCloseTo(faster, 5);
    expect(hold(0.6, { boost: true })).toBeGreaterThan(faster + 20);
    expect(hold(8)).toBeCloseTo(faster, 5);
    const slower = hold(0.8, { brake: 1 });
    expect(slower).toBeLessThan(faster - 20);
    expect(hold(5)).toBeCloseTo(slower, 5);
    // A trigger pressed half way is gentler, and both still end at the limits of the ship.
    expect(hold(0.2, { throttle: 0.5 }) - slower).toBeCloseTo(ship.thrust * 0.1, 1);
    expect(hold(8, { throttle: 0.3 })).toBeCloseTo(ship.fast, 5);
    expect(hold(8, { brake: 1 })).toBeCloseTo(ship.slow, 5);
    // A lever that stands in the middle means cruise, as for the other pilots.
    expect(hold(8, { keeps: false })).toBeCloseTo(ship.cruise, 5);
  });

  /** Aims at the wall at an angle and returns what the first hit did. */
  const ram = (angle: number): Flight => {
    const f = new Flight(new World(1), STARTER);
    f.yaw = -angle;
    for (let i = 0; i < 2400 && !f.events.some((e) => e.type === "hit"); i++) f.step(1 / 120, idle());
    return f;
  };

  it("scraping the wall costs most of the shield, a head-on hit nearly the ship", () => {
    const graze = ram(0.2);
    const head = ram(Math.PI / 2);
    expect(graze.shield).toBeGreaterThan(0);
    expect(graze.shield).toBeLessThan(60);
    expect(head.shield).toBe(0);
    expect(head.hull).toBeLessThan(STARTER.ship.hull / 2);
    expect(graze.hull).toBe(STARTER.ship.hull);
    // Thrown back into the canyon.
    expect(graze.vel.dot(graze.clearNormal)).toBeGreaterThan(0);
  });

  it("the shield waits, then charges", () => {
    const f = new Flight(new World(1), STARTER);
    f.shield = 40;
    f.calm = 0;
    const p = f.pos.clone();
    for (let i = 0; i < 120 * 3; i++) (f.step(1 / 120, idle()), f.pos.copy(p));
    expect(f.shield).toBe(40);
    for (let i = 0; i < 120 * 6; i++) (f.step(1 / 120, idle()), f.pos.copy(p));
    expect(f.shield).toBe(100);
  });

  it("without a shield the hull takes it, and then it is over", () => {
    const f = new Flight(new World(1), STARTER);
    f.shield = 0;
    // Back into the wall again and again, before the shield has time to charge.
    for (let i = 0; i < 20 && f.alive; i++) {
      f.yaw = -Math.PI / 2;
      fly(f, 1);
    }
    expect(f.alive).toBe(false);
    expect(f.events.at(-1)?.type).toBe("crash");
  });

  it("laser bolts fly to the nose mark and stop at the rock", () => {
    const f = new Flight(new World(1), STARTER);
    f.yaw = -Math.PI / 2;
    f.step(1 / 120, { ...idle(), fire: true });
    expect(f.guns.bolts).toHaveLength(1);
    let hit: Vector3 | undefined;
    for (let i = 0; i < 120 && !hit; i++) {
      f.step(1 / 120, idle());
      for (const e of f.events) if (e.type === "impact") hit = e.point;
    }
    expect(hit).toBeDefined();
    expect(Math.abs(f.world.distance(hit!, new Vector3()))).toBeLessThan(0.5);
    expect(f.guns.bolts).toHaveLength(0);
  });

  it("the laser overheats, rests, and fires again", () => {
    const f = new Flight(new World(1), STARTER);
    f.safe = true;
    const shots = (seconds: number): number => {
      f.events.length = 0;
      fly(f, seconds, { ...idle(), fire: true });
      return f.events.filter((e) => e.type === "shot").length;
    };
    expect(shots(1)).toBeGreaterThan(7);
    fly(f, 5, { ...idle(), fire: true });
    expect(f.events.some((e) => e.type === "overheat")).toBe(true);
    f.guns.heat = 1;
    f.guns.jammed = true;
    expect(shots(1)).toBe(0);
    expect(shots(3)).toBeGreaterThan(0);
  });
});

import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { SEGMENT } from "./course";
import { BOOSTERS, ENGINES, outfit, SHIELDS, SHIPS, STARTER, WEAPONS } from "./data";
import { Flight, idle } from "./flight";
import { clamp, wrap } from "./noise";
import { Battery } from "./turrets";
import type { Tunnel } from "./tunnel";
import { World } from "./world";

const DT = 1 / 120;
const SEEDS = [1, 2, 3, 7, 12, 42, 1234, 90210];
const worlds = SEEDS.map((s) => new World(s));
const n = new Vector3();

/** Those along the way, without the two at the core. */
const along = (w: World): Tunnel[] => w.tunnels.filter((t) => !t.home);

/** Flies along the middle of a tunnel, from before it to after it, or the other way. */
const through = (w: World, t: Tunnel, loadout = STARTER, back = false): Flight => {
  const f = new Flight(w, loadout);
  const points = back ? [...t.points].reverse() : t.points;
  const end = points.at(-1)!;
  const start = points[0]!;
  const way = new Vector3().subVectors(points[3]!, start);
  f.place(start, Math.atan2(-way.x, -way.z), loadout.ship.cruise * 0.85);
  const to = new Vector3();
  const out = new Vector3().subVectors(end, points.at(-3)!).normalize();
  let i = 0;
  for (let s = 0; s < 14 && (i < points.length - 5 || to.subVectors(f.pos, end).dot(out) < 0); s += DT) {
    while (i < points.length - 1 && points[i]!.distanceTo(f.pos) < 42) i++;
    to.copy(points[i]!);
    // Past the last point, straight on.
    if (i === points.length - 1) to.addScaledVector(out, 60);
    to.sub(f.pos);
    const yaw = clamp(-wrap(Math.atan2(-to.x, -to.z) - f.yaw) * 4, -1, 1);
    const pitch = clamp((Math.atan2(to.y, Math.hypot(to.x, to.z)) - f.pitch) * 4, -1, 1);
    f.step(DT, { ...idle(), yaw, pitch, brake: 0.5 });
    w.watch(f.pos);
  }
  return f;
};

describe("tunnels", () => {
  it("every canyon has some, and they lie apart", () => {
    for (const w of worlds) {
      expect(along(w).length, `seed ${w.seed}`).toBeGreaterThanOrEqual(1);
      along(w).slice(1).forEach((t, i) => expect(t.from).toBeGreaterThan(along(w)[i]!.to));
      for (const t of along(w)) expect(t.to).toBeLessThan((w.course.last - 1) * SEGMENT);
    }
    // Where much of the way has a roof there may be only one, but that is rare.
    expect(worlds.filter((w) => along(w).length < 2).length).toBeLessThan(worlds.length / 3);
    expect(along(new World(1, "trench"))).toEqual([]);
  });

  it("start and end in the canyon, and run through solid rock in between", () => {
    for (const w of worlds)
      for (const t of along(w)) {
        for (const p of [t.points[0]!, t.points.at(-1)!]) expect(w.course.distance(p.x, p.y, p.z, n)).toBeGreaterThan(10);
        const mid = t.points[Math.floor(t.points.length / 2)]!;
        expect(w.course.distance(mid.x, mid.y, mid.z, n)).toBeLessThan(-20);
        expect(w.distance(mid, n)).toBeGreaterThan(8);
        expect(w.distance(mid.clone().add(new Vector3(0, 24, 0)), n)).toBeLessThan(0);
        expect(w.within(mid)).toBe(t);
        expect(w.above(mid)).toBeGreaterThan(9);
        // The guns outside do not see anybody in here.
        expect(w.course.outside(mid.x, mid.y, -mid.z)).toBe(false);
      }
  });

  it("are caves with rough walls, and what is drawn is what is hit", () => {
    const u = new Vector3();
    const p = new Vector3();
    for (const w of [new World(1), new World(7, "ice"), new World(3, "cave")])
      for (const t of w.tunnels) {
        const wide: number[] = [];
        t.points.forEach((q, i) => {
          const [a, b] = [t.points[i - 1], t.points[i + 1]];
          if (!a || !b) return;
          u.subVectors(b, a).normalize();
          const across = new Vector3(-u.z, 0, u.x).normalize();
          const up = new Vector3().crossVectors(across, u);
          for (let s = 0; s < 12; s++) {
            const g = (s / 12) * Math.PI * 2;
            u.set(0, 0, 0).addScaledVector(across, Math.cos(g)).addScaledVector(up, Math.sin(g));
            const far = t.wall(q, t.radii[i]!, u);
            wide.push(far / t.radii[i]!);
            p.copy(q).addScaledVector(u, far);
            expect(Math.abs(t.air(p.x, p.y, p.z, n))).toBeLessThan(1.6);
          }
        });
        expect(Math.min(...wide)).toBeGreaterThan(0.6);
        expect(Math.max(...wide) - Math.min(...wide)).toBeGreaterThan(0.35);
        // Things hang from the roof, and leave the middle free.
        expect(t.rocks.length).toBeGreaterThan(12);
        for (const q of t.points) expect(t.rock(q.x, q.y, q.z, n)).toBeGreaterThan(9);
      }
    // The giant ship has none: its tunnels are built.
    for (const t of new World(1, "trench").tunnels) expect([t.raw, t.rocks.length]).toEqual([undefined, 0]);
  });

  it.each([STARTER, outfit(SHIPS.condor, SHIELDS.obsidian, WEAPONS.anvil, ENGINES.ember, BOOSTERS.flint)])("$ship.name fits through all of them", (loadout) => {
    for (const seed of SEEDS) {
      const w = new World(seed);
      for (const t of along(w)) {
        const f = through(w, t, loadout);
        const where = `seed ${seed} stretch ${t.k}`;
        expect(-f.pos.z, where).toBeGreaterThan(t.to - 2);
        expect(f.events.filter((e) => e.type === "hit").length, where).toBe(0);
        expect(w.course.distance(f.pos.x, f.pos.y, f.pos.z, n), where).toBeGreaterThan(5);
        expect(w.events.filter((e) => e.type === "tunnelPassed" && e.tunnel === t), where).toHaveLength(1);
      }
    }
  });

  it.each(["canyon", "moon", "ice", "cave", "trench", "shaft"] as const)("%s: two at the core lead out and back in, facing it, whichever way they are flown", (kind) => {
    for (const seed of SEEDS)
      for (const loadout of [STARTER, outfit(SHIPS.condor, SHIELDS.obsidian, WEAPONS.anvil, ENGINES.ember, BOOSTERS.flint)])
        for (const back of [false, true]) {
          const w = new World(seed, kind);
          const { core, course } = w;
          const loops = w.tunnels.filter((t) => t.home);
          expect(loops.map((t) => t.side)).toEqual([-1, 1]);
          for (const t of loops) {
            const where = `seed ${seed} side ${t.side} back ${back} ${loadout.ship.name}`;
            // Open at both ends, rock all round in between, and a wall between the two mouths.
            for (const p of [t.points[0]!, t.points.at(-1)!]) expect(course.distance(p.x, p.y, p.z, n), where).toBeGreaterThan(12);
            const mid = t.points[Math.floor(t.points.length / 2)]!;
            for (const y of [-18, 0, 18]) expect(course.distance(mid.x, mid.y + y, mid.z, n), where).toBeLessThan(0);
            expect(course.outside(mid.x, mid.y, -mid.z)).toBe(false);
            expect(w.distance(new Vector3(core.pos.x + t.side * 520, core.foot + 36, core.pos.z), n), where).toBeLessThan(-5);

            const f = through(w, t, loadout, back);
            expect(f.events.filter((e) => e.type === "hit"), where).toEqual([]);
            const at = new Vector3().subVectors(core.pos, f.pos);
            expect(at.length(), where).toBeLessThan(430);
            expect(at.setY(0).angleTo(new Vector3(f.vel.x, 0, f.vel.z)), where).toBeLessThan(0.35);
            expect(w.events.filter((e) => e.type === "tunnelPassed" && e.tunnel === t), where).toHaveLength(1);
            // Straight on through the ring, and past the core.
            for (let s = 0; s < 3; s += DT) f.step(DT, { ...idle(), pitch: clamp(-f.pitch * 3, -1, 1) });
            expect(f.events.filter((e) => e.type === "hit"), where).toEqual([]);
          }
        }
  });

  it("are not paid for by flying into one and back out, or past them", () => {
    const w = new World(1);
    for (let d = 0; d < w.course.length; d += 3) w.watch(new Vector3(w.course.centre(d), w.course.floor(d) + 40, -d));
    for (const t of w.tunnels) for (const p of [...t.points.slice(0, 22), ...t.points.slice(0, 22).reverse()]) w.watch(p);
    expect(w.events.filter((e) => e.type === "tunnelPassed")).toEqual([]);
    expect(w.events.filter((e) => e.type === "tunnelAhead")).toHaveLength(w.tunnels.length);
  });
});

describe("cannons in the canyon", () => {
  it("stand on the ledges, free to shoot, and not at the start or before the core", () => {
    for (const w of worlds) {
      let count = 0;
      for (let k = 0; k < w.course.last; k++) {
        const { mounts } = w.partsIn(k);
        if (k < 2 || k === w.course.last - 1) expect(mounts).toEqual([]);
        count += mounts.length;
        for (const m of mounts) {
          expect(Math.abs(w.distance(new Vector3(m.x, m.y, m.z), n))).toBeLessThan(3);
          expect(w.distance(new Vector3(m.x, m.y + 3.4, m.z), n)).toBeGreaterThan(1.5);
        }
      }
      expect(count, `seed ${w.seed}`).toBeGreaterThan(18);
      expect(count).toBeLessThan(60);
    }
  });

  it("shoot at who comes, and one that is shot down stays down", () => {
    const f = new Flight(new World(42), STARTER);
    const b = new Battery(f);
    const first = f.world.partsIn(2).mounts[0]!;
    const d = -first.z - 200;
    for (let t = 0; t < 4; t += DT) {
      f.place(new Vector3(f.world.course.centre(d), f.world.course.floor(d) + 45, -d), 0, 60);
      b.step(DT);
    }
    expect(b.events.filter((e) => e.type === "shot").length).toBeGreaterThan(2);
    const t = b.turrets.find((q) => q.mount === first)!;
    t.struck(99);
    b.step(DT);
    f.place(new Vector3(0, 50, -5000), 0, 60);
    b.step(DT);
    f.place(new Vector3(f.world.course.centre(d), f.world.course.floor(d) + 45, -d), 0, 60);
    b.step(DT);
    expect(b.turrets.find((q) => q.mount.x === first.x && q.mount.z === first.z)!.alive).toBe(false);
    expect(b.downs).toBe(1);
  });
});

describe("the wrong way", () => {
  it("is noticed after a turn, and forgotten when the ship turns back", () => {
    const f = new Flight(new World(42), STARTER);
    f.step(DT, idle());
    expect(f.astray).toBe(0);
    const at = (yaw: number, d = 700): void => {
      f.place(new Vector3(f.world.course.centre(d), f.world.course.floor(d) + 50, -d), yaw, 100);
      f.distance = d;
      for (let i = 0; i < 60; i++) f.step(DT, idle());
    };
    at(Math.PI);
    expect(f.astray).toBeGreaterThan(0.4);
    at(0);
    expect(f.astray).toBe(0);
    // Around the core everybody has to turn.
    at(Math.PI, f.world.course.length - 200);
    expect(f.astray).toBe(0);
  });
});

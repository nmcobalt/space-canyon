import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { Autopilot } from "./autopilot";
import { DECOYS, ENGINES, BOOSTERS, MISSILES, outfit, SHIELDS, SHIPS, WEAPONS, type DecoySpec } from "./data";
import { Flight, idle } from "./flight";
import { Hunt } from "./hunt";
import { Missiles } from "./missiles";
import { Rwr } from "./rwr";
import { Cordon } from "./cordon";
import { Battery } from "./turrets";
import { World } from "./world";

const DT = 1 / 120;
const ship = (seed: number, decoy: DecoySpec = DECOYS.tinder, danger = 0): Flight => new Flight(new World(seed, "canyon", danger), outfit(SHIPS.kestrel, SHIELDS.basic, WEAPONS.pulse, ENGINES.ember, BOOSTERS.flint, {}, decoy));

/** One missile from behind at a ship that flies its way. What became of it, and whether it hit. */
const shot = (seed: number, spec: number, decoy: DecoySpec | undefined, d = 700): { hit: boolean; fooled: boolean; used: number } => {
  const f = ship(seed, decoy);
  const { course } = f.world;
  f.place(new Vector3(course.centre(d), course.floor(d) + 45, -d), Math.atan(-course.slope(d)), 110);
  const pilot = new Autopilot();
  const m = new Missiles(f);
  for (let t = 0; t < 1; t += DT) f.step(DT, pilot.step(DT, f));
  const from = f.pos.clone().addScaledVector(f.vel, -2.2);
  from.y = Math.max(from.y, f.pos.y);
  m.launch(from, f.pos.clone().sub(from), 110, "ship", MISSILES[spec]!);
  const kinds: string[] = [];
  for (let t = 0; t < 10 && m.list.length; t += DT) {
    f.step(DT, { ...pilot.step(DT, f), flare: !!decoy && (m.next?.far ?? 999) < 250 });
    m.step(DT);
    kinds.push(...m.events.splice(0).map((e) => (e.type === "blast" ? e.how : e.type)));
  }
  return { hit: kinds.includes("hit"), fooled: kinds.includes("fooled"), used: f.loadout.decoy.count - f.flares.left };
};
const many = (spec: number, decoy?: DecoySpec): number => {
  const all = Array.from({ length: 20 }, (_, i) => shot(1 + (i % 10), spec, decoy, i < 10 ? 640 : 900));
  return all.filter((r) => r.hit).length / all.length;
};

describe("missiles", { timeout: 40000 }, () => {
  it("hit who does nothing about them, and flares fool them", () => {
    expect(many(0)).toBeGreaterThan(0.6);
    expect(many(2)).toBeGreaterThan(0.6);
    // Even the cheapest flares are good against the simplest missile.
    expect(many(0, DECOYS.tinder)).toBeLessThan(0.3);
  });

  it("of the better kind need better flares", () => {
    const cheap = many(2, DECOYS.tinder);
    expect(cheap).toBeGreaterThan(0.3);
    expect(many(2, DECOYS.phosphor)).toBeLessThan(cheap - 0.25);
  });

  it("can be shot down, and go off at rock", () => {
    const f = ship(1);
    const m = new Missiles(f);
    const at = f.pos.clone().add(new Vector3(0, 0, -300));
    const one = m.launch(at, new Vector3(0, 0, 1), 0, "gun");
    expect(f.guns.targets).toContain(one);
    for (let t = 0; t < 2 && m.list.length; t += DT) {
      f.step(DT, { ...idle(), fire: true });
      m.step(DT);
    }
    expect(m.events.map((e) => (e.type === "blast" ? e.how : e.type))).toEqual(["launch", "shot"]);
    expect(f.guns.targets).not.toContain(one);
    m.events.length = 0;
    m.launch(f.pos.clone().add(new Vector3(0, 0, -150)), new Vector3(0, -1, 0), 0, "gun").blind = true;
    for (let t = 0; t < 3 && m.list.length; t += DT) m.step(DT);
    expect(m.events.at(-1)).toMatchObject({ type: "blast", how: "rock" });
  });

  it("leave a ship alone that is home, and are never too many at once", () => {
    const f = ship(1);
    const m = new Missiles(f);
    expect(m.most).toBe(1);
    expect(new Missiles(ship(1, DECOYS.tinder, 1)).most).toBe(3);
    m.launch(f.pos.clone().add(new Vector3(0, 5, 200)), new Vector3(0, 0, -1), 100, "ship");
    f.safe = true;
    for (let t = 0; t < 8 && m.list.length; t += DT) {
      f.step(DT, idle());
      m.step(DT);
    }
    expect(f.shield).toBe(100);
  });

  it("come from launchers on the way and from enemy ships, with a warning first", () => {
    let [ground, air, aimed] = [0, 0, 0];
    for (const seed of [1, 3]) {
      const f = ship(seed);
      const [h, b, c, m, r, pilot] = [new Hunt(f), new Battery(f), new Cordon(f), new Missiles(f), new Rwr(f), new Autopilot()];
      let glowing = false;
      for (let t = 0; t < 60; t += DT) {
        f.world.step(DT, -f.pos.z);
        f.step(DT, pilot.step(DT, f));
        f.shield = 100;
        h.step(DT);
        b.step(DT, h.about ? 1 : 2);
        m.step(DT, h, b);
        r.step(DT, h, b, c, m);
        expect(m.list.filter((q) => q.homing).length).toBeLessThanOrEqual(m.most);
        for (const e of m.events.splice(0)) {
          if (e.type !== "launch") continue;
          if (e.by === "gun") {
            ground++;
            if (glowing) aimed++;
          } else air++;
        }
        glowing = b.turrets.some((q) => q.mount.rocket && q.charge > 0.9);
        const next = m.next;
        if (next && next.missile.age > 0.2 && next.far < 800) expect([...r.contacts.values()].some((q) => q.kind === "missile" && q.threat === 3 && q.pos.equals(next.missile.pos))).toBe(true);
      }
    }
    expect(ground).toBeGreaterThan(1);
    expect(aimed).toBe(ground);
    expect(air).toBeGreaterThan(1);
  });
});

describe("flares", () => {
  it("come many a second for as long as the button is held, and the first ones last long", () => {
    const f = ship(1);
    for (let t = 0; t < 2; t += DT) f.step(DT, { ...idle(), flare: true });
    expect(f.loadout.decoy.count - f.flares.left).toBeGreaterThanOrEqual(12);
    expect(f.flares.burning.length).toBeGreaterThan(8);
    expect(f.flares.left / f.loadout.decoy.rate).toBeGreaterThan(15);
    // One press, one flare.
    const one = ship(1);
    for (let i = 0; i < 60; i++) one.step(DT, { ...idle(), flare: i < 6 });
    expect(one.flares.left).toBe(one.loadout.decoy.count - 1);
  });

  it("run out, and that is told, but not all the time", () => {
    const f = ship(1);
    f.flares.left = 2;
    for (let t = 0; t < 2; t += DT) f.step(DT, { ...idle(), flare: true });
    expect(f.events.filter((e) => e.type === "flare")).toHaveLength(2);
    expect(f.events.filter((e) => e.type === "noFlares").length).toBeGreaterThan(0);
    expect(f.events.filter((e) => e.type === "noFlares").length).toBeLessThan(4);
  });
});

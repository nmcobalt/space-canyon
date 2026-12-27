import { describe, expect, it } from "vitest";
import { Canyon } from "./canyon";
import { CATALOGUE } from "./garage";
import { between, kindOf, SOL, SYSTEMS, Voyage, sunsOf } from "./galaxy";
import { ENGINES } from "./data";

const find = (name: string) => SYSTEMS.find((s) => s.name === name)!;
const RANGE = ENGINES.ember.range;

describe("the stars", () => {
  it("are the real ones, where they really are", () => {
    expect(SYSTEMS.length).toBeGreaterThan(800);
    expect(new Set(SYSTEMS.map((s) => s.name)).size).toBe(SYSTEMS.length);
    expect(SOL.name).toBe("Sol");
    for (const [name, far, star] of [["Proxima Centauri", 4.25, "M"], ["Alpha Centauri", 4.37, "G"], ["Barnard's Star", 5.96, "M"], ["Sirius", 8.6, "A"], ["Epsilon Eridani", 10.5, "K"], ["Tau Ceti", 11.9, "G"], ["Vega", 25, "A"], ["Fomalhaut", 25.1, "A"], ["TRAPPIST-1", 40.7, "M"], ["Arcturus", 36.7, "K"]] as const) {
      const s = find(name);
      expect(s, name).toBeDefined();
      expect(Math.abs(s.far - far), name).toBeLessThan(0.35);
      expect(s.star, name).toBe(star);
    }
    expect([kindOf(find("Arcturus")), kindOf(find("Capella")), kindOf(find("Struve 2398")), kindOf(SOL)]).toEqual(["Orange giant", "Yellow giant", "Red dwarf", "Yellow star"]);
    for (const s of SYSTEMS) {
      expect(s.far).toBeLessThanOrEqual(50.01);
      expect(Number.isFinite(s.x + s.y + s.z + s.light)).toBe(true);
    }
    // Sirius and Alpha Centauri have stars that go round them.
    expect(find("Sirius").count).toBe(2);
    expect(between(find("Alpha Centauri"), find("Proxima Centauri"))).toBeLessThan(0.4);
  });

  it("have the planets that are known", () => {
    expect(find("TRAPPIST-1").planets).toHaveLength(7);
    expect(find("Proxima Centauri").planets.map((p) => p.name)).toContain("Proxima Cen b");
    expect(SOL.planets).toHaveLength(8);
  });

  it("pay more and are harder the farther out they are, and some have a giant ship", () => {
    expect([SOL.pay, SOL.danger, SOL.ship]).toEqual([1, 0, true]);
    expect(find("TRAPPIST-1").pay).toBeGreaterThan(1.7);
    const ships = SYSTEMS.filter((s) => s.ship).length / SYSTEMS.length;
    expect(ships).toBeGreaterThan(0.35);
    expect(ships).toBeLessThan(0.5);
    const [near, out] = [new Canyon(7, 0), new Canyon(7, 1)];
    expect(out.difficulty(1500)).toBeGreaterThan(near.difficulty(1500) + 0.2);
    expect(out.difficulty(99999)).toBe(1);
  });
});

describe("a voyage", () => {
  it("goes by jumps that the engine can make", () => {
    const v = new Voyage();
    const to = find("Tau Ceti");
    const route = v.route(to, RANGE)!;
    expect(route.stops.at(-1)).toBe(to);
    let at = SOL;
    let sum = 0;
    for (const s of route.stops) {
      expect(between(at, s)).toBeLessThanOrEqual(RANGE);
      sum += between(at, s);
      at = s;
    }
    expect(route.length).toBeCloseTo(sum);
    expect(v.route(SOL, RANGE)).toBeUndefined();
    // Straight there with a better engine.
    expect(v.route(to, 15)!.stops).toEqual([to]);
  });

  it("opens the first stars to every engine, and all of them to the best", () => {
    const v = new Voyage();
    const reach = (range: number): number => SYSTEMS.filter((s) => v.route(s, range)).length;
    const all = CATALOGUE.engine.map((e) => reach(e.range));
    expect(Math.min(...all)).toBeGreaterThan(700);
    expect(reach(ENGINES.ember.range)).toBeLessThan(SYSTEMS.length * 0.9);
    // The neighbours are not a voyage round the galaxy away.
    const close = SYSTEMS.filter((s) => s !== SOL && s.far < 13);
    expect(close.filter((s) => (v.route(s, RANGE)?.length ?? 1e9) < s.far * 1.6).length).toBeGreaterThan(close.length * 0.75);
    expect(reach(ENGINES.forge.range)).toBe(SYSTEMS.length - 1);
  });

  it("costs credits, and nothing happens without them", () => {
    const v = new Voyage();
    const to = find("Barnard's Star");
    const purse = { credits: 50 };
    expect(v.go(to, RANGE, purse)).toBeUndefined();
    expect([v.at, purse.credits]).toEqual([SOL, 50]);
    purse.credits = 500;
    const route = v.go(to, RANGE, purse)!;
    expect(purse.credits).toBe(500 - route.price);
    expect(route.price).toBe(90);
    expect(v.at).toBe(to);
    // And back.
    expect(v.route(SOL, RANGE)!.price).toBe(90);
  });

  it("is remembered, and nonsense is not", () => {
    const v = new Voyage();
    v.go(find("Alpha Centauri"), RANGE, { credits: 999 });
    const w = Voyage.load(v.save());
    expect(w.at).toBe(v.at);
    expect([...w.seen]).toEqual([...v.seen]);
    for (const bad of [null, "", "{", "7", "[]", '{"at":"Tatooine","seen":["Hoth",3,null]}', '{"seen":5}']) {
      const x = Voyage.load(bad);
      expect(x.at).toBe(SOL);
      expect(x.seen.size).toBe(1);
    }
  });
});

describe("suns", () => {
  it("one for a star alone, two for a double one, and the second never hotter", () => {
    const heat = "OBAFGKML";
    for (const s of SYSTEMS) {
      const suns = sunsOf(s);
      expect(suns, s.name).toHaveLength(Math.min(s.count, 2));
      expect(suns[0]).toBe(s.star);
      if (suns[1] && suns[1] !== "D" && s.star !== "D") expect(heat.indexOf(suns[1]), s.name).toBeGreaterThanOrEqual(heat.indexOf(s.star));
    }
  });

  it("knows the famous ones", () => {
    const at = (name: string): readonly string[] => sunsOf(SYSTEMS.find((s) => s.name === name)!);
    expect(at("Alpha Centauri")).toEqual(["G", "K"]);
    expect(at("Sirius")).toEqual(["A", "D"]);
  });
});

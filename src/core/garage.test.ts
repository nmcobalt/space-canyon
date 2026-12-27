import { describe, expect, it } from "vitest";
import { Autopilot } from "./autopilot";
import type { CourseKind } from "./course";
import { BOOSTERS, DECOYS, ENGINES, MOST, outfit, SHIELDS, SHIPS, STARTER, UNITS, weight, WEAPONS, type Loadout, type Rack } from "./data";
import { Flight } from "./flight";
import { CATALOGUE, Garage, MODULES, statsOf, type Kind } from "./garage";
import { bounty, payForKm } from "./pay";
import { World } from "./world";

const rich = (credits = 1e6): Garage => {
  const g = new Garage();
  g.credits = credits;
  return g;
};

describe("garage", () => {
  it("starts with the starter ship and nothing to spend", () => {
    const g = new Garage();
    expect(g.loadout()).toEqual(STARTER);
    expect(g.credits).toBe(0);
    expect(g.state("shield", SHIELDS.quick)).toBe("short");
    expect(g.take("shield", SHIELDS.quick)).toBeUndefined();
    expect(g.loadout()).toEqual(STARTER);
  });

  it("buys once, then only fits", () => {
    const g = rich(5000);
    expect(g.take("shield", SHIELDS.basalt)).toBe("bought");
    expect(g.credits).toBe(5000 - SHIELDS.basalt.price);
    expect(g.loadout().shield).toEqual(SHIELDS.basalt);
    expect(g.take("shield", SHIELDS.basic)).toBe("fitted");
    expect(g.take("shield", SHIELDS.basalt)).toBe("fitted");
    expect(g.take("shield", SHIELDS.basalt)).toBeUndefined();
    expect(g.credits).toBe(5000 - SHIELDS.basalt.price);
  });

  it("does not sell what does not go into the ship", () => {
    const g = rich();
    expect(g.state("weapon", WEAPONS.anvil)).toBe("big");
    expect(g.take("weapon", WEAPONS.anvil)).toBeUndefined();
    expect(g.credits).toBe(1e6);
  });

  it("a new ship takes over the parts that go in, and every ship remembers its own", () => {
    const g = rich();
    g.take("shield", SHIELDS.basalt);
    g.take("booster", BOOSTERS.flare);
    g.take("ship", SHIPS.wren);
    expect(g.loadout().shield).toEqual(SHIELDS.basic);
    expect(g.fitted("booster")).toBe(BOOSTERS.flare);
    g.take("engine", ENGINES.kilnVane);
    g.take("ship", SHIPS.kestrel);
    expect(g.loadout().shield).toEqual(SHIELDS.basalt);
    expect(g.fitted("engine")).toBe(ENGINES.ember);
    g.take("ship", SHIPS.wren);
    expect(g.fitted("engine")).toBe(ENGINES.kilnVane);
  });

  it("looking at something changes nothing", () => {
    const g = rich();
    const before = g.save();
    expect(g.loadout("ship", SHIPS.condor).ship.name).toBe("Condor");
    expect(g.loadout("shield", SHIELDS.basalt).shield).toEqual(SHIELDS.basalt);
    expect(g.save()).toBe(before);
  });

  it("comes back as it was saved, and survives a broken save", () => {
    const g = rich();
    g.take("ship", SHIPS.heron);
    g.take("engine", ENGINES.forge);
    g.take("weapon", WEAPONS.storm);
    const back = Garage.load(g.save());
    expect(back.save()).toBe(g.save());
    expect(back.loadout()).toEqual(g.loadout());
    for (const bad of [null, "", "{", "7", "[]", '{"credits":"lots","owned":[1,"ship:moon"],"ship":"heron","fits":{"kestrel":5}}'])
      expect(Garage.load(bad).loadout(), String(bad)).toEqual(STARTER);
    // Nobody gets a part into a ship by editing the save if it is not theirs or does not go in.
    const cheat = Garage.load('{"credits":-5,"owned":["weapon:anvil"],"ship":"kestrel","fits":{"kestrel":{"weapon":"anvil","shield":"basalt"}}}');
    expect(cheat.loadout()).toEqual(STARTER);
    expect(cheat.credits).toBe(0);
  });
});

describe("modules", () => {
  it("one ship becomes a wall, a gunship or a racer, but not all three", () => {
    const build = (...want: (keyof typeof UNITS)[]): Loadout => {
      const g = rich();
      for (const id of want) while (g.add(UNITS[id]));
      expect(weight(g.loadout())).toBeLessThanOrEqual(g.ship.load);
      return g.loadout();
    };
    const wall = build("cluster");
    const guns = build("coil", "radiator");
    const racer = build("turbine", "vane");
    expect(wall.shield.capacity).toBeGreaterThanOrEqual(STARTER.shield.capacity * 2);
    expect(wall.weapon).toEqual(STARTER.weapon);
    expect(guns.weapon.damage).toBeCloseTo(STARTER.weapon.damage * 1.5);
    expect(guns.shield).toEqual(STARTER.shield);
    expect(racer.ship.cruise).toBeGreaterThan(STARTER.ship.cruise * 1.1);
    // The tonnes are felt.
    expect(wall.agility).toBeLessThan(0.8);
    // First come, first served: what is full of shield takes no guns.
    expect(build("cluster", "coil").weapon).toEqual(STARTER.weapon);
  });

  it("are bought one by one, and stay in store when they come out", () => {
    const g = rich(2000);
    expect(g.add(UNITS.cluster)).toBe("bought");
    expect(g.add(UNITS.cluster)).toBe("bought");
    expect(g.unitState(UNITS.cluster)).toBe("short");
    expect(g.add(UNITS.cluster)).toBeUndefined();
    expect(g.credits).toBe(200);
    expect(g.drop(UNITS.cluster)).toBe(true);
    expect(g.loadout().shield.capacity).toBe(125);
    expect(g.stocked(UNITS.cluster)).toBe(2);
    expect(g.add(UNITS.cluster)).toBe("fitted");
    expect(g.credits).toBe(200);
    expect(g.drop(UNITS.coil)).toBe(false);
  });

  it("no more than five of one kind, and no part that makes the ship too heavy", () => {
    const g = rich();
    while (g.add(UNITS.vane));
    expect(g.count(UNITS.vane)).toBe(MOST);
    expect(g.unitState(UNITS.vane)).toBe("full");
    while (g.add(UNITS.cluster));
    expect(g.unitState(UNITS.cluster)).toBe("heavy");
    expect(g.state("shield", SHIELDS.basalt)).toBe("heavy");
    expect(g.take("shield", SHIELDS.basalt)).toBeUndefined();
    g.drop(UNITS.cluster);
    g.drop(UNITS.cluster);
    expect(g.take("shield", SHIELDS.basalt)).toBe("bought");
  });

  it("every ship can carry its heaviest parts and still has room for modules", () => {
    for (const s of CATALOGUE.ship) {
      const top = <K extends "shield" | "engine" | "booster" | "weapon">(kind: K): number => Math.max(...CATALOGUE[kind].filter((p) => p.size <= s.slots[kind]).map((p) => p.mass));
      expect(s.load - top("shield") - top("engine") - top("booster") - top("weapon"), s.name).toBeGreaterThanOrEqual(1.5);
    }
  });

  it("every one of them does something, and boost stays the fastest way", () => {
    for (const unit of MODULES) expect(outfit(SHIPS.kestrel, SHIELDS.basic, WEAPONS.pulse, ENGINES.ember, BOOSTERS.flint, { [unit.id]: 1 } as Rack), unit.name).not.toEqual(STARTER);
    for (const s of CATALOGUE.ship) {
      const { ship } = outfit(s, SHIELDS.basic, WEAPONS.pulse, s.slots.engine > 2 ? ENGINES.forge : ENGINES.kiln, BOOSTERS.flint, { turbine: MOST });
      expect(ship.boost, s.name).toBeGreaterThan(ship.fast);
    }
  });

  it("move to a new ship as far as it can carry them, and come back as they were saved", () => {
    const g = rich();
    g.take("ship", SHIPS.condor);
    while (g.add(UNITS.cluster));
    while (g.add(UNITS.plate));
    const full = g.loadout();
    g.take("ship", SHIPS.wren);
    expect(weight(g.loadout())).toBeLessThanOrEqual(SHIPS.wren.load);
    expect(g.count(UNITS.cluster)).toBeGreaterThan(0);
    g.take("ship", SHIPS.condor);
    expect(g.loadout()).toEqual(full);
    const back = Garage.load(g.save());
    expect(JSON.parse(back.save())).toEqual(JSON.parse(g.save()));
    expect(back.loadout()).toEqual(full);
  });

  it("nobody carries what is not theirs, or too much of it, by editing the save", () => {
    const g = Garage.load('{"ship":"kestrel","stock":{"cluster":99,"coil":1,"moon":3},"racks":{"kestrel":{"cluster":99,"coil":4,"plate":2,"vane":"x"},"condor":{"cluster":5}}}');
    expect(g.stocked(UNITS.cluster)).toBe(MOST);
    expect(g.count(UNITS.coil)).toBeLessThanOrEqual(1);
    expect(g.count(UNITS.plate)).toBe(0);
    expect(weight(g.loadout())).toBeLessThanOrEqual(SHIPS.kestrel.load);
    for (const bad of ['{"stock":7,"racks":[]}', '{"stock":{"cluster":-3},"racks":{"kestrel":null}}']) expect(Garage.load(bad).loadout()).toEqual(STARTER);
  });
});

describe("catalogue", () => {
  it("is sorted by price, starts free, and has no two of the same name", () => {
    for (const [kind, list] of Object.entries(CATALOGUE)) {
      expect(list[0]!.price, kind).toBe(0);
      const prices = list.map((i) => i.price);
      expect(prices, kind).toEqual([...prices].sort((a, b) => a - b));
      expect(new Set(list.map((i) => i.name)).size).toBe(list.length);
    }
  });

  it("every part goes into some ship, and nothing for sale is worse in every way than what is free", () => {
    for (const kind of ["shield", "engine", "booster", "weapon", "decoy"] as const)
      for (const part of CATALOGUE[kind]) expect(CATALOGUE.ship.some((s) => s.slots[kind] >= part.size), part.name).toBe(true);
    const g = new Garage();
    const base = statsOf(g.loadout());
    for (const kind of Object.keys(CATALOGUE) as Kind[])
      for (const item of CATALOGUE[kind].slice(1)) {
        const now = statsOf(g.loadout(kind, item));
        expect(now.some((s, i) => (s.less ? s.value < base[i]!.value : s.value > base[i]!.value) && Math.abs(s.value - base[i]!.value) > 0.01), item.name).toBe(true);
        for (const s of now) expect(s.part, `${item.name} ${s.name}`).toBeGreaterThan(0);
      }
  });

  it("flares are bought and carried like any other part, and a game saved before there were any still loads", () => {
    const old = Garage.load('{"credits":9000,"owned":["ship:kestrel","shield:basic"],"ship":"kestrel","fits":{"kestrel":{"shield":"basic","engine":"ember","booster":"flint","weapon":"pulse"}}}');
    expect(old.loadout().decoy).toEqual(DECOYS.tinder);
    expect(old.take("decoy", DECOYS.phosphor)).toBe("bought");
    expect(old.credits).toBe(9000 - DECOYS.phosphor.price);
    expect(old.state("decoy", DECOYS.mirage)).toBe("big");
    old.add(UNITS.magazine);
    expect(old.loadout().decoy.count).toBe(Math.round(DECOYS.phosphor.count * 1.25));
    expect(Garage.load(old.save()).loadout()).toEqual(old.loadout());
    // Without more in every way being the dearest: some have many, some have good ones.
    expect(DECOYS.crate.count).toBeGreaterThan(DECOYS.mirage.count);
  });

  it("the farther, the more", () => {
    expect(payForKm(5)).toBeGreaterThan(payForKm(1));
    const down = { by: "rock", led: true, nth: 0 } as const;
    expect(bounty(down)).toBe(2 * bounty({ ...down, by: "bolt" }));
    expect(bounty({ ...down, led: false })).toBeLessThan(bounty({ ...down, by: "bolt" }));
    expect(bounty({ ...down, nth: 4 })).toBeGreaterThan(bounty(down));
  });
});

describe("every ship can be flown", () => {
  const best = { kestrel: [ENGINES.emberVane, BOOSTERS.flare], wren: [ENGINES.kiln, BOOSTERS.flare], heron: [ENGINES.forge, BOOSTERS.nova], condor: [ENGINES.forge, BOOSTERS.flare] } as const;
  const cases = (["canyon", "moon", "ice", "cave", "trench", "shaft"] as CourseKind[]).flatMap((kind) => CATALOGUE.ship.flatMap((s) => [false, true].map((full) => [s.id as keyof typeof SHIPS, kind, full] as const)));
  it.each(cases)("%s down the %s, best parts: %s", (id, kind, full) => {
    const [engine, booster] = full ? best[id] : [ENGINES.ember, BOOSTERS.flint];
    const f = new Flight(new World(42, kind), outfit(SHIPS[id], SHIELDS.basic, WEAPONS.pulse, engine, booster));
    const pilot = new Autopilot();
    // Not whether the autopilot lives, but whether the ship fits through: a knock or two is the pilot's fault.
    for (let t = 0; t < 50 && f.distance < 4000; t += 1 / 120) {
      f.shield = 1e4;
      f.world.step(1 / 120, -f.pos.z);
      f.step(1 / 120, pilot.step(1 / 120, f));
    }
    expect(f.distance).toBeGreaterThanOrEqual(4000);
    expect(f.events.filter((e) => e.type === "hit").length).toBeLessThan(4);
  });
});

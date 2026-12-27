import { describe, expect, it } from "vitest";
import { KINDS, onShip } from "./course";
import { SOL, SYSTEMS, Voyage } from "./galaxy";
import { homeOf, worldFor, worldNamed, worldsOf } from "./worlds";

const find = (name: string) => SYSTEMS.find((s) => s.name === name)!;

describe("the places at a star", () => {
  it("offer every course at every star, and the giant ship only where there is one", () => {
    for (const s of SYSTEMS)
      for (const kind of KINDS) {
        const w = worldFor(s, kind);
        if (onShip(kind) && !s.ship) expect(w, `${s.name} ${kind}`).toBeUndefined();
        else expect(w?.courses, `${s.name} ${kind}`).toContain(kind);
      }
  });

  it("have names of their own, and always come out the same", () => {
    for (const s of SYSTEMS) {
      const all = worldsOf(s);
      expect(new Set(all.map((w) => w.name)).size, s.name).toBe(all.length);
      expect(all.length, s.name).toBeLessThan(15);
      expect(worldsOf(s)).toBe(all);
      expect(homeOf(s).courses).toContain("canyon");
    }
  });

  it("keep all planets that are known, and say which are made up", () => {
    for (const s of SYSTEMS) if (s !== SOL) expect(worldsOf(s).filter((w) => w.real).map((w) => w.name).sort(), s.name).toEqual(s.planets.map((p) => p.name).sort());
    for (const p of SOL.planets) expect(worldNamed(SOL, p.name), p.name).toMatchObject({ size: p.size, heat: p.heat, real: true });
  });

  it("are what their size and warmth say", () => {
    for (const s of SYSTEMS)
      for (const w of worldsOf(s)) {
        if (!w.ground) continue;
        if (w.size >= 2.2) expect([w.ground, w.courses.length], w.name).toEqual(["gas", 0]);
        else if (w.size) expect(w.ground, w.name).not.toBe("gas");
        if (w.ground === "moon") expect(w.air, w.name).toBe("None");
        else expect(w.air, w.name).not.toBe("None");
        if (w.air === "Breathable") expect(w.heat > 230 && w.heat < 315, `${w.name} ${w.heat}`).toBe(true);
        if (w.around) expect(worldNamed(s, w.around), w.name).toBeDefined();
      }
  });

  it("are right at home", () => {
    expect(homeOf(SOL).name).toBe("Mars");
    expect(["canyon", "moon", "ice", "cave", "trench"].map((k) => worldFor(SOL, k as "canyon")!.name)).toEqual(["Mars", "The Moon", "Europa", "Mars", "Giant ship"]);
    // Where one is already comes first.
    expect(worldFor(SOL, "canyon", worldNamed(SOL, "Venus"))!.name).toBe("Venus");
    expect(worldsOf(SOL).filter((w) => w.courses.length).map((w) => w.name)).toEqual(["Mercury", "Venus", "Earth", "The Moon", "Mars", "Europa", "Giant ship"]);
    expect(worldNamed(SOL, "Saturn")!.rings).toBe(true);
  });
});

describe("a voyage", () => {
  it("remembers the planet, forgets it with the star, and reads what was saved before there were any", () => {
    const v = new Voyage();
    v.world = "Earth";
    expect(Voyage.load(v.save())).toMatchObject({ at: SOL, world: "Earth" });
    v.go(find("Barnard's Star"), 99, { credits: 1e9 });
    expect(v.world).toBe("");
    expect(Voyage.load(JSON.stringify({ at: "Sirius", seen: ["Sol"] }))).toMatchObject({ at: find("Sirius"), world: "" });
  });
});

import { describe, expect, it } from "vitest";
import { Flight, type Craft } from "../core/flight";
import { KINDS } from "../core/course";
import { Garage } from "../core/garage";
import { World } from "../core/world";
import { Scope } from "./scope";

/** Draws a ship's surroundings on paper that only remembers where the pen was. */
const drawn = (f: Craft): { points: number; seen: number; sound: boolean } => {
  let [points, seen, sound] = [0, 0, true];
  const pen = (x: number, y: number): void => {
    points++;
    if (x > 0 && x < 320 && y > 0 && y < 256) seen++;
    if (!Number.isFinite(x + y)) sound = false;
  };
  const g = new Proxy({} as Record<string, unknown>, { get: (o, k: string) => (k === "moveTo" || k === "lineTo" ? pen : (o[k] ?? (() => undefined))) });
  const scope = new Scope(g as unknown as CanvasRenderingContext2D, 160, 128);
  scope.draw(f, "#fff");
  scope.draw(f, "#fff");
  return { points, seen, sound };
};

describe("the middle screen", () => {
  it("draws every kind of way and the inside of a tunnel", () => {
    const loadout = new Garage().loadout();
    for (const kind of KINDS) {
      const world = new World(42, kind);
      const f = new Flight(world, loadout);
      const a = drawn(f);
      expect(a, kind).toMatchObject({ sound: true });
      expect(a.seen, kind).toBeGreaterThan(150);
      const t = world.tunnels[0];
      if (!t) continue;
      f.pos.copy(t.points[t.points.length >> 1]!);
      expect(drawn(f), `${kind}, in a tunnel`).toMatchObject({ sound: true });
    }
  });
});

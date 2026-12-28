import { describe, expect, it } from "vitest";
import { nextSpeed, push, REACH, readSpeed, steer, wheel, type MouseSpeed } from "./mouse";

describe("the mouse as a stick", () => {
  it("stays where it is put, and goes no farther than the rim", () => {
    const a = { x: 0, y: 0 };
    push(a, REACH.normal / 2, 0, "normal");
    expect(a).toEqual({ x: 0.5, y: 0 });
    for (let i = 0; i < 20; i++) push(a, 200, -200, "normal");
    expect(Math.hypot(a.x, a.y)).toBeCloseTo(1);
    expect(a.y).toBeGreaterThan(0);
    // Back from the rim at once, however far the hand has gone past it.
    const { x } = a;
    push(a, -50, 0, "normal");
    expect(a.x).toBeLessThan(x);
  });

  it("does nothing about the middle, little near it, and all at the rim in every direction", () => {
    expect(steer({ x: 0.04, y: -0.04 })).toEqual({ x: 0, y: 0 });
    expect(steer({ x: 0.3, y: 0 }).x).toBeLessThan(0.15);
    for (let t = 0; t < 6; t += 0.5) {
      const s = steer({ x: Math.cos(t), y: Math.sin(t) });
      expect(Math.hypot(s.x, s.y)).toBeCloseTo(1);
    }
  });

  it("does not move when it is off, and goes round its speeds", () => {
    const a = { x: 0, y: 0 };
    push(a, 100, 100, "off");
    expect(a).toEqual({ x: 0, y: 0 });
    let s: MouseSpeed = readSpeed("nonsense");
    expect(s).toBe("normal");
    const all = [1, 2, 3, 4].map(() => (s = nextSpeed(s)));
    expect(new Set(all).size).toBe(4);
    expect(s).toBe("normal");
    expect(readSpeed("off")).toBe("off");
  });

  it("has a wheel for the speed that turns round at once", () => {
    const up = wheel(wheel(0, -100), -100);
    expect(up).toBeCloseTo(0.4);
    expect(wheel(up, 100)).toBeCloseTo(-0.2);
    let much = 0;
    for (let i = 0; i < 30; i++) much = wheel(much, -100);
    expect(much).toBeLessThan(1);
    expect(wheel(0.4, 0)).toBeCloseTo(0);
  });
});

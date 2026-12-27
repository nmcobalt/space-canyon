import { describe, expect, it } from "vitest";
import { REACH, thumb } from "./touch";

describe("the stick on the screen", () => {
  it("does nothing under a thumb that rests, and all it can at its edge", () => {
    expect(thumb(0, 0)).toEqual({ x: 0, y: 0 });
    expect(thumb(REACH * 0.05, 0).x).toBe(0);
    expect(thumb(REACH, 0).x).toBeCloseTo(1);
    expect(thumb(-REACH, 0).x).toBeCloseTo(-1);
    // Up on the screen is up.
    expect(thumb(0, -REACH).y).toBeCloseTo(1);
  });

  it("is fine near its middle, and never more than all, whichever way it leans", () => {
    expect(thumb(REACH / 2, 0).x).toBeLessThan(0.35);
    for (let a = 0; a < 6.3; a += 0.3) {
      const { x, y } = thumb(Math.cos(a) * REACH * 1.6, Math.sin(a) * REACH * 1.6);
      expect(Math.hypot(x, y)).toBeCloseTo(1);
      expect(Math.atan2(-y, x)).toBeCloseTo(Math.atan2(Math.sin(a), Math.cos(a)));
    }
  });
});

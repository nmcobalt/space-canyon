import { Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { STARTER } from "./data";
import { Flight, idle } from "./flight";
import { World } from "./world";

const DT = 1 / 120;
const QUARTER = Math.PI / 2;

describe("roll", () => {
  const world = new World(1);

  /** Flies on the spot, so that no wall gets in the way. */
  const fly = (f: Flight, seconds: number, c = idle(), each = (): void => {}): void => {
    const p = f.pos.clone();
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      f.step(DT, c);
      f.pos.copy(p);
      each();
    }
  };

  /** A ship at rest at this angle, brought there by the pilot. */
  const rolled = (angle: number): Flight => {
    const f = new Flight(world, STARTER);
    fly(f, Math.abs(angle) / STARTER.ship.rollRate, { ...idle(), roll: Math.sign(angle) });
    fly(f, 1);
    return f;
  };

  /** The angle from the picture, not from the state: 0 level, PI / 2 with the right wing down. */
  const seen = (f: Flight): number => {
    const right = new Vector3(1, 0, 0).applyQuaternion(f.quat);
    const top = new Vector3(0, 1, 0).applyQuaternion(f.quat);
    return Math.atan2(-right.y, top.y);
  };

  it.each([1, -1])("goes all the way round, as long as it is held (%i)", (side) => {
    const f = new Flight(world, STARTER);
    let turned = 0;
    let was = seen(f);
    fly(f, 5, { ...idle(), roll: side }, () => {
      const step = seen(f) - was;
      was = seen(f);
      turned += Math.atan2(Math.sin(step), Math.cos(step));
      expect(Math.abs(f.roll)).toBeLessThanOrEqual(Math.PI);
    });
    expect(turned * side).toBeGreaterThan(Math.PI * 6);
  });

  it.each([0.5, QUARTER, 2.6, -QUARTER, -2.6])("stays at %f when let go", (angle) => {
    const f = rolled(angle);
    const before = seen(f);
    expect(Math.abs(before - angle)).toBeLessThan(0.05);
    fly(f, 6);
    expect(seen(f)).toBeCloseTo(before, 4);
  });

  it("is on its side in less than half a second, and a tap is a small step", () => {
    const f = new Flight(world, STARTER);
    let t = 0;
    for (; seen(f) < QUARTER && t < 2; t += DT) f.step(DT, { ...idle(), roll: 1 });
    expect(t).toBeLessThan(0.5);
    expect(Math.abs(seen(rolled(0.2)) - 0.2)).toBeLessThan(0.02);
  });

  it.each([0, QUARTER, Math.PI, -QUARTER, 0.8, 2.4, -2.4, Math.PI * 1.5])("nose goes where the stick points at %f", (angle) => {
    for (const [yaw, pitch] of [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7]] as const) {
      const f = rolled(angle);
      const want = new Vector3(yaw, pitch, 0).normalize().applyQuaternion(f.quat);
      const nose = new Vector3(0, 0, -1).applyQuaternion(f.quat);
      fly(f, 0.15, { ...idle(), yaw, pitch });
      const moved = new Vector3(0, 0, -1).applyQuaternion(f.quat).sub(nose);
      expect(moved.length()).toBeGreaterThan(0.05);
      expect(moved.normalize().dot(want), `stick ${yaw} ${pitch}`).toBeGreaterThan(0.98);
    }
  });

  it("on its right side stick back turns right, upside down it dives", () => {
    const side = rolled(QUARTER);
    fly(side, 0.4, { ...idle(), pitch: 1 });
    expect(side.yaw).toBeLessThan(-0.2);
    const over = rolled(Math.PI);
    fly(over, 0.4, { ...idle(), pitch: 1 });
    expect(over.pitch).toBeLessThan(-0.2);
  });

  it.each([0, Math.PI])("leans the way the stick points at %f, and back", (angle) => {
    const f = rolled(angle);
    fly(f, 0.6, { ...idle(), yaw: 1 });
    expect(f.bank).toBeGreaterThan(0.1);
    expect(f.bank).toBeLessThan(0.35);
    fly(f, 2);
    expect(Math.abs(seen(f))).toBeCloseTo(angle, 1);
  });

  it("the picture never jumps, also where the angle wraps", () => {
    const f = new Flight(world, STARTER);
    const most = STARTER.ship.rollRate * DT * 1.01;
    const half = new Quaternion();
    let wraps = 0;
    let was = f.roll;
    fly(f, 5, { ...idle(), roll: 1 }, () => {
      if (Math.abs(f.roll - was) > Math.PI) wraps++;
      was = f.roll;
      expect(f.wasQuat.angleTo(f.quat)).toBeLessThan(most);
      // Drawn half way between two steps, as the renderer does.
      half.slerpQuaternions(f.wasQuat, f.quat, 0.5);
      expect(half.angleTo(f.quat)).toBeLessThan(most / 2);
    });
    expect(wraps).toBeGreaterThan(2);
  });

  it("a bounce off the rock leaves the roll alone", () => {
    const f = rolled(2);
    const { roll } = f;
    f.yaw = -QUARTER;
    for (let i = 0; i < 600 && !f.events.some((e) => e.type === "hit"); i++) f.step(DT, idle());
    expect(f.events.some((e) => e.type === "hit")).toBe(true);
    expect(f.roll).toBeCloseTo(roll, 5);
  });
});

import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { STARTER } from "./data";
import { ASTRAY, Flight, idle } from "./flight";
import { World } from "./world";

const DT = 1 / 120;

/** Flies with nothing around it, stick held, for as long as `on` says. */
const hold = (f: Flight, c: Partial<ReturnType<typeof idle>>, on: (t: number) => boolean): number => {
  const p = f.pos.clone();
  let t = 0;
  for (; t < 30 && on(t); t += DT) {
    f.step(DT, { ...idle(), ...c });
    f.pos.copy(p);
  }
  return t;
};
const nose = (f: Flight): Vector3 => new Vector3(0, 0, -1).applyQuaternion(f.quat);
const top = (f: Flight): Vector3 => new Vector3(0, 1, 0).applyQuaternion(f.quat);

describe("loop", () => {
  const world = new World(1);

  it.each([1, -1])("goes all the way over and comes out as it went in (%i)", (pitch) => {
    const f = new Flight(world, STARTER);
    let turned = 0;
    let upsideDown = false;
    const was = nose(f);
    const t = hold(f, { pitch }, () => {
      const now = nose(f);
      const step = now.angleTo(was);
      // No jump anywhere, also not where it points straight up.
      expect(step).toBeLessThan(0.02);
      turned += step;
      was.copy(now);
      if (top(f).y < -0.99) upsideDown = true;
      expect(Math.abs(now.x)).toBeLessThan(0.01);
      return turned < Math.PI * 2;
    });
    expect(upsideDown).toBe(true);
    expect(t).toBeLessThan(6);
    expect(nose(f).z).toBeLessThan(-0.99);
    expect(top(f).y).toBeGreaterThan(0.99);
  });

  it("fits between the walls when it is flown slowly, and touches nothing", () => {
    const f = new Flight(world, STARTER);
    for (let t = 0; t < 1.2; t += DT) f.step(DT, { ...idle(), brake: 1 });
    let turned = 0;
    let highest = 0;
    let astray = 0;
    const was = nose(f);
    for (let t = 0; t < 12 && turned < Math.PI * 2; t += DT) {
      f.step(DT, { ...idle(), brake: 1, pitch: 1 });
      turned += nose(f).angleTo(was);
      was.copy(nose(f));
      highest = Math.max(highest, f.pos.y - world.course.floor(-f.pos.z));
      astray = Math.max(astray, f.astray);
    }
    expect(turned).toBeGreaterThan(Math.PI * 2 - 0.05);
    expect(f.events.filter((e) => e.type === "hit")).toHaveLength(0);
    expect(highest).toBeLessThan(world.course.rim(100));
    // And nobody is told that they fly the wrong way.
    expect(astray).toBeLessThan(ASTRAY);
  });

  it("with the stick to the side it turns on, whatever the nose points at", () => {
    for (const pitch of [0.6, 1.2, 1.55]) {
      const f = new Flight(world, STARTER);
      hold(f, { pitch: 1 }, () => Math.asin(nose(f).y) < pitch);
      hold(f, {}, (t) => t < 1);
      const want = new Vector3(1, 0, 0).applyQuaternion(f.quat);
      const from = nose(f);
      hold(f, { yaw: 1 }, (t) => t < 0.15);
      expect(nose(f).sub(from).normalize().dot(want)).toBeGreaterThan(0.97);
    }
  });

  it("a level turn with the nose up leaves the horizon level", () => {
    const f = new Flight(world, STARTER);
    hold(f, { pitch: 1 }, () => f.pitch < 0.5);
    hold(f, { yaw: 1 }, (t) => t < 2);
    hold(f, {}, (t) => t < 1);
    expect(Math.abs(f.roll)).toBeLessThan(0.06);
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";
import { asks, follow, level, Tilt, turned, upOf } from "./tilt";

const DEG = Math.PI / 180;

describe("a phone that is turned", () => {
  it("is level when it is held level, on either side and leaning back", () => {
    for (const gamma of [-90, -60, -35]) expect(turned(...upOf(0, gamma), 90).by).toBeCloseTo(0);
    for (const gamma of [90, 60, 35]) expect(turned(...upOf(0, gamma), 270).by).toBeCloseTo(0);
    expect(turned(...upOf(90, 0), 0).by).toBeCloseTo(0);
  });

  it("knows right from left", () => {
    // Upright at first, then its top goes to the right: on to the side where that is the bottom of the picture.
    expect(turned(...upOf(60, 90), 0).by).toBeCloseTo(30 * DEG);
    expect(turned(...upOf(60, -90), 0).by).toBeCloseTo(-30 * DEG);
    // On its side with the top to the left, turned to the right: the top comes up.
    expect(turned(...upOf(20, -90), 90).by).toBeCloseTo(20 * DEG);
    expect(turned(...upOf(20, 90), 270).by).toBeCloseTo(-20 * DEG);
  });

  it("does not count when it lies flat", () => {
    expect(turned(...upOf(3, -4), 90).sure).toBe(0);
    expect(turned(...upOf(0, -40), 90).sure).toBe(1);
  });

  it("brings the ship to its angle and holds it there", () => {
    let roll = -1;
    for (let t = 0; t < 3; t += 1 / 60) roll += (follow(0.5, 1, { roll, pitch: 0 }) * 4) / 60;
    expect(roll).toBeCloseTo(0.5, 1);
    // Turned right round, the ship does not go over with it.
    expect(follow(3, 1, { roll: 1.3, pitch: 0 })).toBeLessThan(0);
    expect(follow(0.5, 1, { roll: 0, pitch: 1.4 })).toBeCloseTo(0);
  });
});

describe("what it asks for", () => {
  it("is nothing near the middle, and all there is when it is turned far", () => {
    expect(asks(0.03, 0.6)).toBeCloseTo(0);
    expect(asks(0.2, 0.6)).toBeGreaterThan(0.1);
    expect(asks(0.2, 0.6)).toBeLessThan(0.33);
    expect(asks(-0.9, 0.6)).toBe(-1);
  });

  it("is a turn along the horizon, however the ship is rolled", () => {
    expect(level(1, 0, 0)).toEqual({ yaw: 1, pitch: 0 });
    // Rolled right by a quarter, what is right for the pilot is where the roof points.
    expect(level(1, 0, Math.PI / 2).pitch).toBeCloseTo(1);
    expect(level(1, 0, Math.PI / 2).yaw).toBeCloseTo(0);
  });
});

describe("the phone as the stick", () => {
  let now = 0;
  const phone = (kept: Record<string, string> = { steer: "motion" }): Tilt => {
    vi.stubGlobal("localStorage", { getItem: (k: string) => kept[k] ?? null, setItem: (k: string, v: string) => (kept[k] = v) });
    vi.stubGlobal("screen", { orientation: { angle: 90 } });
    vi.stubGlobal("window", Object.assign(new EventTarget(), { DeviceOrientationEvent: class {} }));
    vi.stubGlobal("DeviceOrientationEvent", class {});
    vi.spyOn(performance, "now").mockImplementation(() => now);
    const t = new Tilt();
    t.wake();
    t.centre();
    now += 1000;
    return t;
  };
  const say = (type: string, what: object): void => void window.dispatchEvent(Object.assign(new Event(type), what));
  const hold = (beta: number, gamma: number): void => {
    for (let i = 0; i < 40; i++) say("deviceorientation", { beta, gamma });
  };
  const still = { roll: 0, pitch: 0 };
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("does nothing until the pilot wants it", () => {
    const t = phone({});
    hold(30, -60);
    expect(t.on).toBe(false);
    expect(t.fly(still)).toEqual({ yaw: 0, pitch: 0, roll: 0 });
  });

  it("flies straight as it is held at first, then turns and leans with it", () => {
    const t = phone();
    hold(0, -60);
    const { yaw, pitch, roll } = t.fly(still);
    expect(Math.hypot(yaw, pitch, roll)).toBeCloseTo(0);
    hold(20, -65);
    expect(t.fly(still).yaw).toBeGreaterThan(0.2);
    expect(t.fly(still).roll).toBeGreaterThan(0.2);
    hold(-20, -65);
    expect(t.fly(still).yaw).toBeLessThan(-0.2);
    expect(t.fly(still).roll).toBeLessThan(-0.2);
  });

  it("lifts the nose with its top edge towards the pilot, or lowers it if they want that", () => {
    const t = phone();
    hold(0, -60);
    // More upright than before.
    hold(0, -80);
    const up = t.fly(still).pitch;
    expect(up).toBeGreaterThan(0);
    expect(Math.abs(up)).toBeGreaterThan(0.5);
    hold(0, -40);
    expect(Math.sign(t.fly(still).pitch)).toBe(-Math.sign(up));
    t.flip();
    expect(Math.sign(t.fly(still).pitch)).toBe(Math.sign(up));
  });

  it("works by the weight alone, where there is no gyroscope", () => {
    const t = phone();
    say("deviceorientation", { beta: null, gamma: null });
    expect(t.on).toBe(false);
    // On its left side and turned 30 degrees to the right: the same as beta 30, gamma -90.
    for (let i = 0; i < 60; i++) say("devicemotion", { accelerationIncludingGravity: { x: 9.8 * Math.cos(30 * DEG), y: 9.8 * 0.5, z: 0.3 } });
    expect(t.fly(still).roll).toBeGreaterThan(0.5);
    expect(t.fly(still).yaw).toBeGreaterThan(0.5);
  });

  it("listens to the better one, if that speaks", () => {
    const t = phone();
    for (let i = 0; i < 30; i++) {
      say("deviceorientation", { beta: -30, gamma: -90 });
      say("devicemotion", { accelerationIncludingGravity: { x: 8.5, y: 4.9, z: 0 } });
    }
    expect(t.fly(still).roll).toBeLessThan(-0.5);
  });
});

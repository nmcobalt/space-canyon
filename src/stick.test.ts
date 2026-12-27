import { describe, expect, it } from "vitest";
import { axisOf, Capture, centred, curve, deadOf, guess, hatOf, isDown, isStick, named, rollsOf, speedOf, WIDEST, type Device, type Setup } from "./stick";

const make = (id: string, axes: number, buttons = 12, mapping = "") => {
  const d = { id, connected: true, mapping, axes: Array.from({ length: axes }, () => 0), buttons: Array.from({ length: buttons }, () => ({ pressed: false })) };
  return d satisfies Device;
};
/** Holds everything as it is for a while. */
const wait = (c: Capture, all: Device[], seconds = 0.6) => {
  for (let t = 0; t < seconds; t += 1 / 60) {
    const got = c.step(1 / 60, all);
    if (got) return got;
  }
  return undefined;
};

describe("joystick", () => {
  it("knows a stick from a gamepad", () => {
    expect(isStick(make("T.Flight Hotas X (Vendor: 044f Product: b108)", 10))).toBe(true);
    expect(isStick(make("Logitech Extreme 3D (Vendor: 046d Product: c215)", 10))).toBe(true);
    expect(isStick(make("TWCS Throttle", 10))).toBe(true);
    expect(isStick(make("Some thing", 10))).toBe(true);
    expect(isStick(make("Xbox 360 Controller (XInput STANDARD GAMEPAD)", 4, 17, "standard"))).toBe(false);
    expect(isStick(make("USB Gamepad", 10))).toBe(false);
  });

  it("finds each axis the way it was pushed, and not on the way back", () => {
    const d = make("Stick", 7);
    const taken: Setup = {};
    let c = new Capture("turn", taken);
    expect(wait(c, [d])).toBeUndefined();
    d.axes[0] = 0.9;
    expect((taken.turn = wait(c, [d]) as Setup["turn"])).toEqual({ on: "Stick", axis: 0, flip: false });
    c = new Capture("pitch", taken);
    // Still held over, then let go.
    expect(wait(c, [d])).toBeUndefined();
    expect(c.waiting).toBe(true);
    d.axes[0] = 0;
    expect(wait(c, [d])).toBeUndefined();
    expect(c.waiting).toBe(false);
    d.axes[1] = -0.8;
    expect((taken.pitch = wait(c, [d]) as Setup["pitch"])).toEqual({ on: "Stick", axis: 1, flip: true });
    expect(axisOf([d], taken.pitch)).toBeCloseTo(0.8);
  });

  it("takes the lever's forward end, also when it stood there already", () => {
    for (const start of [1, -1]) {
      const [d, t] = [make("Stick", 4), make("Throttle", 4)];
      t.axes[2] = start;
      const c = new Capture("lever", {});
      wait(c, [d, t]);
      const way = start > 0 ? [0.4, -0.2, -0.7, -1] : [-0.5, 0, 0.7, 1, 0.5, 0, -0.6, -1];
      let got;
      for (const v of way) {
        t.axes[2] = v;
        got = c.step(1 / 60, [d, t]) ?? got;
      }
      got = wait(c, [d, t]) ?? got;
      expect(got).toEqual({ on: "Throttle", axis: 2, flip: true });
    }
  });

  it("finds a button, but not one that has a job", () => {
    const d = make("Stick", 4);
    const c = new Capture("boost", { fire: { on: "Stick", button: 0 } });
    wait(c, [d]);
    d.buttons[0]!.pressed = true;
    expect(wait(c, [d])).toBeUndefined();
    d.buttons[4]!.pressed = true;
    expect(wait(c, [d])).toEqual({ on: "Stick", button: 4 });
    expect(isDown([d], { on: "Stick", button: 4 })).toBe(true);
    expect(isDown([], { on: "Stick", button: 4 })).toBe(false);
  });

  it("makes cruise of the middle of the lever, and lets it reach both ends", () => {
    expect(speedOf(0.05)).toEqual({ throttle: 0, brake: 0 });
    expect(speedOf(1).throttle).toBe(1);
    expect(speedOf(-0.97).brake).toBe(1);
    expect(speedOf(-0.97).throttle).toBe(0);
  });

  it("does nothing within the dead zone, begins softly at its edge, and still reaches the end", () => {
    for (const dead of [0, 0.08, 0.2, WIDEST]) {
      for (const way of [1, -1]) {
        expect(curve(way * dead, dead)).toBeCloseTo(0);
        expect(Math.abs(curve(way * (dead + 0.01), dead))).toBeLessThan(0.01);
        expect(Math.sign(curve(way * (dead + 0.01), dead))).toBe(way);
        expect(curve(way, dead)).toBeCloseTo(way);
      }
      expect(speedOf(dead * 0.99, dead)).toEqual({ throttle: 0, brake: 0 });
      expect(speedOf(1, dead).throttle).toBe(1);
      expect(speedOf(-1, dead).brake).toBe(1);
    }
  });

  it("has a dead zone for each axis, and takes nonsense for none set", () => {
    const s: Setup = { dead: { turn: 0.3, pitch: 0, roll: 7, lever: Number.NaN } };
    expect(deadOf(s, "turn")).toBe(0.3);
    expect(deadOf(s, "pitch")).toBe(0);
    expect(deadOf(s, "roll")).toBe(WIDEST);
    expect(deadOf(s, "lever")).toBe(deadOf({}, "lever"));
    expect(deadOf({}, "turn")).toBeGreaterThan(0.05);
  });

  it("takes for the middle where a stick rests, and still reaches both ends", () => {
    // As a real one does: Windows shows its twist at three quarters while nobody touches it.
    const d = make("Generic USB Joystick", 10);
    d.axes[5] = 0.53;
    const old = { on: d.id, axis: 5, flip: false };
    expect(axisOf([d], old)).toBeCloseTo(0.53);
    const roll = centred([d], old);
    const at = (v: number) => ((d.axes[5] = v), axisOf([d], roll));
    expect(at(0.53)).toBe(0);
    expect(at(1)).toBeCloseTo(1);
    expect(at(-1)).toBeCloseTo(-1);
    expect(at(0.7)).toBeGreaterThan(0);
    expect(at(0.3)).toBeLessThan(0);
    expect(axisOf([], roll)).toBe(0);
    d.axes[5] = 0.004;
    expect(centred([d], roll)).toEqual(old);
  });

  it("sets an axis that rests to one side, whichever way there is room, and goes on after it", () => {
    for (const [end, flip] of [[1, false], [-0.6, true]] as const) {
      const d = make("Stick", 10);
      d.axes[5] = 0.53;
      const c = new Capture("roll", {});
      expect(wait(c, [d])).toBeUndefined();
      d.axes[5] = end;
      const roll = wait(c, [d]) as Setup["roll"];
      expect(roll).toEqual({ on: "Stick", axis: 5, flip, mid: 0.53 });
      d.axes[5] = 0.53;
      const next = new Capture("lever", { roll });
      wait(next, [d]);
      expect(next.waiting).toBe(false);
    }
    // Set before there was a middle: it must not wait for ever for hands that are off already.
    const d = make("Stick", 10);
    d.axes[5] = 0.53;
    const c = new Capture("lever", { roll: { on: "Stick", axis: 5, flip: false } });
    wait(c, [d], 2);
    expect(c.waiting).toBe(false);
  });

  it("rolls with the stick and turns with the twist, unless told otherwise or there is no twist", () => {
    const roll = { on: "Stick", axis: 5, flip: false };
    expect(rollsOf({ roll })).toBe(true);
    expect(rollsOf({ roll, turns: true })).toBe(false);
    expect(rollsOf({})).toBe(false);
  });

  it("reads the hat, and nothing else as a hat", () => {
    const d = make("Stick", 10);
    expect(hatOf([d])).toEqual({ x: 0, y: 0 });
    const at = (v: number) => ((d.axes[9] = v), hatOf([d]));
    expect(at(-1)).toEqual({ x: 0, y: 1 });
    expect(at(-0.42857)).toEqual({ x: 1, y: 0 });
    expect(at(0.14286)).toEqual({ x: 0, y: -1 });
    expect(at(0.71429)).toEqual({ x: -1, y: 0 });
    expect(at(1.28571)).toEqual({ x: 0, y: 0 });
  });

  it("guesses something for one device and for two, and tells twins apart", () => {
    const [stick, lever] = [make("T.16000M", 10), make("TWCS Throttle", 10)];
    expect(guess([lever, stick])).toMatchObject({ turn: { on: "T.16000M", axis: 0 }, lever: { on: "TWCS Throttle", axis: 2 } });
    stick.axes[2] = 0;
    expect(guess([stick]).lever).toMatchObject({ on: "T.16000M", axis: 6 });
    expect(guess([])).toEqual({});
    expect(named([stick, stick]).map(([n]) => n)).toEqual(["T.16000M", "T.16000M #2"]);
  });
});

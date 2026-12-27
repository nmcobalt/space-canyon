import { clamp, wrap } from "./core/noise";

/** So far the ship leans with the phone, one to one: then the horizon stays where it is while the phone turns round it. */
const LEAN = 1.2;
/** Turned this far, or leant this far, it steers as hard as it can. */
const HARD = { turn: 0.65, lean: 0.42 };
/** Less than one to one near the middle: small corrections stay small. */
const CURVE = 1.35;
/** So many milliseconds after the flight goes on, the way the phone is held then is straight ahead. */
const SETTLE = 350;
/** Hands are never quite level: so many radians mean nothing. */
const LEVEL = 0.045;
/** Lying nearly flat, a phone cannot tell how it is turned. From here on it counts, and from there on fully. */
const FLAT = [0.2, 0.4] as const;

const RAD = Math.PI / 180;

/** What is up, as the phone sees it: to its right side and to its top. `beta` and `gamma` in degrees, from the sensor. */
export const upOf = (beta: number, gamma: number): [number, number] => [-Math.cos(beta * RAD) * Math.sin(gamma * RAD), Math.sin(beta * RAD)];

/**
 * How far the screen is turned to the right, like a steering wheel, and how sure that is, 0 .. 1.
 * `x` and `y` are what is up, as the phone sees it; `angle` is how the picture stands on it, in degrees.
 */
export const turned = (x: number, y: number, angle: number): { by: number; sure: number } => {
  const [cos, sin] = [Math.cos(angle * RAD), Math.sin(angle * RAD)];
  const [right, up] = [x * cos - y * sin, x * sin + y * cos];
  return { by: Math.atan2(-right, up), sure: clamp((Math.hypot(right, up) - FLAT[0]) / (FLAT[1] - FLAT[0]), 0, 1) };
};

/** The roll that brings a ship to the angle of the phone. With the nose nearly straight up or down there is no such angle. */
export const follow = (by: number, sure: number, ship: { roll: number; pitch: number }): number => {
  const want = clamp(by, -LEAN, LEAN);
  return clamp(wrap(want - ship.roll) * 2.4, -1, 1) * sure * clamp((1.3 - Math.abs(ship.pitch)) / 0.4, 0, 1);
};

/** What a turn or a lean of so many radians asks for, -1 .. 1, if `hard` is all there is. */
export const asks = (by: number, hard: number): number => Math.sign(by) * clamp((Math.abs(by) - LEVEL) / (hard - LEVEL), 0, 1) ** CURVE;

/** Turning and lifting as the pilot means it, with the horizon level, for a ship that is rolled by `roll`. */
export const level = (turn: number, lift: number, roll: number): { yaw: number; pitch: number } => {
  const [cos, sin] = [Math.cos(roll), Math.sin(roll)];
  return { yaw: turn * cos - lift * sin, pitch: turn * sin + lift * cos };
};

type Asks = { requestPermission?: () => Promise<string> };

/** So many milliseconds without a word, and there is no sensor, or the browser keeps it to itself. */
const SILENCE = 2500;

/** Flies the ship by how the phone is held, and by nothing else. Browsers give its sensors only to pages that came over https. */
export class Tilt {
  /** The pilot wants it. */
  wanted = localStorage.getItem("steer") === "motion";
  /** Its top edge towards the pilot lowers the nose. */
  private other = localStorage.getItem("leanBack") === "down";
  /** It says something. */
  works = false;
  private by = 0;
  private sure = 0;
  /** How far it lies on its back: 0 upright, a quarter turn flat on a table. And how far it did when the flight went on. */
  private lies = 0;
  private straight?: number;
  private from = 0;
  private listens = false;
  private since = 0;
  /** The better sensor speaks: the other one is not needed. */
  private fine = false;

  /** An iPhone asks its owner first, and only when a finger has just touched something. */
  wake(): void {
    if (this.listens || !this.wanted || !("DeviceOrientationEvent" in window)) return;
    this.listens = true;
    this.since = performance.now();
    // Some browsers have the question and tell without it: so it listens first, and once more after a yes.
    const listen = (): void => {
      window.removeEventListener("deviceorientation", this.hear);
      window.addEventListener("deviceorientation", this.hear);
      window.removeEventListener("devicemotion", this.feel);
      window.addEventListener("devicemotion", this.feel);
    };
    listen();
    const { requestPermission } = DeviceOrientationEvent as unknown as Asks;
    requestPermission?.call(DeviceOrientationEvent)
      .then((said) => said === "granted" && listen())
      .catch(() => (this.listens = false));
  }

  private hear = (e: DeviceOrientationEvent): void => {
    // A computer sends one event with nothing in it.
    if (e.beta === null || e.gamma === null) return;
    this.fine = true;
    // Hands shake a little.
    this.take(...upOf(e.beta, e.gamma), Math.cos(e.beta * RAD) * Math.cos(e.gamma * RAD), 0.4);
  };

  /** Phones without a gyroscope say nothing above. But all of them feel their weight, and shaking along with it. */
  private feel = (e: DeviceMotionEvent): void => {
    const a = e.accelerationIncludingGravity;
    if (this.fine || !a || a.x === null || a.y === null || a.z === null) return;
    const all = Math.hypot(a.x, a.y, a.z);
    if (all > 1) this.take(a.x / all, a.y / all, a.z / all, 0.18);
  };

  private take(x: number, y: number, z: number, part: number): void {
    this.works = true;
    const { by, sure } = turned(x, y, screen.orientation?.angle ?? 0);
    // Lying flat it says anything: then the last good word stands.
    if (sure > 0) this.by = wrap(this.by + wrap(by - this.by) * part);
    this.sure = sure;
    const lies = Math.atan2(z, Math.hypot(x, y));
    this.lies += (lies - this.lies) * part;
    if (this.straight === undefined && performance.now() > this.from) this.straight = this.lies = lies;
  }

  /** However it is held in a moment, that is straight ahead. */
  centre(): void {
    this.straight = undefined;
    this.from = performance.now() + SETTLE;
  }

  get back(): boolean {
    return !this.other;
  }

  flip(): void {
    this.other = !this.other;
    localStorage.setItem("leanBack", this.other ? "down" : "up");
  }

  /** It was asked, and does not answer. */
  get silent(): boolean {
    return this.wanted && this.listens && !this.works && performance.now() - this.since > SILENCE;
  }

  get on(): boolean {
    return this.works && this.wanted;
  }

  toggle(): void {
    this.wanted = !this.wanted;
    localStorage.setItem("steer", this.wanted ? "motion" : "buttons");
    this.wake();
  }

  /** Turned like a steering wheel the ship leans and flies a curve, leant back or forward the nose goes up or down. */
  fly(ship: { roll: number; pitch: number }): { yaw: number; pitch: number; roll: number } {
    if (!this.on || this.straight === undefined) return { yaw: 0, pitch: 0, roll: 0 };
    const lift = asks(this.lies - this.straight, HARD.lean) * (this.other ? 1 : -1);
    return { ...level(asks(this.by, HARD.turn) * this.sure, lift, ship.roll), roll: follow(this.by, this.sure, ship) };
  }
}

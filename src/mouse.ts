import { clamp } from "./core/noise";
import { curve } from "./stick";

/** How far the mouse goes, in pixels, until the ship turns as hard as it can. */
export const REACH = { calm: 420, normal: 280, quick: 180 } as const;
export type MouseSpeed = keyof typeof REACH | "off";
const SPEEDS: readonly MouseSpeed[] = ["normal", "quick", "calm", "off"];

/** What was saved, or the usual. */
export const readSpeed = (saved: string | null): MouseSpeed => SPEEDS.find((s) => s === saved) ?? "normal";
/** The one after it, round and round. */
export const nextSpeed = (s: MouseSpeed): MouseSpeed => SPEEDS[(SPEEDS.indexOf(s) + 1) % SPEEDS.length]!;

/** Where the mouse has been pushed, as a stick that stays where it is put: right and forward, at most 1 from the middle. */
export type Aim = { x: number; y: number };

/** About the middle nothing happens, so that it is easy to fly straight on. */
const DEAD = 0.07;
/** Some browsers tell of a leap now and then that no hand has made. */
const LEAP = 400;

export const push = (a: Aim, dx: number, dy: number, speed: MouseSpeed): void => {
  if (speed === "off") return;
  const x = a.x + clamp(dx, -LEAP, LEAP) / REACH[speed];
  const y = a.y - clamp(dy, -LEAP, LEAP) / REACH[speed];
  // At the rim it slides along, and comes back at once when the mouse does.
  const k = 1 / Math.max(1, Math.hypot(x, y));
  a.x = x * k;
  a.y = y * k;
};

/** What the ship makes of it: fine about the middle, the same in every direction. */
export const steer = (a: Aim): Aim => {
  const r = Math.hypot(a.x, a.y);
  if (r <= DEAD) return { x: 0, y: 0 };
  const k = curve(Math.min(1, r), DEAD) / r;
  return { x: a.x * k, y: a.y * k };
};

/** Seconds of throttle or brake that a notch of the wheel is worth, and the most that can wait. */
const NOTCH = 0.2;
const MOST = 0.8;
/** `left`: seconds still to come, less than 0 to brake. Turned the other way, the wheel does so at once. */
export const wheel = (left: number, deltaY: number): number => {
  const way = -Math.sign(deltaY);
  return clamp((left * way > 0 ? left : 0) + way * NOTCH, -MOST, MOST);
};

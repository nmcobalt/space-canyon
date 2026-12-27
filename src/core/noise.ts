/** Seeded randomness. Everything in the world comes from these, so a seed always gives the same way. */

export const hash = (seed: number, a: number, b = 0, c = 0): number => {
  let h = (seed ^ Math.imul(a, 0x27d4eb2d) ^ Math.imul(b, 0x165667b1) ^ Math.imul(c, 0x9e3779b1)) | 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
};

/** 0..1 */
export const hash01 = (seed: number, a: number, b = 0, c = 0): number => hash(seed, a, b, c) / 4294967296;

/** A stream of random numbers, 0..1. */
export const rng = (seed: number): (() => number) => {
  let n = 0;
  return () => hash01(seed, ++n, 7919);
};

const fade = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Smooth value noise, -1..1. */
export const noise1 = (seed: number, x: number): number => {
  const i = Math.floor(x);
  return mix(hash01(seed, i), hash01(seed, i + 1), fade(x - i)) * 2 - 1;
};

export const noise2 = (seed: number, x: number, y: number): number => {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const u = fade(x - i);
  const v = fade(y - j);
  return (
    mix(
      mix(hash01(seed, i, j), hash01(seed, i + 1, j), u),
      mix(hash01(seed, i, j + 1), hash01(seed, i + 1, j + 1), u),
      v,
    ) *
      2 -
    1
  );
};

export const noise3 = (seed: number, x: number, y: number, z: number): number => {
  const k = Math.floor(z);
  return mix(noise2(seed + k * 131, x, y), noise2(seed + (k + 1) * 131, x, y), fade(z - k));
};

export const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export const clamp = (x: number, a: number, b: number): number => Math.min(b, Math.max(a, x));
export const lerp = mix;
/** The same angle, between -PI and PI. */
export const wrap = (a: number): number => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
/** Frame-rate independent approach: how much of the way to go in `dt` with time constant `tau`. */
export const ease = (dt: number, tau: number): number => 1 - Math.exp(-dt / tau);

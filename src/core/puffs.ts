import { rng } from "./noise";

/** From this far below the middle height of the clouds up to this far above it, in metres. The clouds here keep to the lower part. */
export const CLOUDS = { below: 700, above: 5200 };
/** All the others end at this part of the way up. */
export const LOW = 0.475;
/** Metres that the clouds drift in a second. */
export const DRIFT = 11;

/** Points along each side of the block. */
export const N = 64;

/** Soft noise that meets itself at the far side of the block. It rises and falls between the corners of its cells, so nobody sees where they are. */
const soft = (seed: number, cells: number): ((x: number, y: number, z: number) => number) => {
  const random = rng(seed);
  const way = new Float32Array(cells ** 3 * 3);
  for (let i = 0; i < way.length; i += 3) {
    const [up, round] = [random() * 2 - 1, random() * Math.PI * 2];
    way.set([Math.sqrt(1 - up * up) * Math.cos(round), Math.sqrt(1 - up * up) * Math.sin(round), up], i);
  }
  const [low, high, past, part] = [new Int32Array(N), new Int32Array(N), new Float32Array(N), new Float32Array(N)];
  for (let i = 0; i < N; i++) {
    const x = (i / N) * cells;
    low[i] = Math.floor(x);
    high[i] = (low[i]! + 1) % cells;
    const f = (past[i] = x - low[i]!);
    part[i] = f * f * f * (f * (f * 6 - 15) + 10);
  }
  const rise = (n: number, x: number, y: number, z: number): number => way[n * 3]! * x + way[n * 3 + 1]! * y + way[n * 3 + 2]! * z;
  const line = (x: number, row: number, y: number, z: number): number => {
    const a = rise(row + low[x]!, past[x]!, y, z);
    return a + (rise(row + high[x]!, past[x]! - 1, y, z) - a) * part[x]!;
  };
  return (x, y, z) => {
    const [z0, z1] = [low[z]! * cells * cells, high[z]! * cells * cells];
    const [y0, y1] = [low[y]! * cells, high[y]! * cells];
    const [v, w] = [past[y]!, past[z]!];
    let a = line(x, z0 + y0, v, w);
    a += (line(x, z0 + y1, v - 1, w) - a) * part[y]!;
    let b = line(x, z1 + y0, v, w - 1);
    b += (line(x, z1 + y1, v - 1, w - 1) - b) * part[y]!;
    return a + (b - a) * part[z]!;
  };
};

/** Round heads close together, 1 in the middle of each. Meets itself too. */
const heads = (seed: number, cells: number): ((x: number, y: number, z: number) => number) => {
  const random = rng(seed);
  const at = Float32Array.from({ length: cells ** 3 * 3 }, random);
  return (x, y, z) => {
    const [px, py, pz] = [(x / N) * cells, (y / N) * cells, (z / N) * cells];
    const [cx, cy, cz] = [Math.floor(px), Math.floor(py), Math.floor(pz)];
    let least = 4;
    for (let k = cz - 1; k <= cz + 1; k++)
      for (let j = cy - 1; j <= cy + 1; j++)
        for (let i = cx - 1; i <= cx + 1; i++) {
          const n = (((k + cells) % cells) * cells * cells + ((j + cells) % cells) * cells + ((i + cells) % cells)) * 3;
          const [dx, dy, dz] = [i + at[n]! - px, j + at[n + 1]! - py, k + at[n + 2]! - pz];
          const d = dx * dx + dy * dy + dz * dz;
          if (d < least) least = d;
        }
    return Math.max(0, 1 - Math.sqrt(least));
  };
};

/** Stretches a channel over all of 0 .. 255. */
const fill = (from: Float32Array, to: Uint8Array, channel: number): void => {
  let [a, b] = [Infinity, -Infinity];
  for (const v of from) {
    if (v < a) a = v;
    if (v > b) b = v;
  }
  for (let i = 0; i < from.length; i++) to[i * 2 + channel] = Math.round(((from[i]! - a) / (b - a)) * 255);
};

let made: Uint8Array | undefined;

/** The block of noise all clouds are cut from: the first of two bytes says where there are any, the second gives them their round heads. */
export const block = (): Uint8Array => {
  if (made) return made;
  const wide = [soft(11, 4), soft(12, 8)];
  const round = [heads(21, 4), heads(22, 8), heads(23, 16)];
  const [r, g] = [new Float32Array(N ** 3), new Float32Array(N ** 3)];
  for (let z = 0, n = 0; z < N; z++)
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++, n++) {
        r[n] = wide[0]!(x, y, z) * 0.64 + wide[1]!(x, y, z) * 0.36;
        g[n] = round[0]!(x, y, z) * 0.6 + round[1]!(x, y, z) * 0.27 + round[2]!(x, y, z) * 0.13;
      }
  made = new Uint8Array(N ** 3 * 2);
  fill(r, made, 0);
  fill(g, made, 1);
  return made;
};

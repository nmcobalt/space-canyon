import { FLOOR, TOP, WALL, type Canyon } from "./canyon";
import { SEGMENT } from "./course";
import { roofOver } from "./lid";
import { hash, lerp, rng } from "./noise";

/** A piece of rock standing in the way: a rounded bar with its own thickness at each end. */
export interface Bar {
  ax: number;
  ay: number;
  az: number;
  ar: number;
  bx: number;
  by: number;
  bz: number;
  br: number;
}

/** Bars joined end to end make one rock: a spire, an arch. */
export type Rock = Bar[];

const chain = (points: [number, number, number, number][]): Rock =>
  points.slice(1).map((b, i) => {
    const a = points[i]!;
    return { ax: a[0], ay: a[1], az: a[2], ar: a[3], bx: b[0], by: b[1], bz: b[2], br: b[3] };
  });

/** The rocks of one stretch. They all stay well inside it, along the way. On an easy one every other is not there. */
export const rocksOf = (canyon: Canyon, k: number): Rock[] => {
  const all = standing(canyon, k);
  // The peaks of an island are one thing, to pass on either side.
  return canyon.easy && canyon.segment(k) !== "island" ? all.filter((_, i) => i % 2 === 0) : all;
};

const standing = (canyon: Canyon, k: number): Rock[] => {
  const kind = canyon.segment(k);
  if (kind === "calm" || kind === "slot") return [];
  const rand = rng(hash(canyon.seed + 60, k));
  const start = k * SEGMENT;
  const hard = canyon.difficulty(start);
  const rocks: Rock[] = [];
  const at = (n: number, of: number): number => start + SEGMENT * lerp(0.2, 0.84, of > 1 ? n / (of - 1) : 0.5);

  if (canyon.material === "cave") return drops(canyon, k);
  if (kind === "cover") {
    // One thing after another under there as well.
    const what = (["spires", "leaners", "arches"] as const)[(k + (canyon.seed % 3)) % 3];
    return drops(canyon, k, what, (d, x) => roofOver(canyon, d, x));
  }
  if (kind === "island") return island(canyon, k);
  if (kind === "stacks") return stacks(canyon, k);

  if (kind === "spires") {
    const count = 3 + Math.floor(hard * 1.5 + rand());
    let side = rand() < 0.5 ? -1 : 1;
    for (let n = 0; n < count; n++) {
      const d = at(n, count);
      const w = canyon.halfWidth(d);
      const x = canyon.centre(d) + side * w * lerp(0.22, 0.52, rand());
      const y = canyon.floor(d);
      const h = lerp(60, 135, rand());
      const r = lerp(6, 9, rand());
      const lean = (rand() - 0.5) * 22;
      rocks.push(
        chain([
          [x, y - 8, -d, r * 1.5],
          [x + lean * 0.3, y + h * 0.35, -d, r],
          [x + lean * 0.7, y + h * 0.75, -d, r * 0.8],
          [x + lean, y + h, -d, r * 0.35],
        ]),
      );
      side = -side;
    }
  } else if (kind === "arches") {
    const count = 2 + Math.floor(hard + rand());
    for (let n = 0; n < count; n++) {
      const d = at(n, count);
      const w = canyon.halfWidth(d) * Math.hypot(1, canyon.slope(d)) + 22;
      const cx = canyon.centre(d);
      const y = canyon.floor(d);
      // Lower arches later on: under them or over them, there is always room.
      const top = lerp(62, 44, hard) + rand() * 22;
      const spring = top * 0.35;
      const r = lerp(6, 9.5, rand());
      const skew = (rand() - 0.5) * 40;
      const points: [number, number, number, number][] = [];
      for (let j = 0; j <= 8; j++) {
        const a = Math.PI * (j / 8);
        const c = -Math.cos(a);
        points.push([cx + c * w, y + spring + Math.sin(a) * (top - spring), -d + c * skew, r * (1 + 0.55 * c * c)]);
      }
      rocks.push(chain(points));
    }
  } else {
    // Slabs that fell across the canyon: pass on the high side.
    const count = 2 + Math.floor(hard * 1.6 + rand());
    let side = rand() < 0.5 ? -1 : 1;
    for (let n = 0; n < count; n++) {
      const d = at(n, count);
      const w = canyon.halfWidth(d) * Math.hypot(1, canyon.slope(d));
      const cx = canyon.centre(d);
      const y = canyon.floor(d);
      const r = lerp(5, 8, rand());
      const high = lerp(70, 115, rand());
      const foot = side * w * lerp(0.05, 0.35, rand());
      const z = (rand() - 0.5) * 30;
      rocks.push(
        chain([
          [cx + foot, y - 8, -d, r * 1.3],
          [cx + lerp(foot, -side * (w + 20), 0.5), y + high * 0.48, -d + z * 0.5, r],
          [cx - side * (w + 26), y + high, -d + z, r * 1.2],
        ]),
      );
      side = -side;
    }
  }
  return rocks;
};

/** One that grows from the floor (`up` 1) or hangs from the roof (-1): thick where it began, and pointed. */
const drip = (x: number, y: number, z: number, up: number, long: number, r: number, lean = 0): Rock =>
  chain([
    [x, y - up * r * 0.8, z, r * 1.7],
    [x + lean * 0.15, y + up * long * 0.22, z, r],
    [x + lean * 0.5, y + up * long * 0.62, z, r * 0.6],
    [x + lean, y + up * long, z, r * 0.16],
  ]);

/** A row of peaks in the middle, so close that they are one thing: an iceberg that ran aground, or what is left of a mountain. */
const island = (canyon: Canyon, k: number): Rock[] => {
  const rand = rng(hash(canyon.seed + 61, k));
  const count = 7;
  const off = (rand() - 0.5) * 14;
  const tall = lerp(85, 135, rand());
  return Array.from({ length: count }, (_, n) => {
    const t = n / (count - 1);
    const d = (k + lerp(0.34, 0.66, t)) * SEGMENT;
    const x = canyon.centre(d) + off + (rand() - 0.5) * 9;
    const y = canyon.floor(d);
    // Low at both ends, and highest somewhere in between.
    const round = Math.sin(Math.PI * lerp(0.14, 0.86, t));
    const r = lerp(8, 19, round) * lerp(0.9, 1.1, rand());
    if (canyon.sealed) {
      // In a cave it holds up the roof.
      const high = canyon.rim(d);
      return chain([[x, y - 8, -d, r * 1.05], [x, y + high * 0.3, -d, r * 0.8], [x, y + high * 0.7, -d, r * 0.8], [x, y + high + 8, -d, r * 1.2]]);
    }
    const h = tall * round * lerp(0.75, 1.1, rand());
    const [lx, lz] = [(rand() - 0.5) * 9, (rand() - 0.5) * 12];
    const flat = canyon.material === "desert";
    return chain([[x, y - 8, -d, r * 1.1], [x + lx * 0.4, y + h * 0.4, -d + lz * 0.4, r * (flat ? 0.95 : 0.85)], [x + lx, y + h, -d + lz, r * (flat ? 0.72 : 0.22)]]);
  });
};

/** Pillars that stand upright, row behind row, with a gap in every row that is never where the last one was. */
const stacks = (canyon: Canyon, k: number): Rock[] => {
  const rand = rng(hash(canyon.seed + 62, k));
  const hard = canyon.difficulty(k * SEGMENT);
  const rocks: Rock[] = [];
  const count = 4 + Math.round(hard);
  let gap = rand() < 0.5 ? -1 : 1;
  for (let n = 0; n < count; n++) {
    const d = (k + lerp(0.2, 0.84, n / (count - 1))) * SEGMENT;
    const w = canyon.halfWidth(d) * Math.hypot(1, canyon.slope(d));
    const cx = canyon.centre(d);
    const y = canyon.floor(d);
    const at = gap * w * lerp(0.08, 0.3, rand());
    for (let i = -2; i <= 2; i++) {
      const off = (i / 2) * w * 0.84 + (rand() - 0.5) * 9;
      const z = -d + (rand() - 0.5) * 16;
      const r = lerp(4.2, 7.4, rand());
      const h = lerp(70, 150, rand());
      if (Math.abs(off - at) < lerp(27, 23, hard) + r) continue;
      const lean = (rand() - 0.5) * 7;
      if (canyon.material === "desert") rocks.push(chain([[cx + off, y - 6, z, r * 1.5], [cx + off, y + h * 0.3, z, r * 0.9], [cx + off + lean * 0.5, y + h * 0.72, z, r * 0.62], [cx + off + lean * 0.6, y + h * 0.78, z, r * 1.35], [cx + off + lean, y + h, z, r * 0.95]]));
      else rocks.push(chain([[cx + off, y - 6, z, r * 1.25], [cx + off + lean * 0.4, y + h * 0.4, z, r], [cx + off + lean, y + h, z, r * 0.8]]));
    }
    gap = -gap;
  }
  return rocks;
};

/** What hangs from the roof of a covered part, in groups. */
const icicles = (canyon: Canyon, k: number): Rock[] => {
  const rand = rng(hash(canyon.seed + 66, k));
  const rocks: Rock[] = [];
  const covers = canyon.covers;
  for (let g = 0; g < 11; g++) {
    const from = (k + rand() * 0.96) * SEGMENT;
    const side = (rand() * 2 - 1) * 0.8;
    const big = lerp(0.7, 1.7, rand());
    for (let n = 2 + Math.floor(rand() * 5); n > 0; n--) {
      const d = from + (rand() - 0.5) * 30;
      // Not in the mouths, where the roof is higher.
      if (!covers.some((c) => d > c.from + 95 && d < c.to - 95)) continue;
      const x = canyon.centre(d) + side * canyon.halfWidth(d) + (rand() - 0.5) * 16;
      const r = big * lerp(0.6, 1.2, rand());
      rocks.push(drip(x, canyon.floor(d) + roofOver(canyon, d, x) + 1.5, -d, -1, r * lerp(5, 11, rand()), r));
    }
  }
  return rocks;
};

/**
 * What water has left standing in the way of a cave, one drop after another. "spires": stalagmites and stalactites by
 * turns, to pass on the other side. "arches": whole rows of them, to pass under or over. "leaners": those that have met
 * and become columns.
 */
const drops = (cave: Canyon, k: number, kind = cave.segment(k), roof = (d: number, _x: number): number => cave.rim(d)): Rock[] => {
  const rand = rng(hash(cave.seed + 60, k));
  const start = k * SEGMENT;
  const hard = cave.difficulty(start);
  const rocks: Rock[] = [];
  const at = (n: number, of: number): number => start + SEGMENT * lerp(0.2, 0.84, of > 1 ? n / (of - 1) : 0.5);
  const place = (d: number) => ({ w: cave.halfWidth(d) * Math.hypot(1, cave.slope(d)), cx: cave.centre(d), fy: cave.floor(d), high: roof(d, cave.centre(d)) });
  let side = rand() < 0.5 ? -1 : 1;
  if (kind === "island") return island(cave, k);

  if (kind === "spires") {
    const count = 3 + Math.floor(hard * 2 + rand());
    for (let n = 0; n < count; n++) {
      const d = at(n, count);
      const { w, cx, fy, high } = place(d);
      const x = cx + side * w * lerp(0.24, 0.55, rand());
      const r = lerp(5, 8, rand());
      if (n % 2) rocks.push(drip(x, fy + high, -d, -1, high * lerp(0.6, 0.78, rand()), r, (rand() - 0.5) * 6));
      else {
        rocks.push(drip(x, fy, -d, 1, high * lerp(0.42, 0.66, rand()), r, (rand() - 0.5) * 8));
        // A small one beside it, on the side of the wall.
        rocks.push(drip(x + side * r * 2.6, fy, -d - 6, 1, high * lerp(0.16, 0.3, rand()), r * 0.6));
      }
      side = -side;
    }
  } else if (kind === "arches") {
    const count = 2 + Math.floor(hard + rand());
    for (let n = 0; n < count; n++) {
      const d = at(n, count);
      const { w, cx, fy, high } = place(d);
      const under = (n + k) % 2 === 0;
      const wide = w + 8;
      const many = 7;
      for (let i = 0; i < many; i++) {
        const x = cx + (((i + 0.5 + (rand() - 0.5) * 0.5) / many) * 2 - 1) * wide;
        const z = -d + (rand() - 0.5) * 26;
        const r = lerp(3.4, 5.6, rand());
        // Lower curtains and higher teeth later on: there is always room below or above them.
        if (under) rocks.push(drip(x, fy + high * (1 - 0.1 * Math.abs((x - cx) / wide)), z, -1, high - lerp(46, 34, hard) - rand() * 14, r));
        else rocks.push(drip(x, fy, z, 1, high * lerp(0.26, 0.36, hard) + rand() * 9, r));
      }
    }
  } else {
    const count = 3 + Math.floor(hard + rand());
    for (let n = 0; n < count; n++) {
      const d = at(n, count);
      const { w, cx, fy, high } = place(d);
      const x = cx + side * w * lerp(0.24, 0.52, rand());
      const r = lerp(4, 6, rand());
      const lean = (rand() - 0.5) * 12;
      const waist = lerp(0.4, 0.6, rand());
      rocks.push(
        chain([
          [x, fy - 6, -d, r * 2.3],
          [x + lean * 0.2, fy + high * 0.2, -d, r * 1.05],
          [x + lean * waist, fy + high * waist, -d, r * 0.72],
          [x + lean * 0.85, fy + high * 0.84, -d, r * 1.1],
          [x + lean, fy + high + 6, -d, r * 2.5],
        ]),
      );
      side = -side;
    }
  }
  return rocks;
};

/** The small ones: in groups all over the roof of a cave, and some on its floor. */
const teeth = (cave: Canyon, k: number): Rock[] => {
  if (k < 0) return [];
  const rand = rng(hash(cave.seed + 65, k));
  const rocks: Rock[] = [];
  const slot = cave.segment(k) === "slot";
  const hall = k >= cave.last - 1;
  for (let g = 0; g < 13; g++) {
    const from = (k + rand() * 0.96) * SEGMENT;
    // Around the core they only hang: the ground is needed there.
    const hang = hall || rand() < 0.72;
    const mid = hang ? RIM + 2 + Math.floor(rand() * (TOP - 1)) : FLOOR;
    const side = rand() < 0.5 ? -1 : 1;
    const big = lerp(0.8, hall ? 3 : 1.9, rand());
    for (let n = 2 + Math.floor(rand() * 5); n > 0; n--) {
      const col = hang ? Math.min(FLOOR + WALL + TOP, Math.max(RIM + 1, mid + Math.floor(rand() * 3) - 1)) : mid - Math.floor(rand() * 2);
      const p = cave.perch(from + (rand() - 0.5) * 34, side, col);
      const r = big * lerp(0.6, 1.2, rand());
      const long = r * (hang ? lerp(5, 10, rand()) : lerp(3, 5, rand())) * (slot && !hang ? 0.6 : 1);
      rocks.push(drip(p.x + (rand() - 0.5) * 3, p.y, -p.d, hang ? -1 : 1, long, r));
    }
  }
  return rocks;
};

/** Points of a row between the middle of the floor and the edge above. */
const RIM = FLOOR + WALL;

/**
 * What stands along the edge, up on the plain. In the desert pillars: a foot, a thin neck, and the cap that kept the rain
 * off it. On ice, spikes. On a moon, where nothing wears rock down, only boulders that were thrown there.
 */
export const rimOf = (canyon: Canyon, k: number): Rock[] => {
  if (canyon.material === "cave") return teeth(canyon, k);
  if (canyon.segment(k) === "cover") return icicles(canyon, k);
  const rand = rng(hash(canyon.seed + 65, k));
  const rocks: Rock[] = [];
  const groups = 1 + Math.floor(rand() * 2.6);
  for (let g = 0; g < groups; g++) {
    const side = rand() < 0.5 ? -1 : 1;
    const from = (k + lerp(0.1, 0.8, rand())) * SEGMENT;
    const tall = lerp(16, 40, rand());
    const count = 2 + Math.floor(rand() * 3.4);
    for (let n = 0; n < count; n++) {
      const d = from + n * lerp(9, 20, rand());
      const at = canyon.perch(d, side, RIM + 1 + Math.floor(rand() * 2.99));
      const h = tall * lerp(0.4, 1.1, rand());
      const r = 2.2 + h * lerp(0.06, 0.12, rand());
      // Far enough back that the cap does not hang over the canyon.
      const x = at.x + side * (r * 1.1 + rand() * 6);
      const y = canyon.ground(x, 1e4, -at.d);
      const [lx, lz] = [(rand() - 0.5) * h * 0.16, (rand() - 0.5) * h * 0.16];
      const neck = lerp(0.62, 0.78, rand());
      if (canyon.material !== "desert") {
        const moon = canyon.material === "moon";
        const [size, up] = moon ? [r * lerp(0.9, 1.9, rand()), h * 0.16] : [r * 1.15, h * 0.9];
        // Boulders are wide: they have to stay behind the edge as well.
        const off = moon ? side * size : 0;
        rocks.push(chain([[x + off, y - 4, -at.d, size * (moon ? 0.9 : 1.2)], [x + off + lx * 0.5, y + up * 0.5, -at.d + lz * 0.5, size * (moon ? 1 : 0.75)], [x + off + lx, y + up, -at.d + lz, size * (moon ? 0.8 : 0.15)]]));
        continue;
      }
      rocks.push(
        chain([
          [x, y - 5, -at.d, r * 1.7],
          [x + lx * 0.4, y + h * 0.35, -at.d + lz * 0.4, r],
          [x + lx * 0.8, y + h * neck, -at.d + lz * 0.8, r * 0.62],
          [x + lx * 0.9, y + h * (neck + 0.05), -at.d + lz * 0.9, r * 1.35],
          [x + lx, y + h, -at.d + lz, r * 1.05],
        ]),
      );
    }
  }
  return rocks;
};

export const barDistance = (b: Bar, x: number, y: number, z: number, out: { x: number; y: number; z: number }): number => {
  const ex = b.bx - b.ax;
  const ey = b.by - b.ay;
  const ez = b.bz - b.az;
  let t = ((x - b.ax) * ex + (y - b.ay) * ey + (z - b.az) * ez) / (ex * ex + ey * ey + ez * ez || 1e-6);
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const qx = x - b.ax - ex * t;
  const qy = y - b.ay - ey * t;
  const qz = z - b.az - ez * t;
  const l = Math.hypot(qx, qy, qz) || 1e-6;
  out.x = qx / l;
  out.y = qy / l;
  out.z = qz / l;
  return l - (b.ar + (b.br - b.ar) * t);
};

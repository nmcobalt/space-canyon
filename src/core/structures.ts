import type { Box } from "./boxes";
import { SEGMENT } from "./course";
import { Door } from "./door";
import { hash, lerp, rng } from "./noise";
import { DECK, LEDGES, LEDGE_OUT, type Trench } from "./trench";

/** Where a turret stands: the point its feet are on. */
export interface Mount {
  x: number;
  y: number;
  z: number;
  /** It shoots all around, not only at who is coming. */
  round?: boolean;
  /** Not a gun: it fires missiles. */
  rocket?: boolean;
}

export interface Structures {
  boxes: Box[];
  mounts: Mount[];
  door?: Door;
}

/** How far the frame of a gate rises above the skin: nobody flies over it. */
const FRAME = 34;
const LINTEL = DECK - 14;

/** Everything that stands in one stretch of the trench. The stretches that have any run straight along the ship. */
export const structuresOf = (trench: Trench, k: number): Structures => {
  const kind = trench.kind(k);
  const boxes: Box[] = [];
  const mounts: Mount[] = [];
  if (kind === "run" || kind === "corner") return { boxes, mounts };
  const rand = rng(hash(trench.seed + 70, k));
  const start = k * SEGMENT;
  const hard = trench.difficulty(start);
  const at = (n: number, of: number): number => start + SEGMENT * lerp(0.16, 0.88, of > 1 ? n / (of - 1) : 0.5);
  const few = (n: number): number => (trench.easy ? Math.ceil(n / 2) : n);
  const box = (x: number, y: number, d: number, hx: number, hy: number, hz: number): void => {
    boxes.push({ x, y, z: -d, hx, hy, hz, yaw: 0 });
  };
  /** On a ledge of a wall, on a foot of its own. */
  const onLedge = (d: number, side: number, tier: 0 | 1): void => {
    const x = trench.centre(d) + side * (trench.halfWidth(d) + LEDGE_OUT[tier]);
    box(x, LEDGES[tier] - 3, d, 2.8, 4.2, 2.8);
    mounts.push({ x, y: LEDGES[tier] + 1.2, z: -d });
  };

  if (kind === "bridges") {
    const count = few(3 + Math.floor(hard * 2 + rand()));
    let last = -1;
    for (let n = 0; n < count; n++) {
      const d = at(n, count);
      const x = trench.centre(d);
      const across = trench.halfWidth(d) + 13;
      // Low, middle or high, never the same twice running.
      let level = Math.floor(rand() * 3);
      if (level === last) level = (level + 1) % 3;
      last = level;
      const y = [13, 38, 63][level]! + (rand() - 0.5) * 6;
      const thick = lerp(3, 4.6, rand());
      const deep = lerp(5, 9, rand());
      box(x, y, d, across, thick, deep);
      // Later on a second one leaves only the space between them.
      if (level !== 1 && rand() < hard * 0.8) box(x, level === 0 ? y + 48 : y - 48, d, across, thick, deep);
      // A cabin on top, off the middle.
      if (rand() < 0.6) box(x + (rand() < 0.5 ? -1 : 1) * lerp(12, 22, rand()), y + thick + 2, d, 5, 2.4, deep * 0.7);
      if (level === 0 && rand() < 0.35 + hard * 0.4) mounts.push({ x, y: y + thick, z: -d });
    }
  } else if (kind === "towers") {
    const count = few(3 + Math.floor(hard * 1.5 + rand() * 0.9));
    let side = rand() < 0.5 ? -1 : 1;
    for (let n = 0; n < count; n++) {
      const d = at(n, count);
      const w = trench.halfWidth(d);
      // Under a roof nobody gets over them: they are thinner there, and stand closer to the walls.
      const r = lerp(4.5, 6.5, rand()) * (trench.sealed ? 0.8 : 1);
      const x = trench.centre(d) + side * w * lerp(trench.sealed ? 0.34 : 0.1, trench.sealed ? 0.6 : 0.5, rand());
      const h = lerp(46, 92, rand());
      box(x, h * 0.3, d, r * 1.25, h * 0.3 + 2, r * 1.25);
      box(x, h * 0.75, d, r * 0.85, h * 0.25, r * 0.85);
      // An arm that ties it to the near wall.
      if (rand() < 0.65) box(x + side * w * 0.6, lerp(18, 60, rand()), d, w * 0.6 + 6, 1.9, 2.4);
      if (h < 60 && rand() < 0.3 + hard * 0.5) mounts.push({ x, y: h, z: -d });
      side = -side;
    }
  } else if (kind === "battery") {
    const count = few(4 + Math.floor(hard * 3 + rand()));
    let side = rand() < 0.5 ? -1 : 1;
    for (let n = 0; n < count; n++) {
      onLedge(at(n, count), side, rand() < 0.6 ? 0 : 1);
      side = -side;
    }
    // Something to hide behind.
    const d = start + SEGMENT * 0.5;
    box(trench.centre(d), 38 + (rand() - 0.5) * 30, d + 14, trench.halfWidth(d) + 13, 3, 5);
  } else {
    const d = start + SEGMENT * 0.7;
    const x = trench.centre(d);
    const w = trench.halfWidth(d);
    const out = trench.leash(d) + 30;
    for (const s of [-1, 1]) box(x + (s * (w - 1 + out)) / 2, (DECK + FRAME) / 2 - 2, d, (out - w + 1) / 2, (DECK + FRAME) / 2 + 2, 9);
    box(x, (LINTEL + DECK + FRAME) / 2, d, w, (DECK + FRAME - LINTEL) / 2, 9);
    const seconds = lerp(7.6, 6, hard);
    const door =
      rand() < 0.62
        ? new Door(d, "slide", x, LINTEL / 2, w - 1, LINTEL / 2 + 1, seconds)
        : new Door(d, "jaw", x, 32, LINTEL - 32, w, seconds);
    if (hard > 0.15) for (const s of [-1, 1]) onLedge(d - 60, s, 1);
    return { boxes, mounts, door };
  }
  return { boxes, mounts };
};

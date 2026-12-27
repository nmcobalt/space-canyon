import type { Box } from "./boxes";
import type { Canyon } from "./canyon";
import { SEGMENT } from "./course";
import { hash, lerp, rng } from "./noise";
import { barDistance, rocksOf } from "./obstacles";
import type { Mount } from "./structures";
import type { Tunnel } from "./tunnel";

export type CampPart = "cabin" | "tank" | "crates" | "mast";

/** One thing that people left on a ledge. Its box is what can be hit; the drawing stays inside it. */
export interface CampThing {
  kind: CampPart;
  box: Box;
  /** On which side of the canyon: -1 left, 1 right. */
  side: number;
}

/** Half the size of each. */
const HALF: Record<CampPart, [number, number, number]> = {
  cabin: [2, 1.9, 3.6],
  tank: [1.5, 1.6, 3],
  crates: [1.5, 1.3, 1.8],
  mast: [0.7, 8, 0.7],
};
const LINES: CampPart[][] = [
  ["mast", "cabin", "crates", "tank"],
  ["tank", "tank", "cabin", "mast"],
  ["crates", "cabin", "mast", "cabin", "crates"],
];

/** The camps on the ledges of one stretch: who dug the tunnels lived here. None where it is narrow, and none near a gun. */
export const campOf = (canyon: Canyon, k: number, tunnels: readonly Tunnel[], mounts: readonly Mount[]): CampThing[] => {
  const kind = canyon.segment(k);
  if (k < 0 || k >= canyon.last - 1 || kind === "slot") return [];
  const rand = rng(hash(canyon.seed + 85, k));
  if (rand() > (kind === "calm" ? 0.85 : 0.5)) return [];
  const bars = rocksOf(canyon, k).flat();
  const n = { x: 0, y: 0, z: 0 };
  const side = rand() < 0.5 ? -1 : 1;
  const tier = rand() < 0.65 || kind === "cover" ? 1 : 2;
  const line = LINES[Math.floor(rand() * LINES.length)]!;
  const from = (k + lerp(0.15, 0.75, rand())) * SEGMENT;
  const things: CampThing[] = [];
  let d = from;
  for (const part of line) {
    const [hx, hy, hz] = HALF[part];
    d += hz + 1.5;
    // A little farther on, if the ledge is too narrow here.
    for (let more = 0; more < 4; more++, d += 6) {
      const p = canyon.ledge(d, side, tier);
      const y = p.y + hy - 0.9;
      if (canyon.distance(p.x, y + 1, -p.d, n) < Math.min(hx, 1.2)) continue;
      if (canyon.distance(p.x, y + hy, -p.d, n) < 0.4) continue;
      if (bars.some((b) => barDistance(b, p.x, y, -p.d, n) < 7)) continue;
      if (mounts.some((m) => Math.hypot(m.x - p.x, m.y - p.y, m.z + p.d) < 24)) continue;
      if (tunnels.some((t) => t.near(p.d, 30) && t.air(p.x, p.y, -p.d, n) > -8)) continue;
      things.push({ kind: part, side, box: { x: p.x, y, z: -p.d, hx, hy, hz, yaw: Math.atan2(-canyon.slope(p.d), 1) } });
      d = p.d;
      break;
    }
    d += hz + 1.5;
  }
  return things;
};

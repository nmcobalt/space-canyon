import type { Canyon } from "./canyon";
import { SEGMENT } from "./course";
import { hash, lerp, rng } from "./noise";
import { barDistance, rocksOf } from "./obstacles";
import type { Mount } from "./structures";
import type { Tunnel } from "./tunnel";

/** How many stretches at the start have none. */
const QUIET = 2;

/** The guns on the ledges of a canyon: most where there is nothing else in the way, none in a slot or before the core. */
export const cannonsOf = (canyon: Canyon, k: number, tunnels: readonly Tunnel[]): Mount[] => {
  const kind = canyon.segment(k);
  if (k < QUIET || k >= canyon.last - 1 || kind === "slot") return [];
  const rand = rng(hash(canyon.seed + 75, k));
  const hard = canyon.difficulty(k * SEGMENT);
  const many = Math.floor((kind === "calm" ? 2.3 : 1.2) + hard * 1.6 + rand());
  const count = canyon.easy ? Math.floor(many / 2) : many;
  const bars = rocksOf(canyon, k).flat();
  const n = { x: 0, y: 0, z: 0 };
  const mounts: Mount[] = [];
  let side = rand() < 0.5 ? -1 : 1;
  for (let i = 0; i < count; i++) {
    const at = (k + lerp(0.12, 0.9, count > 1 ? i / (count - 1) : rand())) * SEGMENT;
    const tier = rand() < 0.7 || kind === "cover" ? 1 : 2;
    // A little farther on, if this ledge is too narrow here.
    for (let more = 0; more < 6; more++) {
      const p = canyon.ledge(at + more * 6, side, tier);
      const head = p.y + 3.4;
      if (canyon.distance(p.x, head, -p.d, n) < 2) continue;
      if (canyon.distance(p.x - side * 4, head, 5 - p.d, n) < 1.5) continue;
      if (bars.some((b) => barDistance(b, p.x, head, -p.d, n) < 6)) continue;
      if (tunnels.some((t) => t.near(p.d, 30) && t.air(p.x, p.y, -p.d, n) > -5)) continue;
      mounts.push({ x: p.x, y: p.y, z: -p.d });
      break;
    }
    side = -side;
  }
  return mounts;
};

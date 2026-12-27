import type { Box } from "./boxes";
import { Canyon } from "./canyon";
import type { Course } from "./course";
import { hash01 } from "./noise";
import type { Mount } from "./structures";

/** How many guns wait where the way begins. */
const COUNT = 16;

/** A gun out there, and what it stands on: a block in the ground, or a raft that hangs in the air. */
export interface Post {
  mount: Mount;
  base: Box;
  raft: boolean;
}

/**
 * The guns before the beginning of the way. Nobody is meant to leave by the way they came. In front of a canyon they
 * stand in the plain, on both sides of it; where there is no ground outside they hang in two rings around the hole.
 */
export const gateOf = (course: Course): Post[] =>
  Array.from({ length: COUNT }, (_, i) => {
    const rand = (n: number): number => hash01(course.seed + 95, i, n) - 0.5;
    const side = i % 2 ? 1 : -1;
    const row = i >> 1;
    if (course instanceof Canyon && !course.sealed) {
      const d = -150 - row * 50 + rand(1) * 30;
      const x = course.centre(d) + side * (64 + row * 19 + rand(2) * 26);
      const y = course.ground(x, 1e4, -d);
      return { mount: { x, y: y + 2.2, z: -d }, base: { x, y: y + 0.2, z: -d, hx: 3.4, hy: 2, hz: 3.4, yaw: rand(3) }, raft: false };
    }
    const outer = row % 2;
    const a = ((i + 0.5 + rand(1) * 0.4) / COUNT) * Math.PI * 2;
    const r = outer ? 190 : 105;
    const d = -200 - outer * 110 + rand(2) * 60;
    const [x, y] = [course.centre(0) + Math.cos(a) * r, 45 + Math.sin(a) * r * 0.7];
    return { mount: { x, y: y + 1, z: -d }, base: { x, y, z: -d, hx: 4.6, hy: 1, hz: 4.6, yaw: rand(3) }, raft: true };
  });

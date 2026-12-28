import type { Row } from "./course";
import { lerp } from "./noise";
import { DECK, LEDGES, Trench } from "./trench";

const SIDE = 15;
/** How high the hall around the core is. */
const HALL = 250;

/**
 * The way through the inside of a giant ship: the trench again, but narrower and with a roof. A row goes all the way
 * round, from the middle of the roof down the left wall, over the floor and up the right one to where it began.
 */
export class Shaft extends Trench {
  override readonly sealed = true;

  constructor(seed: number, danger = 0, easy = false) {
    super(seed, danger, SIDE * 2 + 1, easy);
  }

  protected override over(): boolean {
    return false;
  }

  /** Height of the roof. */
  override rim(d = 0): number {
    return lerp(DECK, HALL, this.open01(d));
  }

  /** The roof stops everybody before this does. */
  override ceiling(d = 0): number {
    return this.rim(d) + 20 + 500 * this.bow(d);
  }

  override halfWidth(d: number): number {
    return this.arena(d, lerp(33.5, 28.5, this.difficulty(d)));
  }

  /** Nobody asks for the roof. */
  override ground(px: number, py: number, pz: number): number {
    return super.ground(px, Math.min(py, LEDGES[1] + 6), pz);
  }

  protected override make(d: number): Row {
    const x = new Float32Array(SIDE * 2 + 1);
    const y = new Float32Array(SIDE * 2 + 1);
    const w = this.halfWidth(d);
    const top = this.rim(d);
    const open = this.open01(d);
    for (const side of [-1, 1]) {
      const a = this.bay(d, side, 0);
      const b = this.bay(d, side, 1);
      const profile: [number, number][] = [
        [0, -3],
        [4, -3],
        [5, 0],
        [w - 7, 0],
        [w - 6, 2.5],
        [w + a, 2.5],
        [w + 0.8 + a, LEDGES[0]],
        [w + 6 + b, LEDGES[0]],
        [w + 6.8 + b, LEDGES[1]],
        [w + 11.5, LEDGES[1]],
        // From here it leans in, to the ribs and the flat top of the roof.
        [w + 11, LEDGES[1] + (top - LEDGES[1]) * 0.42],
        [w + 4 - 26 * open, LEDGES[1] + (top - LEDGES[1]) * 0.76],
        [w * lerp(0.76, 0.78, open), top - 3 - 12 * open],
        [w * 0.4, top - 1.5 * open],
        [w * 0.16, top + 1.5],
        [0, top + 1.5],
      ];
      profile.forEach(([off, h], j) => {
        x[SIDE + side * j] = this.line(d, side * off);
        y[SIDE + side * j] = h;
      });
    }
    // At the bow it opens like a horn: that is the front of the ship, with a hole in it.
    const wide = 1 + 22 * this.bow(d) ** 2;
    const [mx, my] = [this.centre(d), 40];
    for (let c = 0; wide > 1 && c < x.length; c++) {
      x[c] = mx + (x[c]! - mx) * wide;
      y[c] = my + (y[c]! - my) * wide;
    }
    return { x, y };
  }
}

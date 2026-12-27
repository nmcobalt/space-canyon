import type { Box } from "./boxes";

/** `slide`: two leaves from the sides, a standing gap. `jaw`: from below and above, a lying one. */
export type DoorKind = "slide" | "jaw";

/** Half the thickness of the leaves. */
const THICK = 4;
/** Half the gap that always stays open. A standing one takes a ship on its side, a lying one a level ship. */
export const SLIT = { slide: 3.6, jaw: 4.4 } as const;

/** A door across the whole trench. It starts to close when the player comes near, and never closes all the way. */
export class Door {
  /** Half the gap now. */
  gap: number;
  closing = false;
  /** The player got through it. */
  passed = false;
  readonly leaves: [Box, Box];

  constructor(
    readonly d: number,
    readonly kind: DoorKind,
    /** Middle of the gap. */
    readonly x: number,
    readonly y: number,
    /** Half the opening when it is open, and half of it the other way. */
    readonly open: number,
    across: number,
    /** Seconds it takes to close. */
    readonly seconds: number,
  ) {
    this.gap = open;
    const leaf = (): Box => {
      const long = open / 2 + 3;
      return kind === "slide"
        ? { x, y, z: -d, hx: long, hy: across, hz: THICK, yaw: 0 }
        : { x, y, z: -d, hx: across, hy: long, hz: THICK, yaw: 0 };
    };
    this.leaves = [leaf(), leaf()];
    this.settle();
  }

  get shut(): boolean {
    return this.gap <= SLIT[this.kind];
  }

  /** Half the gap `t` seconds from now. */
  gapIn(t: number): number {
    const least = SLIT[this.kind];
    return this.closing ? Math.max(least, this.gap - ((this.open - least) / this.seconds) * t) : this.gap;
  }

  step(dt: number): void {
    if (!this.closing || this.shut) return;
    this.gap = this.gapIn(dt);
    this.settle();
  }

  /** Open again, and it stays so. */
  release(): void {
    if (this.gap === this.open && !this.closing) return;
    this.closing = false;
    this.gap = this.open;
    this.settle();
  }

  private settle(): void {
    const [a, b] = this.leaves;
    if (this.kind === "slide") {
      a.x = this.x - this.gap - a.hx;
      b.x = this.x + this.gap + b.hx;
    } else {
      a.y = this.y - this.gap - a.hy;
      b.y = this.y + this.gap + b.hy;
    }
  }
}

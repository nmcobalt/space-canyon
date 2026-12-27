import { clamp } from "./core/noise";
import { curve } from "./stick";

/** How far the thumb goes from the middle to the edge of the stick, in CSS pixels. */
export const REACH = 58;
/** So little is a thumb that rests. */
const DEAD = 0.06;

/** What a thumb means that is so far from the middle of its stick: -1 left .. 1 right, -1 down .. 1 up. */
export const thumb = (dx: number, dy: number): { x: number; y: number } => {
  const far = Math.hypot(dx, dy) / REACH;
  if (!far) return { x: 0, y: 0 };
  // By the distance, not by each way alone: so it is as fine at a slant as it is straight up.
  const strong = curve(clamp(far, 0, 1), DEAD) / far / REACH;
  return { x: dx * strong, y: -dy * strong || 0 };
};

const JOBS = ["fire", "boost", "flare", "faster", "slower", "rollLeft", "rollRight"] as const;
type Job = (typeof JOBS)[number];

/** The controls on the screen: a stick wherever the left thumb comes down, and buttons for the right one. */
export class Touch {
  readonly stick = { x: 0, y: 0 };
  /** Which fingers hold which button. */
  private held = new Map<number, Job>();
  private finger: number | undefined;
  private middle = { x: 0, y: 0 };
  private root = document.getElementById("touch")!;
  private base = document.getElementById("touch-stick")!;
  private pad = document.getElementById("touch-pad")!;

  constructor(pause: () => void) {
    const { root, pad } = this;
    // A long press is no wish for a menu.
    root.addEventListener("contextmenu", (e) => e.preventDefault());
    pad.addEventListener("pointerdown", (e) => {
      if (this.finger !== undefined) return;
      this.finger = e.pointerId;
      pad.setPointerCapture(e.pointerId);
      this.middle = { x: e.clientX, y: e.clientY };
      this.lean(e);
    });
    pad.addEventListener("pointermove", (e) => {
      if (e.pointerId === this.finger) this.lean(e);
    });
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"] as const)
      pad.addEventListener(type, (e) => {
        if (e.pointerId === this.finger) this.let();
      });
    for (const b of root.querySelectorAll<HTMLButtonElement>("button[data-job]")) {
      const job = JOBS.find((j) => j === b.dataset.job)!;
      const up = (e: PointerEvent): void => {
        if (this.held.get(e.pointerId) !== job) return;
        this.held.delete(e.pointerId);
        b.classList.toggle("held", this.has(job) > 0);
      };
      b.addEventListener("pointerdown", (e) => {
        this.held.set(e.pointerId, job);
        b.setPointerCapture(e.pointerId);
        b.classList.add("held");
      });
      for (const type of ["pointerup", "pointercancel", "lostpointercapture"] as const) b.addEventListener(type, up);
    }
    document.getElementById("touch-pause")!.addEventListener("click", pause);
  }

  /** 1 while a finger is on it. */
  has(job: Job): number {
    for (const j of this.held.values()) if (j === job) return 1;
    return 0;
  }

  /** Shows or hides it all. Whatever was held is let go. */
  show(on: boolean): void {
    if (this.root.hidden === !on) return;
    this.root.hidden = !on;
    this.held.clear();
    for (const b of this.root.querySelectorAll(".held")) b.classList.remove("held");
    this.let();
  }

  private let(): void {
    this.finger = undefined;
    this.stick.x = this.stick.y = 0;
    this.base.classList.remove("held");
    this.base.removeAttribute("style");
  }

  private lean(e: PointerEvent): void {
    const { middle, base } = this;
    let [dx, dy] = [e.clientX - middle.x, e.clientY - middle.y];
    const far = Math.hypot(dx, dy);
    // Past the edge the stick comes along, so that the way back counts at once.
    if (far > REACH) {
      const over = 1 - REACH / far;
      middle.x += dx * over;
      middle.y += dy * over;
      [dx, dy] = [dx - dx * over, dy - dy * over];
    }
    Object.assign(this.stick, thumb(dx, dy));
    base.classList.add("held");
    base.style.left = `${middle.x}px`;
    base.style.top = `${middle.y}px`;
    base.style.setProperty("--x", `${dx}px`);
    base.style.setProperty("--y", `${dy}px`);
  }
}

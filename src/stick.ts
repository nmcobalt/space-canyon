import { clamp } from "./core/noise";

/** What this needs of a Gamepad. A flight stick is one too, for the browser, but nobody says what is where on it. */
export interface Device {
  readonly id: string;
  readonly connected: boolean;
  readonly mapping: string;
  readonly axes: readonly number[];
  readonly buttons: readonly { readonly pressed: boolean }[];
}

/** `on`: which device, by its name. `flip`: it runs the other way. `mid`: where it rests, if that is not 0: on many it is not. */
export interface Axis {
  on: string;
  axis: number;
  flip: boolean;
  mid?: number;
}
export interface Button {
  on: string;
  button: number;
}

export type AxisJob = "turn" | "pitch" | "roll" | "lever";
export type ButtonJob = "fire" | "boost" | "flare" | "pause";
export type Job = AxisJob | ButtonJob;
export type Setup = Partial<Record<AxisJob, Axis> & Record<ButtonJob, Button>> & {
  /** The stick to the side turns the ship, and the twist of it rolls. Without: the other way round, as in a plane. */
  turns?: boolean;
  /** How far each may be out of its middle before it counts, 0 .. 1. */
  dead?: Partial<Record<AxisJob, number>>;
};

/** Everything that can be set, in the order in which it is asked for. */
export const JOBS: readonly { job: Job; name: string; ask: string }[] = [
  { job: "turn", name: "Stick, to the side", ask: "Push the stick to the right." },
  { job: "pitch", name: "Stick, back", ask: "Pull the stick back." },
  { job: "roll", name: "Twist, or pedals", ask: "Twist the stick to the right. No twist? Skip it." },
  { job: "lever", name: "Throttle lever", ask: "Push the throttle lever all the way forward. If it is there already, pull it back first." },
  { job: "fire", name: "Laser", ask: "Press the button for the laser." },
  { job: "boost", name: "Boost", ask: "Press the button for boost." },
  { job: "flare", name: "Flares", ask: "Press the button for flares." },
  { job: "pause", name: "Pause", ask: "Press the button for pause." },
];
export const isAxis = (job: Job): job is AxisJob => job === "turn" || job === "pitch" || job === "roll" || job === "lever";

/** The dead zone of each, until the pilot sets it, and the widest there is. */
const DEAD: Record<AxisJob, number> = { turn: 0.08, pitch: 0.08, roll: 0.15, lever: 0.08 };
export const WIDEST = 0.5;
export const deadOf = (s: Setup, job: AxisJob): number => {
  const v = s.dead?.[job];
  return typeof v === "number" && Number.isFinite(v) ? clamp(v, 0, WIDEST) : DEAD[job];
};

/** What a stick means: nothing within `dead` of the middle, from there on fine at first, and full at the edge. */
export const curve = (v: number, dead: number): number => {
  const a = Math.abs(v);
  if (a <= dead) return 0;
  const t = (a - dead) / (1 - dead);
  return Math.sign(v) * (0.35 * t + 0.65 * t * t * t);
};

/** Whether the stick to the side rolls. One without a twist has to turn with it. */
export const rollsOf = (s: Setup): boolean => !!s.roll && !s.turns;

/** The hat on top of the stick comes as an axis of its own, with eight values and one far outside for the middle. */
const HAT = 9;

const PAD = /pad|controller|dualshock|dualsense|xbox|xinput/i;
const STICK = /stick|throttle|hotas|flight|warthog|rudder|pedal|t\.?16000|vkb|virpil|x-?5[256]|extreme 3d|ch products/i;
/** Whether it is a stick or a lever and not a gamepad. */
export const isStick = (d: Device): boolean => STICK.test(d.id.replace(/analog stick/gi, "")) || (d.mapping !== "standard" && !PAD.test(d.id));

/** Two of the same kind have the same name: the second one gets a number. */
export const named = (devices: readonly Device[]): [string, Device][] => {
  const count = new Map<string, number>();
  return devices.map((d) => {
    const n = (count.get(d.id) ?? 0) + 1;
    count.set(d.id, n);
    return [n > 1 ? `${d.id} #${n}` : d.id, d];
  });
};

const device = (devices: readonly Device[], on: string): Device | undefined => named(devices).find(([name]) => name === on)?.[1];

/** How far it is out of where it rests, so that both ends stay in reach. */
const from = (v: number, mid: number): number => (v - mid) / Math.max(0.1, v > mid ? 1 - mid : 1 + mid);

/** The same axis, resting where it is now. */
export const centred = (devices: readonly Device[], { on, axis, flip }: Axis): Axis => {
  const mid = Math.round(clamp(device(devices, on)?.axes[axis] ?? 0, -0.9, 0.9) * 1000) / 1000;
  return Math.abs(mid) < 0.01 ? { on, axis, flip } : { on, axis, flip, mid };
};

/** -1 .. 1. For the stick: right, back, right. For the lever: forward. */
export const axisOf = (devices: readonly Device[], a?: Axis): number => {
  if (!a) return 0;
  const at = device(devices, a.on)?.axes[a.axis];
  if (at === undefined) return 0;
  const v = clamp(from(clamp(at, -1, 1), a.mid ?? 0), -1, 1);
  return a.flip ? -v : v;
};
export const isDown = (devices: readonly Device[], b?: Button): boolean => (b && device(devices, b.on)?.buttons[b.button]?.pressed) ?? false;

/** Where most sticks have things, until the pilot says where they are on this one. */
export const guess = (devices: readonly Device[]): Setup => {
  const all = named(devices);
  const main = all.find(([, d]) => !/throttle|rudder|pedal/i.test(d.id)) ?? all[0];
  if (!main) return {};
  const [on, d] = main;
  const apart = all.find(([, x]) => x !== d && /throttle/i.test(x.id));
  // A lever that nobody has moved yet reads 0 on every axis: then either will do.
  const lever = apart ? { on: apart[0], axis: 2, flip: true } : d.axes.length > 2 ? { on, axis: d.axes[2] || d.axes.length < 7 ? 2 : 6, flip: true } : undefined;
  return {
    turn: { on, axis: 0, flip: false },
    pitch: { on, axis: 1, flip: false },
    ...(d.axes.length > 5 ? { roll: { on, axis: 5, flip: false } } : {}),
    ...(lever ? { lever } : {}),
    fire: { on, button: 0 },
    boost: { on, button: 1 },
    flare: { on, button: 2 },
    pause: { on, button: 3 },
  };
};

/** The lever stands where it is left: its middle is cruise, with a little room there to find it. */
export const speedOf = (lever: number, dead = DEAD.lever): { throttle: number; brake: number } => {
  const far = clamp((Math.abs(lever) - dead) / (0.94 - dead), 0, 1);
  return lever > 0 ? { throttle: far, brake: 0 } : { throttle: 0, brake: far };
};

export type Way = "up" | "down" | "left" | "right";
/** Which way the hat is pushed: to the side and up, -1 .. 1. */
export const hatOf = (devices: readonly Device[]): { x: number; y: number } => {
  for (const d of devices) {
    const v = d.axes[HAT];
    if (v === undefined || v > 1.01 || v < -1.01) continue;
    const n = Math.round((v + 1) * 3.5);
    // Some other axis, or a hat that has not spoken yet.
    if (Math.abs(v - (n / 3.5 - 1)) > 0.02) continue;
    const a = (n * Math.PI) / 4;
    return { x: Math.round(Math.sin(a)) + 0, y: Math.round(Math.cos(a)) + 0 };
  }
  return { x: 0, y: 0 };
};

/** Waits for the pilot to move or press what is asked for. First everything has to come to rest. */
export class Capture {
  private base?: number[][];
  private down: boolean[][] = [];
  private low: number[][] = [];
  private high: number[][] = [];
  private last: number[][] = [];
  private still = 0;

  /** `taken`: what has a job already and cannot be meant. */
  constructor(
    readonly job: Job,
    private taken: Setup,
  ) {}

  /** Still waiting for the hands to come off. */
  get waiting(): boolean {
    return !this.base;
  }

  step(dt: number, devices: readonly Device[]): Axis | Button | undefined {
    const now = devices.map((d) => [...d.axes]);
    const calm = now.length === this.last.length && now.every((axes, i) => axes.every((v, k) => Math.abs(v - (this.last[i]![k] ?? v)) < 0.03));
    this.last = now;
    this.still = calm ? this.still + dt : 0;
    const names = named(devices);
    const has = (test: (x: Axis | Button) => boolean): boolean => JOBS.some(({ job }) => job !== this.job && this.taken[job] && test(this.taken[job]!));
    if (!this.base || this.base.length !== now.length) {
      this.base = undefined;
      // A stick that is still held over would be taken for the next answer on its way back.
      const over = (["turn", "pitch", "roll"] as const).some((j) => j !== this.job && Math.abs(axisOf(devices, this.taken[j])) > 0.35);
      // But one that stays there has its middle there.
      if (this.still < (over ? 1.2 : 0.25) || devices.some((d) => d.buttons.some((b) => b.pressed))) return;
      this.base = now;
      this.low = now.map((a) => [...a]);
      this.high = now.map((a) => [...a]);
      this.down = devices.map((d) => d.buttons.map((b) => b.pressed));
      return;
    }
    if (!isAxis(this.job)) {
      for (const [i, [on, d]] of names.entries())
        for (const [button, b] of d.buttons.entries()) if (b.pressed && !this.down[i]?.[button] && !has((x) => "button" in x && x.on === on && x.button === button)) return { on, button };
      return;
    }
    let best: Axis | undefined;
    let most = this.job === "lever" ? 0.9 : 0.55;
    for (const [i, [on]] of names.entries())
      for (const [axis, v] of now[i]!.entries()) {
        const rest = this.base[i]![axis] ?? 0;
        if (axis === HAT || Math.abs(v) > 1.05 || Math.abs(rest) > 1.05 || has((x) => "axis" in x && x.on === on && x.axis === axis)) continue;
        const low = (this.low[i]![axis] = Math.min(this.low[i]![axis] ?? v, v));
        const high = (this.high[i]![axis] = Math.max(this.high[i]![axis] ?? v, v));
        const lever = this.job === "lever";
        const far = lever ? high - low : Math.abs(v - rest) / (v > rest ? Math.max(0.3, 1 - rest) : Math.max(0.3, 1 + rest));
        if (far <= most) continue;
        most = far;
        // The lever has to come to rest at one end of its way.
        const end = Math.min(high - v, v - low) < 0.12 && this.still > 0.4;
        const mid = Math.round(clamp(rest, -0.9, 0.9) * 1000) / 1000;
        best = lever && !end ? undefined : { on, axis, flip: lever ? v - low < high - v : v < rest, ...(lever || Math.abs(mid) < 0.01 ? {} : { mid }) };
      }
    return best;
  }
}

const KEY = "joystick";
export const load = (): Setup | undefined => {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? "null") as Setup | null;
    return s && typeof s === "object" ? s : undefined;
  } catch {
    return undefined;
  }
};
export const save = (s: Setup): void => localStorage.setItem(KEY, JSON.stringify(s));

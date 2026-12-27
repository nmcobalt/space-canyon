import stars from "../data/stars.json";
import { hash01 } from "./noise";

/** What kind of star: O B A F G K M from hot to cool, L a brown dwarf, D a white dwarf. */
export type StarClass = "O" | "B" | "A" | "F" | "G" | "K" | "M" | "L" | "D";

export interface Planet {
  name: string;
  /** Times the width of the Earth, 0 when nobody knows, and how warm it is, in kelvin, 0 when unknown. */
  size: number;
  heat: number;
}

/** One real star, or a few that go round each other, with what the game adds to it. */
export interface System {
  name: string;
  /** Another name it is known by, or "". */
  other: string;
  /** Light years from the Sun. y points to the north of the galaxy, x to its middle. */
  x: number;
  y: number;
  z: number;
  far: number;
  star: StarClass;
  /** Times as bright as the Sun, and how many stars there are. */
  light: number;
  count: number;
  /** The planets that are known to be there. */
  planets: Planet[];
  /** Whether a giant ship lies there. Everybody has a canyon. */
  ship: boolean;
  /** 0 at the Sun .. 1 at 50 light years: how hard it is, and what everything pays there. */
  danger: number;
  pay: number;
}

type Row = [string, string, number, number, number, string, number, number, [string, number, number][]];

const SUN: Planet[] = [
  ["Mercury", 0.38, 440],
  ["Venus", 0.95, 737],
  ["Earth", 1, 288],
  ["Mars", 0.53, 210],
  ["Jupiter", 11.2, 110],
  ["Saturn", 9.45, 81],
  ["Uranus", 4, 58],
  ["Neptune", 3.88, 46],
].map(([name, size, heat]) => ({ name, size, heat }) as Planet);

/** Every known system within 50 light years, nearest first. The Sun is the first. */
export const SYSTEMS: readonly System[] = (stars as unknown as Row[]).map(([name, other, x, y, z, star, light, count, planets], i) => {
  const far = Math.hypot(x, y, z);
  const danger = Math.min(1, far / 50);
  return {
    name,
    other,
    x,
    y: z,
    z: -y,
    far,
    star: star as StarClass,
    light,
    count,
    planets: i ? planets.map(([n, size, heat]) => ({ name: n, size, heat })) : SUN,
    ship: i === 0 || hash01(6007, i) < 0.42,
    danger,
    pay: 1 + danger,
  };
});
export const SOL = SYSTEMS[0]!;

const STAR_NAMES: Record<StarClass, string> = {
  O: "Blue star",
  B: "Blue star",
  A: "White star",
  F: "Yellow-white star",
  G: "Yellow star",
  K: "Orange dwarf",
  M: "Red dwarf",
  L: "Brown dwarf",
  D: "White dwarf",
};

/** The second star of some of the double ones, as it is known. */
const SECOND: Record<string, StarClass> = { "Alpha Centauri": "K", Sirius: "D", Procyon: "D", "61 Cygni": "K", "Gliese 65": "M" };
const HOT_FIRST: readonly StarClass[] = ["O", "B", "A", "F", "G", "K", "M", "L"];

/** The suns in the sky there, the brightest first: two at most. Where nobody has written down what the second one is, it is a cooler one. */
export const sunsOf = (s: System): readonly StarClass[] => {
  if (s.count < 2) return [s.star];
  const at = HOT_FIRST.indexOf(s.star);
  // Small stars are by far the most common, and next to a dwarf that has burnt out as well.
  const cooler = HOT_FIRST.slice(Math.max(at, 4) + (at < 6 && at >= 0 ? 1 : 0), 7);
  const roll = hash01(6011, SYSTEMS.indexOf(s));
  return [s.star, SECOND[s.name] ?? (roll < 0.1 ? "D" : (cooler[Math.floor(roll * 10) % Math.max(1, cooler.length)] ?? "M"))];
};

/** In words. Old stars swell: the bright ones among the cool are giants. */
export const kindOf = (s: System): string => (s.light > 8 && "GKM".includes(s.star) ? { G: "Yellow giant", K: "Orange giant", M: "Red giant" }[s.star as "G"] : STAR_NAMES[s.star]);

export const between = (a: System, b: System): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** Credits for a light year of jumping. */
const FARE = 15;
/** A jump more costs as much as these light years, when the way is chosen. */
const HOP = 0.5;

export interface Route {
  /** Where it comes past, the start left out and the end included. */
  stops: System[];
  /** Light years, and credits. */
  length: number;
  price: number;
}

type Saved = Partial<Record<"at" | "seen" | "world", unknown>>;

/** Where the player is, where they have been, and where they can go. */
export class Voyage {
  at: System = SOL;
  /** The name of the planet, moon or giant ship there, or "" for wherever everybody begins. */
  world = "";
  readonly seen = new Set<System>([SOL]);
  private from?: System;
  private range = 0;
  private before = new Map<System, System>();
  private cost = new Map<System, number>();

  /** The shortest ways from here to everywhere, with jumps of at most `range` light years. */
  private explore(range: number): void {
    if (this.from === this.at && this.range === range) return;
    this.from = this.at;
    this.range = range;
    const { before, cost } = this;
    before.clear();
    cost.clear();
    cost.set(this.at, 0);
    const open = new Set<System>(SYSTEMS);
    while (open.size) {
      let next: System | undefined;
      let least = Infinity;
      for (const s of open) {
        const c = cost.get(s) ?? Infinity;
        if (c < least) [next, least] = [s, c];
      }
      if (!next) return;
      open.delete(next);
      for (const s of open) {
        const gap = between(next, s);
        if (gap > range || least + gap + HOP >= (cost.get(s) ?? Infinity)) continue;
        cost.set(s, least + gap + HOP);
        before.set(s, next);
      }
    }
  }

  /** The way to `to`, or nothing when no chain of jumps leads there. */
  route(to: System, range: number): Route | undefined {
    this.explore(range);
    if (to === this.at || !this.before.has(to)) return undefined;
    const stops = [to];
    for (let s = this.before.get(to)!; s !== this.at; s = this.before.get(s)!) stops.unshift(s);
    const length = stops.reduce((sum, s, i) => sum + between(s, stops[i - 1] ?? this.at), 0);
    return { stops, length, price: Math.ceil((length * FARE) / 5) * 5 };
  }

  /** Goes there, if there is a way and it can be paid. */
  go(to: System, range: number, purse: { credits: number }): Route | undefined {
    const route = this.route(to, range);
    if (!route || route.price > purse.credits) return undefined;
    purse.credits -= route.price;
    this.at = to;
    this.world = "";
    this.seen.add(to);
    return route;
  }

  save(): string {
    return JSON.stringify({ at: this.at.name, world: this.world, seen: [...this.seen].map((s) => s.name) });
  }

  /** Reads what `save` wrote. What is not a star is left out. */
  static load(text: string | null): Voyage {
    const v = new Voyage();
    let data: Saved | null = null;
    try {
      data = JSON.parse(text ?? "null") as Saved | null;
    } catch {
      // Not ours, or cut short: start at home.
    }
    if (!data || typeof data !== "object") return v;
    const names = new Map(SYSTEMS.map((s) => [s.name, s]));
    if (Array.isArray(data.seen))
      for (const n of data.seen) {
        const s = names.get(String(n));
        if (s) v.seen.add(s);
      }
    v.at = names.get(String(data.at)) ?? SOL;
    if (typeof data.world === "string") v.world = data.world;
    v.seen.add(v.at);
    return v;
  }
}

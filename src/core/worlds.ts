import type { CourseKind } from "./course";
import { SOL, SYSTEMS, type Planet, type System } from "./galaxy";
import { hash01 } from "./noise";

/** What a planet is made of. */
export type GroundKind = "canyon" | "moon" | "ice" | "green" | "gas";

/** A place that a ship can go to at a star: a planet, a moon or the giant ship. */
export interface Body {
  name: string;
  /** What it is, and what one would breathe there, in words. */
  type: string;
  air: string;
  /** What it is made of, for whoever draws it. The giant ship has none. */
  ground?: GroundKind;
  /** Times the width of the Earth, and how warm it is, in kelvin; 0 when nobody knows. */
  size: number;
  heat: number;
  /** Known to astronomers. The others are made up for the game. */
  real: boolean;
  /** The planet it goes round, if it is a moon. */
  around?: string;
  /** Which colours a giant has, and whether there are rings round it. */
  tone: number;
  rings: boolean;
  /** 0 .. 1: how much of the sky the clouds cover, where that is not what is usual for its kind. */
  cover?: number;
  /** The name of its map in public/worlds, for one that is shown as it really is. */
  map?: string;
  /** The ways that can be flown there. */
  courses: readonly CourseKind[];
}

/** What can be flown on each kind of ground. Nobody digs a canyon in gas. */
export const COURSES: Record<GroundKind, readonly CourseKind[]> = { canyon: ["canyon", "cave"], green: ["canyon", "cave"], moon: ["moon"], ice: ["ice"], gas: [] };
/** The colours of the giants: as Jupiter, Saturn, Uranus, Neptune, and one that glows because its star is so near. */
export const TONES = { cream: 0, gold: 1, mint: 2, blue: 3, ember: 4 } as const;
const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];

const make = (name: string, type: string, air: string, ground: GroundKind | undefined, size: number, heat: number, more: Partial<Body> = {}): Body => ({
  name,
  type,
  air,
  ground,
  size,
  heat,
  real: true,
  tone: 0,
  rings: false,
  courses: ground ? COURSES[ground] : [],
  ...more,
});

const HOME: readonly Body[] = [
  make("Mercury", "Barren rock", "None", "moon", 0.38, 440),
  make("Venus", "Desert under clouds", "Crushing, carbon dioxide", "canyon", 0.95, 737, { cover: 0.86 }),
  make("Earth", "Ocean world", "Breathable", "green", 1, 288, { cover: 0.34, map: "earth" }),
  make("The Moon", "Barren moon", "None", "moon", 0.27, 250, { around: "Earth" }),
  make("Mars", "Desert", "Thin, carbon dioxide", "canyon", 0.53, 210, { cover: 0.16 }),
  make("Jupiter", "Gas giant", "Bottomless, hydrogen", "gas", 11.2, 110, { tone: TONES.cream }),
  make("Europa", "Ice moon", "A trace of oxygen", "ice", 0.25, 102, { around: "Jupiter", cover: 0.08 }),
  make("Saturn", "Gas giant", "Bottomless, hydrogen", "gas", 9.45, 81, { tone: TONES.gold, rings: true }),
  make("Uranus", "Ice giant", "Bottomless, hydrogen", "gas", 4, 58, { tone: TONES.mint }),
  make("Neptune", "Ice giant", "Bottomless, hydrogen", "gas", 3.88, 46, { tone: TONES.blue }),
];

/** What a planet is, from the little that is known: how big it is and how warm. `roll` 0 .. 1 decides the rest. */
const judge = ({ name, size, heat }: Planet, roll: number): Body => {
  // Where nobody has measured it, something in the middle.
  const warm = heat || 260;
  if (!size || size >= 2.2) {
    const big = size >= 6;
    if (warm >= 700) return make(name, big ? "Hot gas giant" : "Hot giant", "Bottomless, burning", "gas", size, heat, { tone: TONES.ember });
    if (big) return make(name, "Gas giant", "Bottomless, hydrogen", "gas", size, heat, { tone: roll < 0.5 ? TONES.cream : TONES.gold, rings: roll > 0.62 });
    return make(name, "Ice giant", "Bottomless, hydrogen", "gas", size, heat, { tone: roll < 0.5 ? TONES.mint : TONES.blue, rings: roll > 0.85 });
  }
  if (warm >= 620 || size < 0.45) return make(name, "Scorched rock", "None", "moon", size, heat);
  if (warm < 190) return make(name, "Frozen world", "Thin, nitrogen", "ice", size, heat);
  if (heat >= 235 && heat <= 310 && size > 0.65 && size < 1.75) return make(name, "Ocean world", "Breathable", "green", size, heat);
  if (warm > 380) return make(name, "Desert under clouds", "Crushing, carbon dioxide", "canyon", size, heat, { cover: 0.7 + 0.2 * roll });
  return make(name, "Desert", warm < 235 ? "Thin, carbon dioxide" : "Thick, carbon dioxide", "canyon", size, heat);
};

const SHIP = (s: System): Body => make(s === SOL ? "Giant ship" : `Giant ship at ${s.name}`, "Not built by people", "None outside", undefined, 0, 0, { real: false, courses: ["trench", "shaft"] });

const lists = new Map<System, readonly Body[]>();

/**
 * All the places at a star, from the inside out. Those that are known come from the catalogue. Every star also has a
 * place for each kind of course: what the known planets do not offer, the game adds.
 */
export const worldsOf = (s: System): readonly Body[] => {
  const was = lists.get(s);
  if (was) return was;
  const n = SYSTEMS.indexOf(s);
  const roll = (k: number): number => hash01(6101 + k, n);
  let all: Body[];
  if (s === SOL) all = [...HOME];
  else {
    all = s.planets.map((p, i) => judge(p, hash01(6120 + i, n))).sort((a, b) => b.heat - a.heat);
    let added = 0;
    const call = (): string => `${s.name} ${ROMAN[added++]!}`;
    const guess = (type: string, air: string, ground: GroundKind, size: number, heat: number, more: Partial<Body> = {}): Body => make(call(), type, air, ground, +size.toFixed(2), Math.round(heat), { real: false, ...more });
    if (!all.some((w) => w.courses.includes("canyon")))
      // Oceans only at quiet stars that live long enough.
      all.push(roll(1) < 0.24 && "FGKM".includes(s.star) ? guess("Ocean world", "Breathable", "green", 0.8 + 0.6 * roll(2), 270 + 30 * roll(3)) : guess("Desert", "Thin, carbon dioxide", "canyon", 0.5 + 0.8 * roll(2), 205 + 60 * roll(3)));
    if (!all.some((w) => w.ground === "gas") && roll(4) < 0.5) {
      const cold = roll(5) < 0.4;
      const tone = cold ? (roll(6) < 0.5 ? TONES.mint : TONES.blue) : roll(6) < 0.5 ? TONES.cream : TONES.gold;
      all.push(guess(cold ? "Ice giant" : "Gas giant", "Bottomless, hydrogen", "gas", cold ? 3.4 + roll(7) : 8 + 4 * roll(7), cold ? 60 : 120, { tone, rings: roll(8) < 0.45 }));
    }
    if (!all.some((w) => w.ground === "ice")) all.push(guess("Frozen world", "Thin, nitrogen", "ice", 0.4 + 0.7 * roll(9), 50 + 60 * roll(10)));
    if (!all.some((w) => w.ground === "moon")) {
      const at = Math.floor(roll(11) * all.length);
      const { name, heat } = all[at]!;
      all.splice(at + 1, 0, make(`Moon of ${name}`, "Barren moon", "None", "moon", +(0.15 + 0.2 * roll(12)).toFixed(2), heat, { real: false, around: name }));
    }
  }
  if (s.ship) all.push(SHIP(s));
  lists.set(s, all);
  return all;
};

/** The place where one begins at a star, and where everybody looks for a canyon first. */
export const homeOf = (s: System): Body => {
  const all = worldsOf(s);
  return all.find((w) => s === SOL && w.name === "Mars") ?? all.find((w) => w.courses.includes("canyon"))!;
};
export const worldNamed = (s: System, name: string): Body | undefined => worldsOf(s).find((w) => w.name === name);
/** Where a course can be flown at this star: right here if it can be. */
export const worldFor = (s: System, course: CourseKind, here?: Body): Body | undefined => {
  if (here?.courses.includes(course)) return here;
  const home = homeOf(s);
  return home.courses.includes(course) ? home : worldsOf(s).find((w) => w.courses.includes(course) && (s !== SOL || w.name !== "Mercury"));
};

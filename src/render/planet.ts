import { Color, Vector3 } from "three";
import type { CourseKind } from "../core/course";
import type { StarClass } from "../core/galaxy";

/** The look of a place. A new one is a new entry with its own strong character, not random colours. */
export interface Look {
  name: string;
  /** Layers of rock from the bottom up. */
  strata: [string, string, string, string, string];
  sand: string;
  horizon: string;
  zenith: string;
  glow: string;
  sun: string;
  sunPower: number;
  bounce: string;
  /** Light from the sky, on what the sun does not reach. */
  fill: string;
  dust: string;
  /** Where the sun stands: degrees to the right of the way the canyon runs, and above the horizon. */
  azimuth: number;
  elevation: number;
  /** Metres at which the haze starts to win. */
  haze: number;
  /** How big the sun stands in the sky. */
  disc: number;
  /** The colour of deep water. */
  water: string;
  /** The other sun, in a place that has two: its colour, how big it stands in the sky, and how strong it is. */
  sun2: string;
  disc2: number;
  sun2Power: number;
  /** 0 .. 1: northern lights in the sky. */
  aurora: number;
  /** 1 in a closed place, where the only light is that of its own lamps. */
  inside: number;
}

export const RED_DESERT: Look = {
  name: "Red desert",
  strata: ["#5e2418", "#a5432a", "#c96a3b", "#8f3524", "#e0a067"],
  sand: "#c9753f",
  horizon: "#e8a06a",
  zenith: "#3d4a78",
  glow: "#ffb066",
  sun: "#ffd0a0",
  sunPower: 4.6,
  bounce: "#b5603a",
  fill: "#a9a4d8",
  dust: "#ffd9b0",
  azimuth: 38,
  elevation: 27,
  haze: 1050,
  disc: 1,
  water: "#2c6660",
  sun2: "#000000",
  disc2: 0,
  sun2Power: 0,
  aurora: 0,
  inside: 0,
};

/** Cold pale plates in hard sunlight, on a black sky. The strata are the plates: light, middle, dark, stripe, lamp. */
export const GIANT_SHIP: Look = {
  name: "Giant ship",
  strata: ["#aab4bf", "#76828f", "#39424e", "#8a3a26", "#ffb35c"],
  sand: "#2b323c",
  horizon: "#2c5f78",
  zenith: "#02040a",
  glow: "#6fb7c8",
  sun: "#fff1dc",
  sunPower: 5.2,
  bounce: "#2f4a5c",
  fill: "#5f86a8",
  dust: "#7fa9bd",
  azimuth: 34,
  elevation: 36,
  haze: 1500,
  disc: 0.8,
  water: "#000000",
  sun2: "#000000",
  disc2: 0,
  sun2Power: 0,
  aurora: 0,
  inside: 0,
};

/** Grey dust under a black sky, in light without any air to soften it. */
const MOON: Look = {
  ...RED_DESERT,
  name: "Moon",
  strata: ["#4a4846", "#7f7b76", "#9d9890", "#5b5854", "#c4beb4"],
  sand: "#98938b",
  horizon: "#0d0f15",
  zenith: "#030306",
  glow: "#22242c",
  sun: "#fff4e4",
  sunPower: 5.6,
  bounce: "#6e6a66",
  fill: "#7587b4",
  dust: "#5e5b56",
  azimuth: 50,
  elevation: 34,
  haze: 1900,
  disc: 0.8,
};

/** Blue ice on a black sea near the pole of a cold world, the sun low and northern lights above. */
const ICE: Look = {
  ...RED_DESERT,
  name: "Polar sea",
  strata: ["#1f6a98", "#5fa9cf", "#a9d8ec", "#3c86b0", "#eaf6fb"],
  sand: "#e4eff6",
  horizon: "#a893b6",
  zenith: "#0b2150",
  glow: "#ffb48c",
  sun: "#ffdcbc",
  sunPower: 4.4,
  bounce: "#4f8cab",
  fill: "#8fb6e4",
  dust: "#ffffff",
  azimuth: 32,
  elevation: 21,
  haze: 1150,
  disc: 1.2,
  water: "#0a3446",
  aurora: 1,
};

/** The inside of the giant ship: no sky, only rings of lamps. */
const SHAFT: Look = {
  ...GIANT_SHIP,
  name: "Inside the giant ship",
  strata: ["#98a0a4", "#626b72", "#30363d", "#a8642a", "#ffd08c"],
  sand: "#262b31",
  horizon: "#17262c",
  zenith: "#0a1013",
  glow: "#05080a",
  sun: "#ffe2b8",
  sunPower: 0,
  bounce: "#30383d",
  fill: "#566872",
  dust: "#9fb4ba",
  haze: 800,
  inside: 1,
};
/** Wet limestone in the dark. What light there is comes from crystals, from the water and from the lamp on the nose. */
const CAVE: Look = {
  ...RED_DESERT,
  name: "Cave",
  strata: ["#6b5a48", "#a08a6c", "#c9b48e", "#7c5a3c", "#e6d8b8"],
  sand: "#7d6a52",
  horizon: "#101c22",
  zenith: "#05080c",
  glow: "#05080a",
  sun: "#cfe4ff",
  sunPower: 0,
  bounce: "#3a3a34",
  fill: "#465a6c",
  dust: "#8fc4c0",
  haze: 620,
  water: "#0b4a4a",
};

/** The three colours of its crystals. None of them is that of whatever shoots. */
export const CRYSTALS = ["#36f0cf", "#ffae45", "#7db8ff"] as const;

/** Land and sea under a blue sky, and a canyon in pale stone with grass on its floor. */
const GREEN: Look = {
  ...RED_DESERT,
  name: "Ocean world",
  strata: ["#4a4a3a", "#7c7258", "#a89a76", "#5f5845", "#cfc39c"],
  sand: "#6f8f3c",
  horizon: "#b4d2ea",
  zenith: "#2a62b8",
  glow: "#fff0d0",
  sun: "#fff0d8",
  sunPower: 4.8,
  bounce: "#7d8a5a",
  fill: "#a9c4ee",
  dust: "#eef4e0",
  elevation: 34,
  haze: 1450,
  disc: 0.9,
  water: "#0b3f66",
};
/** A giant made of gas. Its strata are the belts: dark, middle, light, the great storm, and the brightest. */
const GAS: Look = {
  ...RED_DESERT,
  name: "Gas giant",
  strata: ["#7d4f38", "#b98660", "#dfc4a0", "#b4502f", "#f3e6cf"],
  sand: "#c9a57c",
  horizon: "#e2c39a",
  zenith: "#6c5a7c",
  glow: "#ffdca8",
  sun: "#fff0dc",
  sunPower: 4.4,
  bounce: "#b8926c",
  fill: "#8c86a8",
  dust: "#ffe8c8",
  disc: 0.7,
};
/** The colours of the others, by `tone`. */
const TONED: Partial<Look>[] = [
  {},
  { strata: ["#a88654", "#cdae74", "#e6cf9c", "#d9b878", "#f6ebcb"], horizon: "#ecd8a6", zenith: "#7a7068", bounce: "#c4a870" },
  { strata: ["#5fa6ae", "#86c6c8", "#a9dcd9", "#dff6f2", "#c6ece6"], horizon: "#b4e6e4", zenith: "#2f7f9a", glow: "#e6fff8", bounce: "#7ab8b8", fill: "#86b4cc" },
  { strata: ["#1f3f9a", "#335fc4", "#4d82dc", "#16296a", "#a9c8f6"], horizon: "#7fa8ee", zenith: "#1c3a92", glow: "#d6e6ff", bounce: "#4468b0", fill: "#6f8cd0" },
  { strata: ["#2c1020", "#6a1f26", "#a83c22", "#ffb040", "#e87a34"], horizon: "#e8713a", zenith: "#5a1c3c", glow: "#ff9a50", bounce: "#8c3a28", fill: "#8a6a90", disc: 2.6 },
];

/** Every place that has a look of its own: the courses, and the planets that look like none of them. */
export type Place = CourseKind | "green" | "gas";
const LOOKS: Record<Place, Look> = { green: GREEN, gas: GAS, canyon: RED_DESERT, moon: MOON, ice: ICE, cave: CAVE, trench: GIANT_SHIP, shaft: SHAFT };

type Light = Partial<Record<Place, Partial<Look>>>;
/** What the light of another kind of star makes of these places. The yellow ones look like home. */
const EMBER = {
  canyon: {
    name: "Under a red dwarf",
    strata: ["#3a1a24", "#79323c", "#a4503e", "#5c2432", "#d09468"],
    sand: "#9e5242",
    horizon: "#c9563c",
    zenith: "#2b1c44",
    glow: "#ff6b3c",
    sun: "#ff9c66",
    bounce: "#8c3c32",
    fill: "#a08cd0",
    dust: "#ffb08a",
    elevation: 23,
    haze: 980,
    disc: 3.2,
  },
  moon: { sun: "#ff9a66", bounce: "#6a4238", fill: "#4a4468", disc: 1.5 },
  ice: { horizon: "#b8627a", zenith: "#2a1c4e", glow: "#ff6a48", sun: "#ffa070", fill: "#9a8cd4", bounce: "#6a6c9c", disc: 3 },
  trench: { horizon: "#5c2a34", glow: "#ff7a4c", sun: "#ffb48c", bounce: "#4c2e3a", fill: "#8c74a4", disc: 2.4 },
} satisfies Light;
const AMBER = {
  canyon: {
    name: "Under an orange dwarf",
    strata: ["#5a2f18", "#a9622e", "#d08c48", "#8b4b24", "#eec27c"],
    sand: "#d0914c",
    horizon: "#eeae6c",
    zenith: "#4c4a70",
    glow: "#ffae4a",
    sun: "#ffc68c",
    bounce: "#b06c38",
    disc: 1.6,
  },
  moon: { sun: "#ffcf9c", disc: 1.3 },
  ice: { horizon: "#dcae98", glow: "#ffa860", sun: "#ffca94", disc: 1.7 },
  trench: { horizon: "#4e4a48", glow: "#e2aa62", sun: "#ffd9aa", bounce: "#4c4644", fill: "#8a86a2", disc: 1.3 },
} satisfies Light;
const WHITE = {
  canyon: {
    name: "Under a white star",
    strata: ["#6c5a5a", "#b89a88", "#dcc4a6", "#8c6a64", "#f2e4ce"],
    sand: "#d6bb98",
    horizon: "#c3cfe0",
    zenith: "#22509c",
    glow: "#fff0da",
    sun: "#f3f5ff",
    sunPower: 4.8,
    bounce: "#b09a88",
    fill: "#a4bdf0",
    dust: "#fff2e0",
    elevation: 33,
    haze: 1350,
    disc: 0.75,
  },
  moon: { sun: "#eef2ff", sunPower: 6, fill: "#4a5e90", disc: 0.6 },
  ice: { horizon: "#b4cdea", zenith: "#123f86", glow: "#eaf2ff", sun: "#f2f6ff", fill: "#90b8f4", disc: 0.8 },
  trench: { horizon: "#2a4e90", glow: "#9cc6ff", sun: "#eff3ff", bounce: "#32466c", fill: "#6c8cc8", disc: 0.65 },
} satisfies Light;
const ASH = {
  canyon: {
    name: "Under a dead star",
    strata: ["#2a2d37", "#4f5464", "#787d8e", "#3a3f4e", "#b0b8cc"],
    sand: "#666b7a",
    horizon: "#4d5a7a",
    zenith: "#06070f",
    glow: "#b8ccff",
    sun: "#e0e9ff",
    sunPower: 4.4,
    bounce: "#3c4256",
    fill: "#7486bc",
    dust: "#c8d4ff",
    haze: 1200,
    disc: 0.45,
  },
  moon: { sun: "#d8e4ff", sunPower: 4.6, fill: "#3a4a78", disc: 0.35 },
  ice: { horizon: "#40557c", zenith: "#070c1c", glow: "#a8c4ff", sun: "#dce8ff", sunPower: 3.8, fill: "#5c7cb8", bounce: "#2c506c", disc: 0.45 },
  trench: { horizon: "#20283c", glow: "#a8c0f8", sun: "#e6edff", bounce: "#262e42", fill: "#5c6c9a", disc: 0.4 },
} satisfies Light;
const LIGHT: Record<StarClass, Light> = { O: WHITE, B: WHITE, A: WHITE, F: WHITE, G: {}, K: AMBER, M: EMBER, L: EMBER, D: ASH };


/** The colour of each kind of star, how much of it gets into everything, how strong its light is, and how big it stands there. */
const STARS: Record<StarClass, [hue: string, much: number, power: number, disc: number]> = {
  O: ["#7d9cff", 0.85, 1.25, 0.5],
  B: ["#9db8ff", 0.8, 1.15, 0.6],
  A: ["#d3e0ff", 0.8, 1.08, 0.7],
  F: ["#fff6e2", 0.85, 1.02, 0.85],
  // The one that every place was made for.
  G: ["#ffe3a8", 0, 1, 1],
  K: ["#ff8d2c", 0.95, 0.97, 1.6],
  M: ["#ff5a30", 0.75, 0.92, 2.8],
  L: ["#ff2f1c", 0.85, 0.72, 3.6],
  D: ["#c4d8ff", 0.7, 0.95, 0.42],
};

/** How bright a colour is, 0 .. 1. */
export const luma = (hue: string): number => {
  const c = new Color(hue);
  return c.r * 0.3 + c.g * 0.59 + c.b * 0.11;
};
const mix = (a: string, b: string, much: number): string => `#${new Color(a).lerp(new Color(b), much).getHexString()}`;
/** `a` in a light of this colour, as bright as before. */
const lit = (a: string, hue: string, much: number): string => {
  const [c, h] = [new Color(a), new Color(hue)];
  const was = c.r * 0.3 + c.g * 0.59 + c.b * 0.11;
  c.lerp(c.clone().multiply(h), much);
  const now = c.r * 0.3 + c.g * 0.59 + c.b * 0.11;
  return `#${c.multiplyScalar(now > 0 ? was / now : 1).getHexString()}`;
};

/** The look of a place under its suns, the brightest first. `tone`: which of the giants it is. */
export const lookAt = (kind: Place, suns: readonly StarClass[], tone = 0): Look => {
  const star = suns[0]!;
  const look: Look = { ...LOOKS[kind], ...(kind === "gas" ? TONED[tone] : undefined), ...LIGHT[star][kind] };
  const [hue, much, power, disc] = STARS[star];
  // In there it is all the same what shines outside.
  if (look.sunPower > 0 && much) {
    look.sun = mix(look.sun, hue, much);
    look.sunPower *= power;
    look.glow = mix(look.glow, hue, much * 0.6);
    for (const key of ["horizon", "bounce", "fill", "dust"] as const) look[key] = lit(look[key], hue, much * 0.55);
    look.disc = LOOKS[kind].disc * disc;
  }
  const other = suns[1];
  if (!other) return look;
  const [hue2, , power2, disc2] = STARS[other];
  look.sun2 = mix(hue2, "#ffffff", 0.06);
  // Not as near, and what has burnt out is hardly more than a point.
  look.disc2 = LOOKS[kind].disc * disc2 * (other === star ? 0.8 : 0.6);
  if (look.sunPower > 0) look.sun2Power = look.sunPower * power2 * (other === "D" ? 0.12 : 0.34);
  return look;
};
/** How far the second sun stands from the first: degrees to the left, and up. */
const APART = [13, 6] as const;

export const lookUniforms = (p: Look) => {
  const toward = (right: number, up: number): Vector3 => new Vector3().setFromSphericalCoords(1, ((90 - up) * Math.PI) / 180, ((180 - right) * Math.PI) / 180);
  return {
    uSun: { value: toward(p.azimuth, p.elevation) },
    uSun2: { value: toward(p.azimuth - APART[0], p.elevation + APART[1]) },
    uStar2: { value: new Color(p.disc2 ? p.sun2 : "#000000") },
    uDisc2: { value: p.disc2 || 1 },
    uHorizon: { value: new Color(p.horizon) },
    uZenith: { value: new Color(p.zenith) },
    uGlow: { value: new Color(p.glow) },
    uSand: { value: new Color(p.sand) },
    uStrata: { value: p.strata.map((c) => new Color(c)) },
    uHaze: { value: p.haze },
    uDisc: { value: p.disc },
    uStar: { value: new Color(p.sun) },
    uWater: { value: new Color(p.water) },
    uAurora: { value: p.aurora },
    uInside: { value: p.inside },
  };
};
export type LookUniforms = ReturnType<typeof lookUniforms>;

/** Changes the look of everything that shares `to`. */
export const wear = (to: LookUniforms, p: Look): void => {
  const from = lookUniforms(p);
  for (const key of Object.keys(to) as (keyof LookUniforms)[]) to[key].value = from[key].value;
};

/** The sky, also used by the haze so that far rock melts into exactly the sky behind it. */
export const SKY_GLSL = /* glsl */ `
uniform vec3 uSun, uHorizon, uZenith, uGlow, uStar, uSun2, uStar2;
uniform float uDisc, uDisc2;
// The disc of the sun, sharp up to 'from' and gone at 'to'.
float sunDisc(vec3 dir, float from, float to) {
  vec3 e = dir - uSun;
  float q = dot(e, e) * 0.5 / (uDisc * uDisc);
  return 1.0 - smoothstep(from, to, q);
}
vec3 skyColor(vec3 dir) {
  float h = max(dir.y, 0.0);
  vec3 c = mix(uHorizon, uZenith, pow(min(h * 1.35, 1.0), 0.6));
  float s = max(dot(dir, uSun), 0.0);
  float s2 = max(dot(dir, uSun2), 0.0);
  return c * 0.72 + uGlow * (pow(s, 5.0) * 0.28 + pow(s, 48.0) * 0.55) + uStar2 * (pow(s2, 9.0) * 0.07 + pow(s2, 70.0) * 0.3);
}
// The other sun, where there are two.
vec3 secondSun(vec3 dir) {
  vec3 e = dir - uSun2;
  return uStar2 * (uStar2 * (1.0 - smoothstep(0.0003, 0.0006, dot(e, e) * 0.5 / (uDisc2 * uDisc2))) * 4.5 + pow(max(dot(dir, uSun2), 0.0), 900.0) * 0.8);
}
`;

export const NOISE_GLSL = /* glsl */ `
float hash31(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float vnoise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash31(i), hash31(i + vec3(1,0,0)), f.x), mix(hash31(i + vec3(0,1,0)), hash31(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash31(i + vec3(0,0,1)), hash31(i + vec3(1,0,1)), f.x), mix(hash31(i + vec3(0,1,1)), hash31(i + vec3(1,1,1)), f.x), f.y), f.z);
}
`;

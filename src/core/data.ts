import { clamp } from "./noise";

/**
 * Ships and their parts as plain numbers. A new one is a new entry here: the hangar sells whatever is in these lists,
 * and the flight code only reads the numbers.
 * Speeds in m/s, angles in rad/s, energies in points.
 */
/** What everything in the hangar has. */
export interface Item {
  id: string;
  name: string;
  /** One line for the hangar. */
  about: string;
  price: number;
}

export interface ShipSpec extends Item {
  hull: number;
  /** Speed at the start and with a lever in the middle, the slowest with the brake and the fastest with the throttle. */
  cruise: number;
  slow: number;
  fast: number;
  boost: number;
  /** Seconds of boost in a full tank, and seconds to refill it. */
  boostTime: number;
  boostRefill: number;
  /** How fast speed changes, m/s². */
  thrust: number;
  /** Top turn rates. */
  yawRate: number;
  pitchRate: number;
  rollRate: number;
  /** Seconds the ship takes to answer the stick, and to stop sliding the old way. */
  response: number;
  drift: number;
  /** Half the wingspan and half the height, in metres. Rolled on its side, a ship is only as wide as it is high. */
  halfSpan: number;
  halfHeight: number;
  mass: number;
  /** Tonnes of parts and modules it can carry. */
  load: number;
  /** The largest class it takes of each part. */
  slots: Record<PartKind, number>;
}

export type PartKind = "shield" | "engine" | "booster" | "weapon" | "decoy";

export interface PartSpec extends Item {
  /** Class: it must fit the ship's slot. */
  size: number;
  /** Tonnes: heavy parts make the ship slower to answer. */
  mass: number;
}

export interface ShieldSpec extends PartSpec {
  capacity: number;
  /** Seconds without a hit before it starts to charge, and points per second after that. */
  delay: number;
  rate: number;
}

/** All three multiply what the ship can do by itself. */
export interface EngineSpec extends PartSpec {
  /** Cruise and top speed, how fast it gets there, and how fast the ship turns. */
  speed: number;
  thrust: number;
  turn: number;
  /** Light years in one jump between the stars. */
  range: number;
}

export interface BoosterSpec extends PartSpec {
  /** Speed on boost, seconds in a full tank, and seconds to refill it. */
  power: number;
  time: number;
  refill: number;
}

export interface WeaponSpec extends PartSpec {
  damage: number;
  /** Bolts per second, their speed on top of the ship's, and how far they go. */
  rate: number;
  speed: number;
  range: number;
  /** Heat per bolt and cooling per second. At 1 the guns stop until they have cooled down. */
  heat: number;
  cooling: number;
  /** Colour of the bolts: red, green, blue, above 1 to glow. */
  glow: [number, number, number];
}

/** What throws flares behind the ship, for missiles to go after. */
export interface DecoySpec extends PartSpec {
  /** Flares on board. They are filled up before every flight. */
  count: number;
  /** Flares per second for as long as the button is held, and seconds that one burns. */
  rate: number;
  burn: number;
  /** 0 .. 1: how often a simple missile falls for one of them. */
  lure: number;
  /** Their colour, above 1 to glow. */
  glow: [number, number, number];
}

/** What is fired at the player: by launchers on the ground and by enemy ships. */
export interface MissileSpec {
  id: string;
  name: string;
  /** Speed, turn rate, and seconds until it has burned out. */
  speed: number;
  turn: number;
  life: number;
  damage: number;
  /** It falls for flares this many times less often than the simplest one. */
  wits: number;
}

/** The ships that can be bought. */
export const SHIPS = {
  kestrel: {
    id: "kestrel",
    name: "Kestrel",
    about: "Honest and even. It forgives.",
    price: 0,
    hull: 60,
    cruise: 110,
    slow: 55,
    fast: 185,
    boost: 300,
    boostTime: 3.2,
    boostRefill: 9,
    thrust: 95,
    yawRate: 1.55,
    pitchRate: 1.35,
    rollRate: 4,
    response: 0.13,
    drift: 0.22,
    halfSpan: 4.2,
    halfHeight: 1.2,
    mass: 12,
    load: 6,
    slots: { shield: 2, engine: 1, booster: 2, weapon: 1, decoy: 2 },
  },
  wren: {
    id: "wren",
    name: "Wren",
    about: "Tiny and quick to turn. Thin skin.",
    price: 6000,
    hull: 45,
    cruise: 112,
    slow: 48,
    fast: 190,
    boost: 300,
    boostTime: 2.8,
    boostRefill: 7.5,
    thrust: 120,
    yawRate: 1.95,
    pitchRate: 1.75,
    rollRate: 5.2,
    response: 0.09,
    drift: 0.15,
    halfSpan: 3.1,
    halfHeight: 1,
    mass: 8,
    load: 4.5,
    slots: { shield: 1, engine: 2, booster: 2, weapon: 1, decoy: 1 },
  },
  heron: {
    id: "heron",
    name: "Heron",
    about: "A racer: long, fast, and wide in the turns.",
    price: 11000,
    hull: 70,
    cruise: 124,
    slow: 60,
    fast: 215,
    boost: 335,
    boostTime: 4,
    boostRefill: 8,
    thrust: 125,
    yawRate: 1.5,
    pitchRate: 1.35,
    rollRate: 4.2,
    response: 0.12,
    drift: 0.24,
    halfSpan: 3.9,
    halfHeight: 1.1,
    mass: 14,
    load: 8.5,
    slots: { shield: 2, engine: 3, booster: 3, weapon: 2, decoy: 2 },
  },
  condor: {
    id: "condor",
    name: "Condor",
    about: "A flying wall. The biggest shield and guns.",
    price: 16000,
    hull: 150,
    cruise: 108,
    slow: 52,
    fast: 180,
    boost: 290,
    boostTime: 3.4,
    boostRefill: 9.5,
    thrust: 90,
    yawRate: 1.42,
    pitchRate: 1.28,
    rollRate: 3.2,
    response: 0.16,
    drift: 0.26,
    halfSpan: 5,
    halfHeight: 1.5,
    mass: 26,
    load: 14,
    slots: { shield: 3, engine: 3, booster: 2, weapon: 3, decoy: 3 },
  },
} satisfies Record<string, ShipSpec>;
export type ShipId = keyof typeof SHIPS;

export const SHIELDS = {
  basic: { id: "basic", name: "Mica S", about: "What every ship leaves the yard with.", price: 0, size: 1, capacity: 100, delay: 3.5, rate: 14, mass: 1 },
  quick: { id: "quick", name: "Mica Q", about: "Smaller, but back in no time.", price: 1400, size: 1, capacity: 90, delay: 1.8, rate: 26, mass: 1 },
  basalt: { id: "basalt", name: "Basalt S", about: "You live through a head-on hit.", price: 2600, size: 2, capacity: 160, delay: 3.8, rate: 18, mass: 2.2 },
  basaltQuick: { id: "basaltQuick", name: "Basalt Q", about: "Big enough, and quick to return.", price: 6200, size: 2, capacity: 145, delay: 1.9, rate: 32, mass: 2 },
  obsidian: { id: "obsidian", name: "Obsidian S", about: "Takes a head-on hit whole. Heavy.", price: 11500, size: 3, capacity: 260, delay: 4, rate: 26, mass: 4.5 },
} satisfies Record<string, ShieldSpec>;

export const ENGINES = {
  ember: { id: "ember", name: "Ember", about: "Runs. That is all it promises.", price: 0, size: 1, speed: 1, thrust: 1, turn: 1, range: 9, mass: 0 },
  emberVane: { id: "emberVane", name: "Ember Vane", about: "Steering jets: tighter turns, same speed.", price: 1800, size: 1, speed: 1, thrust: 1.3, turn: 1.12, range: 9.5, mass: 0.2 },
  kiln: { id: "kiln", name: "Kiln", about: "Faster all the time, brakes harder.", price: 3800, size: 2, speed: 1.1, thrust: 1.4, turn: 1.05, range: 12, mass: 0.8 },
  kilnVane: { id: "kilnVane", name: "Kiln Vane", about: "The one for sharp corners.", price: 7000, size: 2, speed: 1.05, thrust: 1.7, turn: 1.2, range: 10.5, mass: 0.8 },
  forge: { id: "forge", name: "Forge", about: "Too fast for most canyons.", price: 12500, size: 3, speed: 1.2, thrust: 1.9, turn: 1.12, range: 15, mass: 1.6 },
} satisfies Record<string, EngineSpec>;

export const BOOSTERS = {
  flint: { id: "flint", name: "Flint", about: "One good push, then a long wait.", price: 0, size: 1, power: 1, time: 1, refill: 1, mass: 0 },
  flintTank: { id: "flintTank", name: "Flint Tank", about: "The same push, for much longer.", price: 1100, size: 1, power: 1, time: 1.6, refill: 1.1, mass: 0.4 },
  flintPump: { id: "flintPump", name: "Flint Pump", about: "Full again in half the time.", price: 1500, size: 1, power: 1, time: 1, refill: 0.5, mass: 0.1 },
  flare: { id: "flare", name: "Flare", about: "Harder, longer, ready sooner.", price: 4600, size: 2, power: 1.08, time: 1.5, refill: 0.6, mass: 0.6 },
  nova: { id: "nova", name: "Nova", about: "Hold on to something.", price: 9500, size: 3, power: 1.16, time: 1.8, refill: 0.45, mass: 0.9 },
} satisfies Record<string, BoosterSpec>;

const MINT: [number, number, number] = [0.35, 3.2, 2.1];
export const WEAPONS = {
  pulse: { id: "pulse", name: "Pulse", about: "Even fire, easy to learn.", price: 0, size: 1, damage: 12, rate: 9, speed: 720, range: 1000, heat: 0.052, cooling: 0.26, mass: 0, glow: MINT },
  needle: { id: "needle", name: "Needle", about: "A stream of light bolts, fast and easy to aim.", price: 2200, size: 1, damage: 8, rate: 18, speed: 950, range: 1000, heat: 0.024, cooling: 0.3, mass: 0.1, glow: [0.7, 2.6, 3.6] },
  lance: { id: "lance", name: "Lance", about: "One turret, one shot. Make it count.", price: 5400, size: 2, damage: 40, rate: 3.2, speed: 1150, range: 1500, heat: 0.15, cooling: 0.34, mass: 0.6, glow: [3.4, 3.2, 1.3] },
  storm: { id: "storm", name: "Storm", about: "Both barrels, hardly a pause.", price: 8800, size: 2, damage: 15, rate: 14, speed: 800, range: 1100, heat: 0.034, cooling: 0.32, mass: 0.9, glow: [1.2, 3.8, 0.8] },
  anvil: { id: "anvil", name: "Anvil", about: "What the big ships carry, on a small one.", price: 15000, size: 3, damage: 34, rate: 9, speed: 950, range: 1400, heat: 0.05, cooling: 0.36, mass: 1.6, glow: [4.2, 2.6, 0.6] },
} satisfies Record<string, WeaponSpec>;

/** Even the first one has plenty: a flight takes a minute and a half, and it empties in 20 s. */
export const DECOYS = {
  tinder: { id: "tinder", name: "Tinder", about: "Cheap sparks, but a lot of them. Hold the button.", price: 0, size: 1, count: 120, rate: 6, burn: 1.8, lure: 0.14, mass: 0, glow: [4, 1.7, 0.5] },
  crate: { id: "crate", name: "Tinder Crate", about: "The same sparks, more than twice as many.", price: 900, size: 1, count: 270, rate: 8, burn: 1.8, lure: 0.14, mass: 0.5, glow: [4, 1.7, 0.5] },
  magnesia: { id: "magnesia", name: "Magnesia", about: "White hot. A missile has to look twice.", price: 2600, size: 1, count: 160, rate: 8, burn: 2.1, lure: 0.24, mass: 0.3, glow: [4, 3.7, 3.1] },
  phosphor: { id: "phosphor", name: "Phosphor", about: "Burns as hot as an engine, and for longer.", price: 5600, size: 2, count: 210, rate: 10, burn: 2.5, lure: 0.36, mass: 0.7, glow: [3.4, 4, 1.3] },
  mirage: { id: "mirage", name: "Mirage", about: "Each one looks more like your ship than your ship does.", price: 11000, size: 3, count: 260, rate: 12, burn: 2.8, lure: 0.55, mass: 1.3, glow: [1.6, 3, 4.8] },
} satisfies Record<string, DecoySpec>;

/** From the simplest to the best. The better ones come later on the way, and far from home. */
export const MISSILES: readonly MissileSpec[] = [
  { id: "wasp", name: "Wasp", speed: 215, turn: 1, life: 7, damage: 45, wits: 1 },
  { id: "hornet", name: "Hornet", speed: 240, turn: 1.15, life: 8, damage: 58, wits: 1.6 },
  { id: "viper", name: "Viper", speed: 265, turn: 1.3, life: 9, damage: 74, wits: 2.4 },
];

/** What a module works for. */
export type Side = PartKind | "hull";
/** How many of one module go into a ship, if it does not say otherwise. */
export const MOST = 5;

/**
 * A module: small, and a ship takes several of each, as long as it can carry them. This is where a pilot decides what
 * the tonnes are for. Everything here is what one of them adds; the shares are of what the ship or part can do by itself.
 */
export interface UnitSpec extends Item {
  mass: number;
  side: Side;
  /** No more than this many. */
  most?: number;
  /** Points of shield and of hull. */
  capacity?: number;
  hull?: number;
  /** Shares: how fast the shield comes back, speed, thrust, turning, boost tank, damage of a bolt, cooling, flares on board. */
  charge?: number;
  speed?: number;
  thrust?: number;
  turn?: number;
  tank?: number;
  damage?: number;
  cooling?: number;
  flares?: number;
}

export const UNITS = {
  cluster: { id: "cluster", name: "Shield Cluster", about: "25 more points of shield.", price: 900, side: "shield", mass: 1, capacity: 25 },
  charger: { id: "charger", name: "Shield Charger", about: "The shield waits less and fills faster.", price: 800, side: "shield", mass: 0.5, charge: 0.2 },
  plate: { id: "plate", name: "Armour Plate", about: "15 more points of hull, for when the shield is gone.", price: 600, side: "hull", mass: 0.7, hull: 15 },
  turbine: { id: "turbine", name: "Turbine", about: "3% more speed, and it gets there sooner.", price: 1300, side: "engine", mass: 0.8, speed: 0.03, thrust: 0.1 },
  vane: { id: "vane", name: "Steering Vane", about: "4% tighter turns.", price: 1000, side: "engine", mass: 0.3, turn: 0.04 },
  tank: { id: "tank", name: "Boost Tank", about: "15% more boost before it runs dry.", price: 600, side: "booster", mass: 0.5, tank: 0.15 },
  coil: { id: "coil", name: "Gun Coil", about: "10% more damage with every bolt.", price: 1200, side: "weapon", mass: 0.8, damage: 0.1 },
  radiator: { id: "radiator", name: "Radiator", about: "The guns cool 15% faster.", price: 700, side: "weapon", mass: 0.4, cooling: 0.15 },
  magazine: { id: "magazine", name: "Flare Magazine", about: "25% more flares on board.", price: 500, side: "decoy", mass: 0.3, flares: 0.25 },
} satisfies Record<string, UnitSpec>;
export type UnitId = keyof typeof UNITS;
/** How many of each module are in a ship. */
export type Rack = Partial<Record<UnitId, number>>;

/** One ship with its parts in it. `ship` already flies the way its engine and booster make it. */
export interface Loadout {
  ship: ShipSpec;
  shield: ShieldSpec;
  weapon: WeaponSpec;
  decoy: DecoySpec;
  /** Light years in one jump. */
  range: number;
  /** 0 .. 1: how well it answers, under the weight of its parts. */
  agility: number;
  /** Tonnes on board, by what they are for. */
  tonnes: Record<Side, number>;
  /** All its speeds are only this part of what they were: see `gentle`. */
  pace?: number;
}

/** The same ship, slower but as nimble: for thumbs on a small screen. Whoever hunts it is slower too. */
export const gentle = (l: Loadout, pace: number): Loadout => {
  const { ship } = l;
  return { ...l, pace, ship: { ...ship, cruise: ship.cruise * pace, slow: ship.slow * pace, fast: ship.fast * pace, boost: ship.boost * pace } };
};

/** Tonnes on board, all together. In steps of 100 kg, or sums of tenths would not come out even. */
export const weight = ({ tonnes }: Pick<Loadout, "tonnes">): number => Math.round(Object.values(tonnes).reduce((a, b) => a + b, 0) * 10) / 10;

/** Puts a ship together. The specs of ships are for the parts they come with, so those weigh nothing extra. */
export const outfit = (hull: ShipSpec, shield: ShieldSpec, weapon: WeaponSpec, engine: EngineSpec, booster: BoosterSpec, rack: Rack = {}, decoy: DecoySpec = DECOYS.tinder): Loadout => {
  const units = (Object.entries(rack) as [UnitId, number][]).map(([id, n]): [UnitSpec, number] => [UNITS[id], n]);
  const sum = (what: Exclude<keyof UnitSpec, "side" | "most" | keyof Item>): number => units.reduce((a, [u, n]) => a + (u[what] ?? 0) * n, 0);
  const tonnes = { shield: shield.mass, weapon: weapon.mass, engine: engine.mass, booster: booster.mass, decoy: decoy.mass, hull: 0 };
  for (const [u, n] of units) tonnes[u.side] += u.mass * n;
  const extra = weight({ tonnes }) - 1;
  const charge = 1 + sum("charge");
  return {
    ship: {
      ...hull,
      hull: hull.hull + sum("hull"),
      cruise: hull.cruise * (engine.speed + sum("speed")),
      fast: hull.fast * (engine.speed + sum("speed")),
      boost: hull.boost * booster.power,
      boostTime: hull.boostTime * (booster.time + sum("tank")),
      boostRefill: hull.boostRefill * booster.refill,
      thrust: hull.thrust * (engine.thrust + sum("thrust")),
      yawRate: hull.yawRate * (engine.turn + sum("turn")),
      pitchRate: hull.pitchRate * (engine.turn + sum("turn")),
    },
    shield: { ...shield, capacity: shield.capacity + sum("capacity"), delay: shield.delay / charge, rate: shield.rate * charge },
    weapon: { ...weapon, damage: weapon.damage * (1 + sum("damage")), cooling: weapon.cooling * (1 + sum("cooling")) },
    decoy: { ...decoy, count: Math.round(decoy.count * (1 + sum("flares"))) },
    range: engine.range,
    agility: clamp((hull.mass + 1) / (hull.mass + 1 + extra), 0.4, 1),
    tonnes,
  };
};

export const STARTER = outfit(SHIPS.kestrel, SHIELDS.basic, WEAPONS.pulse, ENGINES.ember, BOOSTERS.flint);

const NOT_SOLD = { about: "", price: 0, size: 1, mass: 0 };
/** The enemy's. A little faster than the Kestrel, but it cannot fly as slowly: brake and it shoots past. */
export const RAIDER: Loadout = {
  ship: {
    ...SHIPS.kestrel,
    id: "shrike",
    name: "Shrike",
    hull: 90,
    cruise: 115,
    slow: 74,
    fast: 200,
    boost: 290,
    boostTime: 3,
    yawRate: 1.5,
    pitchRate: 1.3,
    response: 0.15,
  },
  shield: { ...NOT_SOLD, id: "thin", name: "Mica S0", capacity: 130, delay: 5, rate: 9 },
  // Slow bolts that can be seen coming.
  weapon: { ...NOT_SOLD, id: "spitter", name: "Spitter", damage: 8, rate: 6, speed: 440, range: 700, heat: 0.12, cooling: 0.3, glow: [4.2, 0.6, 3.1] },
  decoy: { ...NOT_SOLD, id: "none", name: "None", count: 0, rate: 1, burn: 1, lure: 0, glow: [1, 1, 1] },
  range: 0,
  agility: 1,
  tonnes: { shield: 0, engine: 0, booster: 0, weapon: 0, decoy: 0, hull: 0 },
};

/** What the guns outside the canyon fire, all at once. */
export const PATROL: WeaponSpec = { ...NOT_SOLD, id: "patrol", name: "Patrol", damage: 13, rate: 2.6, speed: 620, range: 760, heat: 0, cooling: 1, glow: [4.2, 0.6, 3.1] };

/** What the turrets fire: slower still, so a pilot who keeps moving is hard to hit. */
export const FLAK: WeaponSpec = { ...NOT_SOLD, id: "flak", name: "Flak", damage: 9, rate: 8, speed: 270, range: 560, heat: 0, cooling: 1, glow: [4.2, 0.6, 3.1] };

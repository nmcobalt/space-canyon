import {
  BOOSTERS,
  DECOYS,
  ENGINES,
  MOST,
  outfit,
  SHIELDS,
  SHIPS,
  UNITS,
  WEAPONS,
  weight,
  type BoosterSpec,
  type DecoySpec,
  type EngineSpec,
  type Item,
  type Loadout,
  type PartKind,
  type PartSpec,
  type Rack,
  type ShieldSpec,
  type ShipId,
  type ShipSpec,
  type UnitId,
  type UnitSpec,
  type WeaponSpec,
} from "./data";

export type Kind = "ship" | PartKind;

/** Everything for sale, cheapest first. The first of each kind is what everybody starts with. */
export const CATALOGUE = {
  ship: Object.values(SHIPS) as ShipSpec[],
  shield: Object.values(SHIELDS) as ShieldSpec[],
  engine: Object.values(ENGINES) as EngineSpec[],
  booster: Object.values(BOOSTERS) as BoosterSpec[],
  weapon: Object.values(WEAPONS) as WeaponSpec[],
  decoy: Object.values(DECOYS) as DecoySpec[],
};
export const MODULES = Object.values(UNITS) as UnitSpec[];
/** How many of it go into one ship. */
export const mostOf = (unit: UnitSpec): number => unit.most ?? MOST;
const PARTS = ["shield", "engine", "booster", "weapon", "decoy"] as const;

type Fit = Record<PartKind, string>;
/** `big`: it does not go into this ship. `heavy`: with it the ship would carry too much. `short`: not enough credits. */
export type State = "fitted" | "owned" | "big" | "heavy" | "short" | "sale";
/** For one more module of a kind. `full`: as many as go in are in. */
export type UnitState = "owned" | "full" | "heavy" | "short" | "sale";

type Saved = Partial<Record<"credits" | "owned" | "ship" | "fits" | "stock" | "racks", unknown>>;

const find = <T extends Item>(list: readonly T[], id: unknown): T | undefined => list.find((i) => i.id === id);

/**
 * The player's credits, ships, parts and modules. Every ship remembers what is fitted in it; what is owned can be in all
 * of them.
 */
export class Garage {
  credits = 0;
  private owned = new Set<string>();
  private current = CATALOGUE.ship[0]!;
  private fits = new Map<string, Fit>();
  private stock: Rack = {};
  private racks = new Map<string, Rack>();

  constructor() {
    for (const kind of ["ship", ...PARTS] as const) this.owned.add(`${kind}:${CATALOGUE[kind][0]!.id}`);
  }

  get ship(): ShipSpec {
    return this.current;
  }

  get shipId(): ShipId {
    return this.current.id as ShipId;
  }

  owns(kind: Kind, item: Item): boolean {
    return this.owned.has(`${kind}:${item.id}`);
  }

  private part<K extends PartKind>(kind: K, ship = this.current): (typeof CATALOGUE)[K][number] {
    const list = CATALOGUE[kind] as (typeof CATALOGUE)[K][number][];
    return find(list, this.fits.get(ship.id)?.[kind]) ?? list[0]!;
  }

  fitted(kind: Kind): Item {
    return kind === "ship" ? this.current : this.part(kind);
  }

  state(kind: Kind, item: Item): State {
    if (this.fitted(kind) === item) return "fitted";
    if (kind !== "ship" && (item as PartSpec).size > this.current.slots[kind]) return "big";
    if (kind !== "ship" && weight(this.loadout(kind, item)) > this.current.load) return "heavy";
    if (this.owns(kind, item)) return "owned";
    return item.price > this.credits ? "short" : "sale";
  }

  /** Fits what is owned, buys and fits what is not. Returns what it did, if anything. */
  take(kind: Kind, item: Item): "bought" | "fitted" | undefined {
    const state = this.state(kind, item);
    if (state !== "sale" && state !== "owned") return undefined;
    if (state === "sale") {
      this.credits -= item.price;
      this.owned.add(`${kind}:${item.id}`);
    }
    if (kind === "ship") {
      const next = item as ShipSpec;
      // A new ship takes over the parts of the last one, as far as they go in.
      if (!this.racks.has(next.id)) this.racks.set(next.id, this.rackFor(next));
      if (!this.fits.has(next.id)) this.fits.set(next.id, this.fitFor(next));
      this.current = next;
    } else this.fits.set(this.current.id, { ...this.fitFor(this.current), [kind]: item.id });
    return state === "sale" ? "bought" : "fitted";
  }

  /** How many of a module are in the ship, and how many the player owns. */
  count(unit: UnitSpec): number {
    return this.racks.get(this.current.id)?.[unit.id as UnitId] ?? 0;
  }

  stocked(unit: UnitSpec): number {
    return this.stock[unit.id as UnitId] ?? 0;
  }

  /** Whether one more of it can go in. */
  unitState(unit: UnitSpec): UnitState {
    if (this.count(unit) >= mostOf(unit)) return "full";
    if (weight(this.with(unit)) > this.current.load) return "heavy";
    if (this.count(unit) < this.stocked(unit)) return "owned";
    return unit.price > this.credits ? "short" : "sale";
  }

  /** One more module into the ship: one that lies in store, or a new one. */
  add(unit: UnitSpec): "bought" | "fitted" | undefined {
    const state = this.unitState(unit);
    if (state !== "sale" && state !== "owned") return undefined;
    if (state === "sale") {
      this.credits -= unit.price;
      this.stock = { ...this.stock, [unit.id]: this.stocked(unit) + 1 };
    }
    this.racks.set(this.current.id, { ...this.racks.get(this.current.id), [unit.id]: this.count(unit) + 1 });
    return state === "sale" ? "bought" : "fitted";
  }

  /** One out of the ship. It stays in store. */
  drop(unit: UnitSpec): boolean {
    const n = this.count(unit);
    if (!n) return false;
    this.racks.set(this.current.id, { ...this.racks.get(this.current.id), [unit.id]: n - 1 });
    return true;
  }

  /** The ship as it would fly with one more of a module, whether or not that goes in. */
  with(unit: UnitSpec): Loadout {
    return this.build(this.current, this.fitFor(this.current), { ...this.racks.get(this.current.id), [unit.id]: this.count(unit) + 1 });
  }

  /** The modules of a ship. One that never had any takes over those of the last one, as far as it can carry them. */
  private rackFor(ship: ShipSpec): Rack {
    return this.racks.get(ship.id) ?? this.trim(ship, this.fitFor(ship), this.racks.get(this.current.id) ?? {});
  }

  /** One of each in turn, for as long as there is weight left. */
  private trim(ship: ShipSpec, fit: Fit, want: Rack): Rack {
    let rack: Rack = {};
    for (let i = 1; i <= MOST; i++)
      for (const { id } of MODULES as { id: UnitId }[]) {
        if ((want[id] ?? 0) < i || (rack[id] ?? 0) !== i - 1) continue;
        const more = { ...rack, [id]: i };
        if (weight(this.build(ship, fit, more)) <= ship.load) rack = more;
      }
    return rack;
  }

  private build(ship: ShipSpec, fit: Fit, rack: Rack, kind?: Kind, item?: Item): Loadout {
    const get = <K extends PartKind>(k: K): (typeof CATALOGUE)[K][number] => {
      if (k === kind) return item as (typeof CATALOGUE)[K][number];
      const list = CATALOGUE[k] as (typeof CATALOGUE)[K][number][];
      return find(list, fit[k]) ?? list[0]!;
    };
    return outfit(ship, get("shield"), get("weapon"), get("engine"), get("booster"), rack, get("decoy"));
  }

  private fitFor(ship: ShipSpec): Fit {
    const from = this.fits.has(ship.id) ? ship : this.current;
    return Object.fromEntries(
      PARTS.map((kind) => {
        const part = this.part(kind, from);
        return [kind, part.size <= ship.slots[kind] ? part.id : CATALOGUE[kind][0]!.id];
      }),
    ) as Fit;
  }

  /** The ship as it flies. With `kind` and `item`: as it would fly with that instead. */
  loadout(kind?: Kind, item?: Item): Loadout {
    const ship = kind === "ship" ? (item as ShipSpec) : this.current;
    return this.build(ship, this.fitFor(ship), this.rackFor(ship), kind, item);
  }

  save(): string {
    return JSON.stringify({ credits: this.credits, owned: [...this.owned], ship: this.current.id, fits: Object.fromEntries(this.fits), stock: this.stock, racks: Object.fromEntries(this.racks) });
  }

  /** Reads what `save` wrote. Whatever makes no sense is left out, and what is left still flies. */
  static load(text: string | null): Garage {
    const g = new Garage();
    let data: Saved | null = null;
    try {
      data = JSON.parse(text ?? "null") as Saved | null;
    } catch {
      // Not ours, or cut short: start afresh.
    }
    if (!data || typeof data !== "object") return g;
    if (Number.isFinite(data.credits)) g.credits = Math.max(0, Math.floor(data.credits as number));
    if (Array.isArray(data.owned))
      for (const key of data.owned) {
        const [kind, id] = String(key).split(":");
        if (kind && kind in CATALOGUE && find<Item>(CATALOGUE[kind as Kind], id)) g.owned.add(`${kind}:${id}`);
      }
    const ship = find(CATALOGUE.ship, data.ship);
    if (ship && g.owns("ship", ship)) g.current = ship;
    const fits = (data.fits && typeof data.fits === "object" ? data.fits : {}) as Record<string, Partial<Fit> | undefined>;
    for (const s of CATALOGUE.ship) {
      const saved = fits[s.id];
      if (!saved || !g.owns("ship", s)) continue;
      g.fits.set(
        s.id,
        Object.fromEntries(
          PARTS.map((kind) => {
            const part = find<PartSpec>(CATALOGUE[kind], saved[kind]);
            return [kind, part && g.owns(kind, part) && part.size <= s.slots[kind] ? part.id : CATALOGUE[kind][0]!.id];
          }),
        ) as Fit,
      );
    }
    const counts = (from: unknown, most: (id: UnitId) => number): Rack => {
      const said = (from && typeof from === "object" ? from : {}) as Record<string, unknown>;
      const rack: Rack = {};
      for (const { id } of MODULES as { id: UnitId }[]) {
        const n = Math.min(most(id), Math.floor(Number(said[id])));
        if (n > 0) rack[id] = n;
      }
      return rack;
    };
    g.stock = counts(data.stock, (id) => mostOf(UNITS[id]));
    const racks = (data.racks && typeof data.racks === "object" ? data.racks : {}) as Record<string, unknown>;
    for (const s of CATALOGUE.ship)
      if (racks[s.id] && g.owns("ship", s)) g.racks.set(s.id, g.trim(s, g.fitFor(s), counts(racks[s.id], (id) => g.stock[id] ?? 0)));
    return g;
  }
}

export interface Stat {
  name: string;
  /** For people to read, and 0 .. 1 of the best there is. */
  text: string;
  part: number;
  /** Whether less is better. */
  less?: boolean;
  value: number;
}

/** What a ship can do, in the order a pilot asks. */
export const statsOf = ({ ship, shield, weapon, decoy, agility, range }: Loadout): Stat[] => {
  const stat = (name: string, value: number, best: number, unit: string, digits = 0): Stat => ({
    name,
    value,
    text: `${value.toFixed(digits)} ${unit}`.trim(),
    part: Math.min(1, value / best),
  });
  /** Fire that can be kept up, heat included. */
  const steady = Math.min(weapon.rate, weapon.cooling / weapon.heat) * weapon.damage;
  return [
    stat("Shield", shield.capacity, 385, ""),
    { ...stat("Shield back after", shield.delay + shield.capacity / shield.rate, 19, "s", 1), less: true },
    stat("Hull", ship.hull, 225, ""),
    stat("Cruise", ship.cruise * 3.6, 603, "km/h"),
    stat("Top speed", ship.fast * 3.6, 1045, "km/h"),
    stat("Turning", (ship.yawRate * agility * 180) / Math.PI, 145, "°/s"),
    stat("Jump", range, 15, "ly", 1),
    stat("Boost", ship.boost * 3.6, 1400, "km/h"),
    stat("Boost lasts", ship.boostTime, 10.2, "s", 1),
    { ...stat("Boost back after", ship.boostRefill, 10, "s", 1), less: true },
    stat("Firepower", weapon.rate * weapon.damage, 459, "/s"),
    stat("Without a pause", steady, 429, "/s"),
    stat("Flares", decoy.count, 608, ""),
    // What the simplest missile makes of one second of them.
    stat("Flares fool", (1 - (1 - decoy.lure) ** decoy.rate) * 100, 100, "%"),
  ];
};

import { weight, type Item, type Loadout, type PartKind, type PartSpec, type ShipSpec, type Side, type UnitSpec } from "./core/data";
import { CATALOGUE, MODULES, mostOf, statsOf, type Garage, type Kind, type State, type UnitState } from "./core/garage";
import { clamp } from "./core/noise";
import type { MenuKey } from "./input";

type Shelf = Kind | "unit";
const TABS: [Shelf, string][] = [
  ["ship", "Ships"],
  ["shield", "Shields"],
  ["engine", "Engines"],
  ["booster", "Boost"],
  ["weapon", "Weapons"],
  ["decoy", "Flares"],
  ["unit", "Modules"],
];
const WORD: Record<PartKind, string> = { shield: "shield", engine: "engine", booster: "boost", weapon: "weapon", decoy: "flare dispenser" };
/** What the tonnes are for: the order and the colours of the bar. */
const SIDES: [Side, string, string][] = [
  ["shield", "Shield", "#6fc7ff"],
  ["hull", "Armour", "#c9c2b4"],
  ["engine", "Engine", "#ffb45e"],
  ["booster", "Boost", "#ffe08a"],
  ["weapon", "Weapons", "#ff8566"],
  ["decoy", "Flares", "#b9a5ff"],
];
const tons = (n: number): string => `${n.toFixed(1)} t`;
const money = (n: number): string => n.toLocaleString("en");

const el = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, ...inside: (Node | string)[]): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (className) e.className = className;
  e.append(...inside);
  return e;
};

/** The hangar on screen: a list to walk through, and what the ship would become with what is picked there. */
export class Shop {
  readonly root = el("hangar");
  private garage!: Garage;
  private kind: Shelf = "ship";
  private pick = 0;
  private pad = false;
  private tabs: HTMLButtonElement[];
  private list = el("items");
  private buy = el<HTMLButtonElement>("take");
  private out = el<HTMLButtonElement>("drop");

  constructor(
    private done: (what: "bought" | "fitted") => void,
    private no: () => void,
    leave: () => void,
  ) {
    this.tabs = TABS.map(([kind, name]) => {
      const b = make("button", "", name);
      b.type = "button";
      b.id = `tab-${kind}`;
      b.role = "tab";
      b.addEventListener("click", () => this.show(kind));
      return b;
    });
    el("tabs").append(...this.tabs);
    this.buy.addEventListener("click", () => this.take());
    this.out.addEventListener("click", () => this.drop());
    el("legend").append(
      ...SIDES.map(([, name, color]) => {
        const s = make("span", "", name);
        s.style.setProperty("--of", color);
        return s;
      }),
    );
    el("leave").addEventListener("click", leave);
  }

  open(garage: Garage, pad: boolean): void {
    this.garage = garage;
    this.pad = pad;
    this.root.hidden = false;
    this.show(this.kind);
    this.focus();
  }

  close(): void {
    this.root.hidden = true;
  }

  /** The ship to stand on the plate: the one picked in the list, or the player's own. */
  get shown(): ShipSpec {
    return this.kind === "ship" ? CATALOGUE.ship[this.pick]! : this.garage.ship;
  }

  /** How much of the window its two panels cover: from the left, from the right, from below. */
  get covers(): [number, number, number] {
    const [a, b] = [...this.root.children].map((c) => c.getBoundingClientRect());
    const w = window.innerWidth;
    // On a small screen the ship stands above them.
    return a!.right > b!.left - 40 ? [0, 0, clamp(1 - a!.top / window.innerHeight, 0, 0.66)] : [a!.right / w, 1 - b!.left / w, 0];
  }

  key(k: MenuKey): void {
    const at = TABS.findIndex(([kind]) => kind === this.kind);
    const turn = k === "prev" || k === "left" ? -1 : k === "next" || k === "right" ? 1 : 0;
    if (turn) {
      this.show(TABS[(at + turn + TABS.length) % TABS.length]![0]);
      this.focus();
    } else if (k === "up" || k === "down") {
      const n = this.stock.length;
      this.pick = (this.pick + (k === "up" ? n - 1 : 1)) % n;
      this.focus();
    } else if (k === "accept") this.take();
    else if (k === "course") this.drop();
  }

  /** Everything on the shelf that is shown. */
  private get stock(): readonly Item[] {
    return this.kind === "unit" ? MODULES : CATALOGUE[this.kind];
  }

  /** What was used last, a gamepad or not, decides which keys are shown. */
  hint(pad: boolean): void {
    if (pad === this.pad) return;
    this.pad = pad;
    this.draw();
  }

  private focus(): void {
    (this.list.children[this.pick] as HTMLElement | undefined)?.focus();
  }

  private show(kind: Shelf): void {
    this.kind = kind;
    this.pick = kind === "unit" ? 0 : (CATALOGUE[kind] as readonly unknown[]).indexOf(this.garage.fitted(kind));
    this.list.setAttribute("aria-labelledby", `tab-${kind}`);
    this.tabs.forEach((b, i) => {
      const on = TABS[i]![0] === kind;
      b.ariaSelected = String(on);
      b.tabIndex = on ? 0 : -1;
      if (on) b.scrollIntoView({ block: "nearest", inline: "nearest" });
    });
    this.list.replaceChildren(
      ...this.stock.map((_, i) => {
        const b = make("button", "item");
        b.type = "button";
        b.addEventListener("focus", () => this.choose(i));
        // A mouse only picks here: buying is the big button. Enter on the list does it at once.
        b.addEventListener("click", (e) => (e.detail === 0 ? this.take() : this.choose(i)));
        return b;
      }),
    );
    this.draw();
  }

  private choose(i: number): void {
    this.pick = i;
    this.draw();
  }

  private take(): void {
    const did = this.kind === "unit" ? this.garage.add(MODULES[this.pick]!) : this.garage.take(this.kind, CATALOGUE[this.kind][this.pick]!);
    if (did) this.done(did);
    else this.no();
    this.draw();
  }

  /** One module out of the ship. */
  private drop(): void {
    if (this.kind !== "unit") return;
    if (this.garage.drop(MODULES[this.pick]!)) this.done("fitted");
    else this.no();
    this.draw();
  }

  private draw(): void {
    const { garage, kind } = this;
    el("wallet").textContent = `${money(garage.credits)} credits`;
    if (kind === "unit") this.module(MODULES[this.pick]!);
    else this.part(kind, CATALOGUE[kind][this.pick]!);
    el("leave").replaceChildren("Back", make("kbd", "", this.pad ? "B" : "Esc"));
    el("tabkeys").textContent = this.pad ? "LB RB" : "← →";
  }

  private row(i: number, name: string, small: string, state: string, right: Node | string): void {
    const b = this.list.children[i] as HTMLElement;
    b.className = `item ${state}`;
    b.ariaCurrent = i === this.pick ? "true" : null;
    b.replaceChildren(make("strong", "", name), make("span", "class", small), make("span", "state", right));
  }

  private button(text: string, can: boolean): void {
    this.buy.ariaDisabled = String(!can);
    this.buy.replaceChildren(text, ...(can ? [make("kbd", "", this.pad ? "A" : "Enter")] : []));
  }

  private part(kind: Kind, item: Item): void {
    const { garage } = this;
    const label = (s: State, price: number): string =>
      s === "fitted" ? (kind === "ship" ? "Your ship" : "Fitted") : s === "owned" ? "Owned" : s === "big" ? "Too big" : s === "heavy" ? "Too heavy" : money(price);
    CATALOGUE[kind].forEach((it, i) => {
      const s = garage.state(kind, it);
      const small = kind === "ship" ? `Carries ${tons((it as ShipSpec).load)}` : `Class ${(it as PartSpec).size} · ${tons((it as PartSpec).mass)}`;
      this.row(i, it.name, small, s, label(s, it.price));
    });

    el("name").textContent = item.name;
    el("about").textContent = item.about;
    const { slots } = kind === "ship" ? (item as ShipSpec) : garage.ship;
    el("slots").textContent =
      kind === "ship"
        ? `Takes shields up to class ${slots.shield}, engines ${slots.engine}, boost ${slots.booster}, weapons ${slots.weapon}, flares ${slots.decoy}.`
        : `The ${garage.ship.name} takes a ${WORD[kind]} up to class ${slots[kind]}.`;
    const then = garage.loadout(kind, item);
    this.compare(then);

    const state = garage.state(kind, item);
    const text = {
      fitted: kind === "ship" ? "This is your ship" : "Fitted",
      owned: kind === "ship" ? "Fly this one" : "Fit it",
      big: `Too big for the ${garage.ship.name}`,
      heavy: `${tons(weight(then) - then.ship.load)} too heavy`,
      short: `${money(item.price - garage.credits)} credits short`,
      sale: `Buy for ${money(item.price)}`,
    }[state];
    this.button(text, state === "sale" || state === "owned");
    this.out.hidden = true;
  }

  private module(unit: UnitSpec): void {
    const { garage } = this;
    MODULES.forEach((u, i) => {
      const [inside, all] = [garage.count(u), garage.stocked(u)];
      const pips = make("span", "pips", ...Array.from({ length: mostOf(u) }, (_, n) => make("i", n < inside ? "in" : n < all ? "store" : "")));
      pips.role = "img";
      pips.ariaLabel = `${inside} fitted, ${all - inside} in store`;
      this.row(i, u.name, `${tons(u.mass)} · ${money(u.price)}`, garage.unitState(u), pips);
    });

    const [inside, all] = [garage.count(unit), garage.stocked(unit)];
    el("name").textContent = unit.name;
    el("about").textContent = unit.about;
    el("slots").textContent = `${inside} of ${mostOf(unit)} in the ${garage.ship.name}${all > inside ? `, ${all - inside} more in store` : ""}.`;
    const then = garage.with(unit);
    const state = garage.unitState(unit);
    this.compare(state === "full" ? garage.loadout() : then);
    const text: Record<UnitState, string> = {
      owned: "Fit one more",
      full: "No more of these go in",
      heavy: `${tons(weight(then) - then.ship.load)} too heavy`,
      short: `${money(unit.price - garage.credits)} credits short`,
      sale: `Buy one for ${money(unit.price)}`,
    };
    this.button(text[state], state === "sale" || state === "owned");
    this.out.hidden = !inside;
    this.out.replaceChildren("Take one out", make("kbd", "", this.pad ? "X" : "C"));
  }

  /** What the ship can do and carries now, and what it would be with what is picked. */
  private compare(next: Loadout): void {
    const own = this.garage.loadout();
    const now = statsOf(own);
    el("stats").replaceChildren(
      ...statsOf(next).flatMap((s, i) => {
        const was = now[i]!;
        const same = was.text === s.text;
        const better = s.less ? s.value < was.value : s.value > was.value;
        const bar = make("span", "bar");
        bar.style.setProperty("--was", String(was.part));
        bar.style.setProperty("--now", String(s.part));
        const value = make("dd", same ? "" : better ? "better" : "worse", bar, make("span", "value", same ? s.text : `${was.text} ${better ? "▲" : "▼"} ${s.text}`));
        return [make("dt", "", s.name), value];
      }),
    );
    const { load } = next.ship;
    const all = weight(next);
    el("load").className = all > load ? "over" : "";
    el("tonnes").textContent = `${weight(own) === all ? "" : `${weight(own).toFixed(1)} → `}${all.toFixed(1)} of ${tons(load)}`;
    el("shares").replaceChildren(
      ...SIDES.filter(([side]) => next.tonnes[side] > 0).map(([side, , color]) => {
        const i = make("i", "");
        i.style.setProperty("--of", color);
        i.style.width = `${(next.tonnes[side] / Math.max(load, all)) * 100}%`;
        return i;
      }),
    );
  }
}

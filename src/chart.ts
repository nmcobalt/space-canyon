import { between, kindOf, SOL, SYSTEMS, type Route, type System, type Voyage } from "./core/galaxy";
import type { CourseKind } from "./core/course";
import { clamp } from "./core/noise";
import { homeOf, worldNamed, worldsOf, type Body } from "./core/worlds";
import type { MenuKey } from "./input";
import { Orrery, swatch } from "./render/orrery";
import { StarMap } from "./render/starmap";

const el = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, ...inside: (Node | string)[]): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (className) e.className = className;
  e.append(...inside);
  return e;
};
const money = (n: number): string => n.toLocaleString("en");
const LABELS = 22;
/** Seconds of one jump, and of a whole journey at most. */
const JUMP = 0.8;
const JOURNEY = 4;

/** A place, and which of its courses to fly. */
export interface Trip {
  to: System;
  world: Body;
  act: CourseKind;
}
const ACTS: Record<CourseKind, string> = { canyon: "Canyon", moon: "Canyon", ice: "Canyon", cave: "Cave", trench: "Outside", shaft: "Inside" };
/** The same course at another place, as near as it gets. Where there is none, the wish stays. */
const likeIt = (act: CourseKind, all: readonly CourseKind[]): CourseKind => (all.includes(act) ? act : (all.find((a) => ACTS[a] === ACTS[act]) ?? all[0] ?? act));

/**
 * The galaxy map on screen: stars to walk between, what is known about one, and the way there. From a star it goes in to
 * its planets, and there one says what to do.
 */
export class Chart {
  readonly root = el("chart");
  readonly map = new StarMap();
  private voyage!: Voyage;
  private purse!: { credits: number };
  private range = 0;
  private pick: System = SOL;
  private near: System[] = [];
  private way?: Route;
  private pad = false;
  private touch = false;
  /** At the planets of the picked star, not out among the stars. */
  private inside = false;
  private orrery = new Orrery();
  private world!: Body;
  private act: CourseKind = "canyon";
  private trip?: Trip;
  private labels = el("labels");
  private jump = el<HTMLButtonElement>("jump");
  private names: HTMLElement[] = [];
  private named: System[] = [];
  private nameIn = 0;
  private here = make("div", "here");
  private mark = make("div", "mark");
  /** The stars of the journey that is under way, the start included, and seconds since it began. */
  private stops: System[] = [];
  private flown = 0;
  private landed = 0;

  constructor(
    canvas: HTMLCanvasElement,
    /** Pays and sets off, or returns nothing. */
    private go: (trip: Trip) => Route | undefined,
    private hop: () => void,
    private arrive: (trip: Trip) => void,
    private leave: () => void,
  ) {
    const { labels } = this;
    for (let i = 0; i < LABELS; i++) this.names.push(labels.appendChild(make("span", "")));
    labels.append(this.here, this.mark);
    this.jump.addEventListener("click", () => this.enter());
    el("unmap").addEventListener("click", () => {
      if (!this.back()) this.leave();
    });

    // The mouse or a finger turns the map and picks stars. The wheel or two fingers zoom.
    const fingers = new Map<number, { x: number; y: number }>();
    const apart = (): number => {
      const [a, b] = [...fingers.values()];
      return Math.max(1, Math.hypot(a!.x - b!.x, a!.y - b!.y));
    };
    let from: { x: number; y: number; moved: number } | undefined;
    canvas.addEventListener("pointerdown", (e) => {
      if (this.root.hidden || this.busy) return;
      if (fingers.size > 1) return;
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      // Whoever puts a second finger down wants no star any more.
      from = { x: e.clientX, y: e.clientY, moved: fingers.size > 1 ? 99 : 0 };
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener("pointermove", (e) => {
      if (this.root.hidden) return;
      const finger = fingers.get(e.pointerId);
      if (!from || !finger) {
        canvas.style.cursor = this.view.under(e.clientX, e.clientY) ? "pointer" : "grab";
        return;
      }
      const was = fingers.size > 1 ? apart() : 0;
      // Two fingers turn it together, each by a half.
      const [dx, dy] = [(e.clientX - finger.x) / fingers.size, (e.clientY - finger.y) / fingers.size];
      [finger.x, finger.y] = [e.clientX, e.clientY];
      from.moved += Math.hypot(dx, dy);
      this.view.turn(-dx * 0.006, dy * 0.006);
      if (was) this.view.zoom(was / apart());
    });
    canvas.addEventListener("pointerup", (e) => {
      // A fingertip is wider than the point of an arrow, and never quite still.
      const [still, reach] = e.pointerType === "touch" ? [14, 40] : [6, undefined];
      if (from && fingers.has(e.pointerId) && from.moved < still && !this.busy) {
        if (this.inside) {
          const w = this.orrery.under(e.clientX, e.clientY, reach);
          if (w) this.look(w);
        } else {
          const s = this.map.under(e.clientX, e.clientY, reach);
          if (s) this.choose(s);
        }
      }
      drop(e);
    });
    const drop = (e: PointerEvent): void => {
      fingers.delete(e.pointerId);
      if (!fingers.size) from = undefined;
    };
    canvas.addEventListener("pointercancel", drop);
    canvas.addEventListener("lostpointercapture", drop);
    canvas.addEventListener("wheel", (e) => {
      if (!this.root.hidden) this.view.zoom(Math.exp(clamp(e.deltaY, -120, 120) * 0.0016));
    }, { passive: true });
    this.canvas = canvas;
  }
  private canvas: HTMLCanvasElement;

  /** What is in the middle of the screen. */
  get view(): StarMap | Orrery {
    return this.inside ? this.orrery : this.map;
  }

  get busy(): boolean {
    return this.stops.length > 0;
  }

  open(voyage: Voyage, purse: { credits: number }, range: number, pad: boolean): void {
    Object.assign(this, { voyage, purse, range, pad });
    this.root.hidden = false;
    this.out();
    this.settle();
    this.map.centre(voyage.at, true);
    this.choose(voyage.at);
    this.jump.focus();
  }

  close(): void {
    this.root.hidden = true;
    this.canvas.style.cursor = "";
  }

  /** The map as it is from the star where the player is. */
  private settle(): void {
    const { voyage, range, map } = this;
    this.near = SYSTEMS.filter((s) => s !== voyage.at && between(s, voyage.at) <= range).sort((a, b) => between(a, voyage.at) - between(b, voyage.at));
    map.light((s) => s === voyage.at || !!voyage.route(s, range));
    map.range(voyage.at, range);
    this.list();
  }

  /** The list on the left: the stars within one jump, or the places at one star. */
  private list(): void {
    const { voyage, range } = this;
    const button = (className: string, inside: Node[], on: () => void, go: () => void): HTMLButtonElement => {
      const b = make("button", className, ...inside);
      b.type = "button";
      b.addEventListener("focus", on);
      b.addEventListener("click", (e) => (e.detail === 0 ? go() : on()));
      return b;
    };
    el("chart-title").textContent = this.inside ? this.pick.name : "Galaxy map";
    if (this.inside) {
      const all = worldsOf(this.pick);
      el("within-title").textContent = `${all.length} places, from the inside out`;
      el("within").replaceChildren(
        ...all.map((w) => button("item world", [this.ball(w), make("strong", "", w.name), make("span", "class", w.type), make("span", "state", w.courses.length ? "" : "Nothing to fly")], () => this.look(w), () => this.start())),
      );
      return;
    }
    el("within-title").textContent = `Within one jump (${range} ly)`;
    el("within").replaceChildren(
      ...this.near.slice(0, 30).map((s) => button("item", [make("strong", "", s.name), make("span", "class", this.short(s)), make("span", "state", `${between(s, voyage.at).toFixed(1)} ly`)], () => this.choose(s), () => this.enter())),
    );
  }

  private ball(w: Body): HTMLElement {
    const e = make("span", `ball${w.around ? " moon" : ""}${w.rings ? " ringed" : ""}${w.ground ? "" : " hull"}`);
    e.style.setProperty("--of", swatch(w, this.pick));
    return e;
  }

  private short(s: System): string {
    const n = s.planets.length;
    return [n ? `${n} planet${n > 1 ? "s" : ""}` : "", s.ship ? "giant ship" : "", this.voyage.seen.has(s) ? "visited" : ""].filter(Boolean).join(", ").replace(/^./, (c) => c.toUpperCase()) || kindOf(s);
  }

  key(k: MenuKey): void {
    if (this.busy) return;
    if (this.inside) {
      const all = worldsOf(this.pick);
      const by = { up: -1, prev: -1, down: 1, next: 1 }[k as string];
      if (by) {
        this.look(all[(all.indexOf(this.world) + by + all.length) % all.length]!);
        el("within").children[all.indexOf(this.world)]?.scrollIntoView({ block: "nearest" });
      } else if (k === "left" || k === "right") {
        const acts = this.world.courses;
        if (acts.length) this.act = acts[(acts.indexOf(this.act) + (k === "left" ? acts.length - 1 : 1)) % acts.length]!;
        this.draw();
      } else if (k === "accept") this.start();
      if (by || k === "left" || k === "right") this.lit();
      return;
    }
    const step = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[k as string];
    if (step) {
      const s = this.map.towards(this.pick, step[0]!, step[1]!);
      if (s) this.choose(s);
      this.jump.focus();
    } else if (k === "prev" || k === "next") {
      const at = this.near.indexOf(this.pick);
      const n = this.near.length;
      if (n) this.choose(this.near[at < 0 ? (k === "next" ? 0 : n - 1) : (at + (k === "next" ? 1 : n - 1)) % n]!);
      this.jump.focus();
    } else if (k === "accept") this.enter();
    else if (k === "hangar") this.choose(this.voyage.at);
  }

  /** In to the planets of the picked star. */
  private enter(): void {
    if (this.busy || this.inside) return;
    const { pick: s, voyage } = this;
    this.inside = true;
    this.root.classList.add("inside");
    this.labels.classList.add("close");
    this.orrery.show(s);
    this.world = (s === voyage.at ? worldNamed(s, voyage.world) : undefined) ?? homeOf(s);
    this.act = likeIt(this.act, this.world.courses);
    this.orrery.focus(this.world, true);
    this.list();
    this.draw();
    this.lit();
  }

  /** Out to the stars again, or nothing if it is there already. */
  back(): boolean {
    if (!this.inside || this.busy) return this.busy;
    this.out();
    this.list();
    this.draw();
    this.jump.focus();
    return true;
  }

  private out(): void {
    this.inside = false;
    this.root.classList.remove("inside");
    this.labels.classList.remove("close");
    this.nameIn = 0;
  }

  private look(w: Body): void {
    if (this.busy || w === this.world) return;
    this.world = w;
    this.act = likeIt(this.act, w.courses);
    this.orrery.focus(w);
    this.draw();
  }

  /** The chosen thing to do has the focus: Enter does it. */
  private lit(): void {
    el("acts").querySelector<HTMLElement>("[aria-current]")?.focus();
  }

  hint(pad: boolean, touch: boolean): void {
    if (pad === this.pad && touch === this.touch) return;
    this.pad = pad;
    this.touch = touch;
    this.draw();
  }

  private choose(s: System): void {
    if (this.busy) return;
    this.pick = s;
    this.map.centre(s);
    this.draw();
  }

  private draw(): void {
    const { pick: s, voyage, purse, map } = this;
    const at = voyage.at;
    this.way = voyage.route(s, this.range);
    const { way } = this;
    const can = !!way && way.price <= purse.credits;
    map.route(way ? [at, ...way.stops] : s === at ? [] : [at, s], can);
    map.stand([...new Set([at, s, SOL, ...this.near])]);
    this.nameIn = 0;

    el("purse").textContent = `${money(purse.credits)} credits`;
    el("unmap").replaceChildren(this.inside ? "Back to the stars" : "Back", make("kbd", "", this.pad ? "B" : "Esc"));
    el("credit").hidden = el("worlds").hidden = this.jump.hidden = this.inside;
    el("acts").hidden = !this.inside;
    const fare = s === at ? "" : !way ? "Too far for this engine" : can ? `Jump: ${money(way.price)} credits` : `Jump: ${money(way.price - purse.credits)} credits short`;
    el("fare").textContent = fare;
    if (this.inside) {
      this.drawWorld(s === at || can);
      return;
    }
    [...el("within").children].forEach((b, i) => (b.ariaCurrent = this.near[i] === s ? "true" : null));
    el("star").textContent = s.name;
    el("alias").textContent = [s.other, `${kindOf(s)}${s.count > 1 ? `, ${s.count} stars together` : ""}`].filter(Boolean).join(". ") + ".";
    const light = s.light >= 0.1 ? `${+s.light.toPrecision(2)} × the Sun` : `1/${money(+(1 / s.light).toPrecision(2))} of the Sun`;
    const facts: [string, string][] = [
      ["From the Sun", s === SOL ? "0 ly" : `${s.far.toFixed(1)} ly`],
      ["Light", s === SOL ? "1" : light],
      ["Pay", s.pay > 1.005 ? `+${Math.round((s.pay - 1) * 100)}%` : "Normal"],
      ["Danger", ["Low", "Fair", "High", "Extreme"][Math.min(3, Math.floor(s.danger * 4))]!],
    ];
    if (s !== at && way) facts.push(["Way there", `${way.stops.length} jump${way.stops.length > 1 ? "s" : ""}, ${way.length.toFixed(1)} ly`]);
    this.tell(facts);
    el("worlds").replaceChildren(
      ...worldsOf(s).map((w) => make("li", "", this.ball(w), make("div", "", make("strong", "", w.name), make("div", "class", [w.type, w.ground ? `air: ${w.air.toLowerCase()}` : ""].filter(Boolean).join(", "))))),
    );
    if (s === at) el("fare").textContent = "You are here";
    this.jump.replaceChildren("Choose a planet", make("kbd", "", this.pad ? "A" : "Enter"));
    el("maphelp").textContent = this.touch ? "Tap a star. Drag: turn. Two fingers: zoom." : this.pad ? "Left stick: next star. Right stick: turn. RT / LT: zoom. LB / RB: stars within one jump." : "Arrows: next star. Drag: turn. Wheel or R / F: zoom.";
  }

  private tell(facts: [string, string][]): void {
    el("facts").replaceChildren(...facts.flatMap(([a, b]) => [make("dt", "", a), make("dd", "", b)]));
  }

  /** What is known of one place, and what can be done there. */
  private drawWorld(can: boolean): void {
    const { world: w, pick: s } = this;
    const all = worldsOf(s);
    [...el("within").children].forEach((b, i) => (b.ariaCurrent = all[i] === w ? "true" : null));
    el("star").textContent = w.name;
    el("alias").textContent = `${w.type}${w.around ? `, goes round ${w.around}` : ""}.`;
    const facts: [string, string][] = [[w.ground ? "Atmosphere" : "Air", w.air]];
    if (w.ground) facts.push(["Size", w.size ? `${+w.size.toFixed(2)} × the Earth` : "Not measured"], ["Warmth", w.heat ? `${money(Math.round(w.heat - 273))} °C` : "Not measured"]);
    facts.push(["Ground", !w.ground ? "None, a hull" : w.courses.length ? "Rock or ice, with a way through" : "None: nothing to fly here"]);
    if (w.ground && s !== SOL) facts.push(["Known", w.real ? "Real planet. Air and ground are a guess" : "Made up for the game"]);
    this.tell(facts);
    el("acts").replaceChildren(
      ...w.courses.map((act) => {
        const b = make("button", "take", ACTS[act]);
        b.type = "button";
        b.ariaDisabled = String(!can);
        if (act === this.act) {
          b.ariaCurrent = "true";
          b.append(make("kbd", "", this.pad ? "A" : "Enter"));
        }
        b.addEventListener("click", () => {
          this.act = act;
          this.start();
        });
        return b;
      }),
    );
    el("maphelp").textContent = this.touch ? "Tap a place, then what to fly there. Drag: turn. Two fingers: zoom." : this.pad ? "Left stick or D-pad: up and down for the place, left and right for what to do. Right stick: turn. RT / LT: zoom." : "Arrows: up and down for the place, left and right for what to do. Drag: turn. Wheel: zoom.";
  }

  private start(): void {
    if (this.busy || !this.inside || !this.world.courses.length) return;
    const from = this.voyage.at;
    const trip: Trip = { to: this.pick, world: this.world, act: this.act };
    const route = this.go(trip);
    if (!route) {
      this.draw();
      this.lit();
      return;
    }
    if (!route.stops.length) {
      this.arrive(trip);
      return;
    }
    this.trip = trip;
    this.out();
    this.stops = [from, ...route.stops];
    this.flown = 0;
    this.landed = 0;
    this.root.classList.add("flying");
    this.hop();
  }

  /** What the two panels cover: from the left, from the right, from below. */
  private get covers(): [number, number, number] {
    if (this.busy) return [0, 0, 0];
    const [a, b] = [...this.root.querySelectorAll(".stock, .sheet")].map((c) => c.getBoundingClientRect());
    const w = window.innerWidth;
    return a!.right > b!.left - 40 ? [0, 0, clamp(1 - a!.top / window.innerHeight, 0, 0.66)] : [a!.right / w, 1 - b!.left / w, 0];
  }

  /** `zoom` above 0 goes nearer. */
  update(dt: number, look: { x: number; y: number }, zoom: number): void {
    const { map } = this;
    if (this.inside) {
      const { orrery } = this;
      orrery.turn(look.x * dt * 2.2, look.y * dt * 1.6);
      if (zoom) orrery.zoom(Math.exp(-zoom * dt * 1.8));
      orrery.update(dt, window.innerWidth, window.innerHeight, this.covers);
      this.writeWorlds();
      return;
    }
    let rush = 0;
    if (this.busy) {
      const n = this.stops.length - 1;
      const each = Math.min(JUMP, JOURNEY / n);
      this.flown += dt;
      const t = Math.min(n, this.flown / each);
      const i = Math.min(n - 1, Math.floor(t));
      if (i > this.landed) {
        this.landed = i;
        this.hop();
      }
      const f = t - i;
      const k = f * f * (3 - 2 * f);
      const [a, b] = [this.stops[i]!, this.stops[i + 1]!];
      map.centre({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k });
      rush = t < n ? Math.sin(Math.PI * f) ** 0.6 : 0;
      if (this.flown > each * n + 0.45) {
        this.stops = [];
        this.root.classList.remove("flying");
        this.arrive(this.trip!);
        return;
      }
    } else {
      map.turn(look.x * dt * 2.2, look.y * dt * 1.6);
      if (zoom) map.zoom(Math.exp(-zoom * dt * 1.8));
    }
    map.update(dt, window.innerWidth, window.innerHeight, this.covers, rush);
    this.write(dt);
  }

  /** A name under every place. */
  private writeWorlds(): void {
    const { orrery } = this;
    const all = orrery.worlds;
    const put = (e: HTMLElement, x: number, y: number): void => void (e.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`);
    const taken: [number, number, number][] = [];
    const order = [this.world, ...all.filter((w) => w !== this.world)];
    this.names.forEach((e, i) => {
      const w = order[i];
      const p = w && orrery.project(w);
      const y = p ? p.y + p.r : 0;
      const half = w ? w.name.length * 4.4 + 8 : 0;
      e.hidden = !p || p.far < 0.5 || taken.some(([a, b, c]) => Math.abs(b - y) < 22 && Math.abs(a - p.x) < half + c);
      if (e.hidden) return;
      taken.push([p!.x, y, half]);
      if (e.textContent !== w!.name) e.textContent = w!.name;
      e.className = w === this.world ? "picked" : w!.courses.length ? "near" : "";
      put(e, p!.x, y);
    });
    this.here.hidden = true;
  }

  /** Names beside the stars, as many as there is room for. */
  private write(dt: number): void {
    const { map, voyage } = this;
    const put = (e: HTMLElement, s: { x: number; y: number; z: number }): { x: number; y: number; far: number } => {
      const p = map.project(s);
      e.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
      return p;
    };
    this.nameIn -= dt;
    if (this.nameIn <= 0) {
      this.nameIn = 0.2;
      const [left, right, below] = this.covers;
      const [w, h] = [window.innerWidth, window.innerHeight];
      const first = [this.pick, voyage.at, SOL, ...(this.way?.stops ?? [])];
      const rest = SYSTEMS.map((s) => ({ s, p: map.project(s) }))
        .filter(({ p }) => p.far > 2 && p.x > left * w && p.x < (1 - right) * w - 60 && p.y > 0 && p.y < (1 - below) * h)
        .map(({ s, p }) => ({ s, rank: StarMap.fame(s) - p.far * 0.09 + (this.near.includes(s) ? 3 : 0) }))
        .sort((a, b) => b.rank - a.rank)
        .map(({ s }) => s);
      const taken: [number, number, number][] = [];
      this.named = [];
      for (const s of new Set([...first, ...rest])) {
        if (this.named.length >= LABELS) break;
        const p = map.project(s);
        const long = s.name.length * 8 + 24;
        if (p.far < 1 || taken.some(([x, y, l]) => Math.abs(y - p.y) < 20 && p.x < x + l && x < p.x + long)) continue;
        taken.push([p.x, p.y, long]);
        this.named.push(s);
      }
      this.names.forEach((e, i) => {
        const s = this.named[i];
        e.hidden = !s;
        if (!s) return;
        if (e.textContent !== s.name) e.textContent = s.name;
        e.className = s === this.pick ? "picked" : this.near.includes(s) ? "near" : "";
      });
    }
    this.named.forEach((s, i) => put(this.names[i]!, s));
    this.mark.hidden = this.busy;
    put(this.mark, this.pick);
    const here = this.busy ? this.stops[Math.min(this.stops.length - 1, this.landed)]! : voyage.at;
    put(this.here, here);
    this.here.hidden = this.busy;
  }
}

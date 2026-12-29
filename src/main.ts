import { Quaternion, Vector3 } from "three";
import { Sound } from "./audio";
import { Autopilot, Departure } from "./core/autopilot";
import { Cordon } from "./core/cordon";
import { Rwr } from "./core/rwr";
import { isPiece, Score, type Moment } from "./core/score";
import { ASTRAY, Flight, type Controls } from "./core/flight";
import { Garage } from "./core/garage";
import { sunsOf, SOL, Voyage } from "./core/galaxy";
import { Hunt } from "./core/hunt";
import { Missiles } from "./core/missiles";
import { clamp, hash } from "./core/noise";
import { KINDS, onShip, type CourseKind } from "./core/course";
import { bounty, PAY, payForKm } from "./core/pay";
import { Battery } from "./core/turrets";
import { World } from "./core/world";
import { homeOf, worldFor, worldNamed, type Body } from "./core/worlds";
import { Input } from "./input";
import { rollsOf } from "./stick";
import { Hangar } from "./render/hangar";
import { gentle, type ShipId } from "./core/data";
import { BRUISE, HANDHELD, LIGHT, PACE, STING } from "./device";
import { fills, filled, whole } from "./whole";
import { View } from "./render/view";
import { Shop } from "./shop";
import { Chart, type Trip } from "./chart";
import { Rig } from "./rig";
import { Binds } from "./binds";
import { learn } from "./keys";

const STEP = 1 / 120;
type Earning = "way" | "doors" | "tunnels" | "turrets" | "enemies" | "core";
const EARNING: Record<Earning, string> = { way: "Distance", doors: "Doors", tunnels: "Tunnels", turrets: "Turrets", enemies: "Enemies", core: "Core" };
const total = (): number => Object.values(earned).reduce((a, b) => a + b, 0);
type Mode = "title" | "playing" | "paused" | "over" | "won" | "hangar" | "map";

const el = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const menu = el("menu");
const go = el<HTMLButtonElement>("go");
const other = el<HTMLButtonElement>("other");
const shopButton = el<HTMLButtonElement>("shop");
const mapButton = el<HTMLButtonElement>("galaxy");

const view = new View(el<HTMLCanvasElement>("view"));
const input = new Input();
const sound = new Sound();

const newSeed = (): number => 1 + Math.floor(Math.random() * 99999);
const query = new URLSearchParams(location.search);
let seed = Number(query.get("seed")) || newSeed();
/** `?music=neon-war` plays that piece all the time. */
const asked = query.get("music");
const score = new Score(isPiece(asked) ? asked : undefined);
let course: CourseKind = KINDS.find((k) => k === (query.get("course") ?? localStorage.getItem("course"))) ?? "canyon";
/** Without them nobody shoots, and all there is to destroy is the core. `?enemies=0` in the address does that too. */
let enemies = (query.get("enemies") ?? localStorage.getItem("enemies")) !== "0";
/** Every course has a record of its own, and another one without enemies. */
const RECORD: Record<CourseKind, string> = { canyon: "best", moon: "bestMoon", ice: "bestIce", cave: "bestCave", trench: "bestTrench", shaft: "bestShaft" };
/** Those that can be flown here. Not every star has a giant ship. */
const courses = (): CourseKind[] => KINDS.filter((k) => voyage.at.ship || !onShip(k));
const CALLED: Record<CourseKind, string> = { canyon: "Red canyon", moon: "Moon canyon", ice: "Polar sea", cave: "Cave", trench: "Giant ship, outside", shaft: "Giant ship, inside" };
const recordKey = (): string => RECORD[course] + (enemies ? "" : "Peace");
const record = (): number => Number(localStorage.getItem(recordKey())) || 0;
let best = record();
/** The record as it stood when this flight began: the one to beat. */
let mark = best;
let mode: Mode = "title";
let flight!: Flight;
let hunt!: Hunt;
/** The turrets and the core they guard, and the guns outside. */
let battery!: Battery;
let cordon!: Cordon;
let rwr!: Rwr;
let missiles!: Missiles;
let pilot = new Autopilot();
let left = 0;
let overFor = 0;
/** Seconds since the core broke, or below 0. */
let wonFor = -1;
let home = new Departure();

const garage = Garage.load(localStorage.getItem("garage"));
const keep = (): void => localStorage.setItem("garage", garage.save());
const voyage = Voyage.load(localStorage.getItem("voyage"));
/** The map is made when it is first looked at. */
let chart: Chart | undefined;
/** What this flight has earned, and the last kilometre that was paid for. */
let earned: Record<Earning, number>;
/** Something out there has ended this flight. */
let struckDown = false;
let paidKm = 0;
/** The hall is built when it is first looked at. */
let hangar: Hangar | undefined;
/** Where the hangar or the map was opened from. */
let cameFrom: Mode = "title";

/** The planet, moon or giant ship where all this happens. */
let here: Body = worldNamed(voyage.at, voyage.world) ?? homeOf(voyage.at);
const settle = (w: Body): void => {
  here = w;
  if (voyage.world === w.name) return;
  voyage.world = w.name;
  localStorage.setItem("voyage", voyage.save());
};

const pos = new Vector3();
const quat = new Quaternion();
const side = new Vector3();

/** Every canyon and every ship has a name, always the same for its number. */
const courseName = (s: number): string => {
  const a = ["Kar", "Oru", "Tess", "Vol", "Hem", "Ashi", "Dra", "Quel", "Zan", "Mor", "Ily", "Sar"];
  const b = ["ath", "eb", "ion", "ura", "ok", "essa", "ir", "ul", "andr", "eth"];
  const c = ["a", "os", "e", "ix", "um", "ar", "is"];
  const pick = (list: string[], n: number): string => list[hash(s, n) % list.length]!;
  return pick(a, 1) + pick(b, 2) + pick(c, 3);
};

const launch = (): void => {
  const loadout = garage.loadout();
  const { at } = voyage;
  if (!courses().includes(course)) course = "canyon";
  // A course is flown where there is one: over a giant of gas there is none.
  settle(worldFor(at, course, here)!);
  best = record();
  flight = new Flight(new World(seed, course, at.danger, LIGHT, HANDHELD, !enemies), HANDHELD ? gentle(loadout, PACE) : loadout);
  flight.bruise = BRUISE;
  flight.sting = STING;
  hunt = new Hunt(flight);
  battery = new Battery(flight);
  cordon = new Cordon(flight);
  rwr = new Rwr(flight);
  missiles = new Missiles(flight);
  home = new Departure();
  wonFor = -1;
  struckDown = false;
  paidKm = 0;
  earned = { way: 0, doors: 0, tunnels: 0, turrets: 0, enemies: 0, core: 0 };
  sound.gun = loadout.weapon;
  pilot = new Autopilot();
  view.setWorld(flight.world, -flight.pos.z, loadout, sunsOf(at), here.ground === "green");
  left = 0;
};

const earn = (what: Earning, plain: number): void => {
  const credits = Math.round((plain * voyage.at.pay) / 10) * 10;
  earned[what] += credits;
  garage.credits += credits;
  view.hud.pay(credits);
  sound.paid();
  keep();
};

/** What is on which button of the gamepad, on which key, and what it does. */
type Rows = [string, string, string][];

/** The same on the mouse and on a key. */
const either = (mouse: string, key: string): string => (input.mouse === "off" ? key : `${mouse} or ${key}`);

const courseKeys = (): Rows => [
  ["Left stick", either("Mouse", input.keyOf("noseUp", "noseDown", "left", "right")), "Steer"],
  ["RT / LT", either("Wheel", input.keyOf("faster", "slower")), "Faster / slower. Let go, and the ship keeps its speed"],
  ["A", either("Right click", input.keyOf("boost")), "Boost"],
  ["X", `Left click or ${input.keyOf("fire")}`, "Laser"],
  ["B", either("Middle click", input.keyOf("flare")), "Flares against missiles, hold for many"],
  ["LB / RB", input.keyOf("rollLeft", "rollRight"), "Roll, all the way round"],
  ["Right stick", input.keyOf("slideUp", "slideDown", "slideLeft", "slideRight"), "Small thrusters: slide to the sides, up and down"],
  ["Right stick pressed", `${input.keyOf("look")} + ${input.keyOf("slideUp", "slideDown", "slideLeft", "slideRight")}`, "Look around"],
  ["Start", "Esc", "Pause"],
];

/** And for fingers on the screen. */
const THUMBS: [string, string][] = [
  ["Left thumb", "Steer, from wherever it comes down"],
  ["Round arrows", "Roll, all the way round"],
];
const MOTION: [string, string][] = [
  ["Turn the phone", "Like a steering wheel: the ship leans and flies a curve"],
  ["Tip its top edge", "Towards you or away: nose up or down. However you hold it at the start is level"],
];
const TOUCH: [string, string][] = [
  ["Arrows, on the right", "Faster / slower. Let go, and the ship keeps its speed"],
  ["Fire", "Laser"],
  ["Boost", "A burst of speed"],
  ["Flares", "Against missiles. They go by themselves too"],
];

/** The same for a joystick. What it has no button for stays on the keyboard. */
const stickKeys = (): Rows => {
  const { setup } = input;
  const button = (job: "fire" | "boost" | "flare" | "pause", spare: string): string => (setup[job] ? `Button ${setup[job].button + 1}` : spare);
  const rows: [string, string][] = [
    ["Stick", rollsOf(setup) ? "Roll, and nose up or down" : "Steer"],
    ["Twist", rollsOf(setup) ? "Turn" : "Roll, all the way round"],
    ["Lever", "Speed. In the middle: cruise"],
    [button("boost", input.keyOf("boost")), "Boost"],
    [button("fire", input.keyOf("fire")), "Laser"],
    [button("flare", input.keyOf("flare")), "Flares against missiles, hold for many"],
    ["Hat", `Small thrusters: slide to the sides, up and down. With ${input.keyOf("look")}: look around`],
    [button("pause", "Esc"), "Pause"],
  ];
  return rows.map(([where, what]) => [where, where, what]);
};

/** In a place of its own, not in flight and not in the menu. */
const away = (): boolean => mode === "hangar" || mode === "map";

/** Where all this happens: on which planet, at which star. */
const whereabouts = (): string => {
  const { at } = voyage;
  const spot = onShip(course) ? at.name : `${course === "cave" ? "Under " : ""}${atStar()}`;
  return at === SOL ? spot : `${spot}, ${at.far.toFixed(1)} ly from the Sun. Pay +${Math.round((at.pay - 1) * 100)}%.`;
};
/** The name of the place, and of its star if that is not a part of it. */
const atStar = (): string => (here.name.includes(voyage.at.name) ? here.name : `${here.name}, ${voyage.at.name}`);

/** What is only worth saying where somebody shoots. */
const armed = (text: string): string => (enemies ? text : "");

/** What the title says of each course. */
const BRIEF: Record<CourseKind, (name: string) => string> = {
  canyon: (name) => `${name} canyon. Follow the river to the core at its end and destroy it. Rock is hard: one head-on hit can be the end.${armed(" When an enemy gets behind you, brake to let it pass, or lead it into the rock. Stay below the edge: outside, every gun fires at you.")}`,
  moon: (name) => `${name}, an old lava channel on a moon without air. What is left of its roof stands across it as arches. The shadows are black: watch what comes out of them. Fly to the core at its end and destroy it.${armed(" Stay below the edge: outside, every gun fires at you.")}`,
  ice: (name) => `The ${name} passage, through the ice at the top of the world. The sea below is as hard as rock at this speed, and icebergs stand in it. Fly to the core at its end and destroy it.${armed(" Stay below the edge: outside, every gun fires at you.")}`,
  cave: (name) => `The ${name} cave. A river made it, and has gone deeper since. Stalactites hang from its roof and stalagmites stand on its floor: fly between them, under them or over them. Your lamp and the crystals are all the light there is. Fly to the hall of the core and destroy it.`,
  trench: (name) => `The ${name}, a ship with its own horizon. Fly the trench in its skin to the core at its end, and destroy it.${armed(" Turrets glow before they shoot: do not fly straight.")} Doors close when you come near: hurry, or roll on your side to fit the gap.${armed(" Above the edge every gun fires at you.")}`,
  shaft: (name) => `Inside the ${name}, with a roof overhead from start to end. It is narrower than the trench outside, and there is no way out but forward. ${armed("Turrets glow before they shoot. ")}Doors close when you come near. Fly to the hall of the core and destroy it.`,
};

const label = (b: HTMLButtonElement, text: string, key: string): void => {
  b.replaceChildren(text, Object.assign(document.createElement("kbd"), { textContent: key }));
};

const showMenu = (): void => {
  menu.hidden = mode === "playing" || away();
  if (away()) return;
  if (mode === "playing") {
    (document.activeElement as HTMLElement | null)?.blur();
    return;
  }
  const pad = input.usingPad || !!input.padName;
  const km = (flight.distance / 1000).toFixed(1);
  const downs = (hunt.downs ? ` Enemies down: ${hunt.downs}.` : "") + (battery.downs ? ` Turrets down: ${battery.downs}.` : "");
  const name = courseName(seed);
  const along = { canyon: `down ${name}`, moon: `down ${name}`, ice: `through ${name}`, cave: `into the ${name} cave`, trench: `along the ${name}`, shaft: `inside the ${name}` }[course];
  el("title").textContent = mode === "title" ? "Space Canyon" : mode === "paused" ? "Paused" : mode === "won" ? "Core destroyed" : "Ship lost";
  el("place").textContent = whereabouts();
  el("line").textContent =
    mode === "won"
      ? `All ${km} km ${along}, and home again.${downs}`
      : mode === "over"
      ? struckDown
        ? `Out past the guns, and then something hit you. Nobody saw what it was.${downs}`
        : flight.distance > mark
        ? `${km} km ${along}. That is a new record.${downs}`
        : `${km} km ${along}. The record is ${(best / 1000).toFixed(1)} km.${downs}`
      : mode === "paused"
        ? `${km} km ${along}.${downs}`
        : HANDHELD
        ? BRIEF[course](name).replace("one head-on hit can be the end", "steer clear of it")
        : BRIEF[course](name);
  const next = course === "ice" ? "sea" : course === "cave" ? "cave" : onShip(course) ? "ship" : "canyon";
  label(go, mode === "title" ? "Fly" : mode === "paused" ? "Resume" : mode === "won" ? `Next ${next}` : "Fly again", pad ? "A" : "Enter");
  label(other, mode === "won" ? "Fly it again" : `New ${next}`, pad ? "B" : "N");
  label(shopButton, `Hangar: ${garage.credits.toLocaleString("en")} credits`, pad ? "LB" : "H");
  label(mapButton, "Galaxy map", pad ? "RB" : "G");
  shopButton.hidden = mapButton.hidden = mode === "paused";
  const rows = mode === "over" || mode === "won" ? (Object.keys(EARNING) as Earning[]).filter((k) => earned[k]).map((k) => [EARNING[k], earned[k], ""] as const) : [];
  el("pay").replaceChildren(
    ...[...rows, ...(rows.length ? [["Credits earned", total(), "sum"] as const] : [])].flatMap(([what, credits, className]) => [
      Object.assign(document.createElement("dt"), { textContent: what, className }),
      Object.assign(document.createElement("dd"), { textContent: credits.toLocaleString("en"), className }),
    ]),
  );
  const all = courses();
  label(el<HTMLButtonElement>("course"), `Course ${all.indexOf(course) + 1} of ${all.length}: ${course === "canyon" && here.ground === "green" ? "Green canyon" : CALLED[course]}`, pad ? "X" : "C");
  const foes = el<HTMLButtonElement>("enemies");
  // In the middle of a flight it would mean another one.
  foes.hidden = mode === "paused";
  label(foes, enemies ? "Enemies: on" : "Enemies: off, only the core", pad ? "" : "E");
  keysOf(pad);
};

/** What every menu ends with: the two settings, and what is on which button. */
const keysOf = (pad: boolean): void => {
  label(el<HTMLButtonElement>("invert"), !input.usingTouch ? input.ups : input.byMotion ? (input.back ? "Top edge towards you: nose up" : "Top edge towards you: nose down") : input.back ? "Thumb down: nose up" : "Thumb up: nose up", pad ? "Y" : "I");
  label(el<HTMLButtonElement>("mute"), sound.muted ? "Sound: off" : mode === "paused" && score.now ? `Sound: on, playing "${score.now.replaceAll("-", " ")}"` : "Sound: on", pad ? "Back" : "M");
  el("joystick").hidden = !input.sticks.length;
  el("keyboard").hidden = el("mouse").hidden = input.usingTouch;
  el("mouse").textContent = input.mouse === "off" ? "Mouse: only fires" : `Mouse steers: ${input.mouse}`;
  const lean = el<HTMLButtonElement>("lean");
  const wide = el<HTMLButtonElement>("whole");
  // From its icon on the Home Screen it has the whole screen already.
  wide.hidden = !input.usingTouch || (filled() && !document.fullscreenElement);
  wide.textContent = filled() ? "Leave full screen" : "Full screen";
  lean.hidden = !input.usingTouch || !window.isSecureContext;
  lean.textContent = input.byMotion ? "Fly by: moving the phone" : input.tilt.wanted ? "Fly by: buttons (this browser gives no motion sensor)" : "Fly by: buttons";
  const keys: Rows = input.usingTouch ? [...(input.byMotion ? MOTION : THUMBS), ...TOUCH].map(([a, b]) => [a!, a!, b!]) : !pad && (input.usingStick || input.sticks.length) ? stickKeys() : courseKeys();
  el("keys").replaceChildren(
    ...keys.filter((k) => pad || k[1]).flatMap(([p, k, what]) => [
      Object.assign(document.createElement("dt"), { textContent: pad ? p : k }),
      Object.assign(document.createElement("dd"), { textContent: what }),
    ]),
  );
};

const setMode = (m: Mode): void => {
  mode = m;
  // Whoever flies with a stick or by touch keeps the pointer, until they click.
  if (m !== "playing") input.release();
  else if (!input.usingPad && !input.usingStick && !input.usingTouch) input.grab();
  showMenu();
  if (m !== "playing" && !away()) go.focus();
};

const start = (): void => {
  mark = best;
  launch();
  setMode("playing");
};

/** Whoever has left the full screen with the button is not put back into it. */
let narrow = false;

/** A phone has no room to give away: the page takes all of it, lying on its side. An iPhone allows neither, and turns by hand. */
const fill = (): void => {
  if (!input.usingTouch) return;
  input.tilt.wake();
  input.tilt.centre();
  if (!narrow) void whole(true);
};

const accept = (): void => {
  sound.wake();
  fill();
  if (mode === "paused") setMode("playing");
  else if (mode === "won") {
    seed = newSeed();
    start();
  } else if (mode !== "playing" && !away()) start();
};

const another = (): void => {
  if (mode === "playing" || away()) return;
  sound.wake();
  if (mode !== "title") fill();
  if (mode === "won") {
    start();
    return;
  }
  seed = newSeed();
  if (mode === "title") {
    launch();
    showMenu();
  } else start();
};

const change = (): void => {
  if (mode === "playing" || away()) return;
  sound.wake();
  const all = courses();
  course = all[(all.indexOf(course) + 1) % all.length]!;
  localStorage.setItem("course", course);
  best = mark = record();
  launch();
  setMode("title");
};

/** With enemies or without. */
const disarm = (): void => {
  if (mode === "playing" || mode === "paused" || away()) return;
  sound.wake();
  enemies = !enemies;
  localStorage.setItem("enemies", enemies ? "1" : "0");
  best = mark = record();
  launch();
  const lit = document.activeElement;
  setMode("title");
  // Whoever came to this button with the gamepad stays on it.
  if (lit === el("enemies")) el("enemies").focus();
};

const flip = (what: "invert" | "mute"): void => {
  if (what === "invert") input.toggleInvert();
  else sound.toggle();
  if (mode === "playing") view.hud.say(what === "mute" ? (sound.muted ? "SOUND OFF" : "SOUND ON") : input.ups.toUpperCase(), "info");
  else showMenu();
};

const shop = new Shop(
  (what) => {
    sound.till(what);
    keep();
  },
  () => sound.till("no"),
  () => leaveHangar(),
);

const enterHangar = (): void => {
  if (mode === "playing" || away() || mode === "paused") return;
  sound.wake();
  cameFrom = mode;
  hangar ??= new Hangar(view.renderer);
  setMode("hangar");
  shop.open(garage, input.usingPad);
};

const leaveHangar = (): void => {
  if (mode !== "hangar") return;
  shop.close();
  // Behind the title the ship that was just fitted flies.
  if (cameFrom === "title") launch();
  setMode(cameFrom);
};

/** A new place, and into one of its canyons. */
const arrive = ({ world, act }: Trip): void => {
  chart!.close();
  seed = newSeed();
  settle(world);
  course = act;
  localStorage.setItem("course", course);
  best = record();
  start();
};

const enterMap = (): void => {
  if (mode === "playing" || away() || mode === "paused") return;
  sound.wake();
  cameFrom = mode;
  chart ??= new Chart(
    el<HTMLCanvasElement>("view"),
    ({ to }) => {
      // To another planet of the same star it costs nothing.
      const route = to === voyage.at ? { stops: [], length: 0, price: 0 } : voyage.go(to, garage.loadout().range, garage);
      if (!route) {
        sound.till("no");
        return undefined;
      }
      localStorage.setItem("voyage", voyage.save());
      keep();
      return route;
    },
    () => {
      sound.jump();
      input.rumble(0.7, 0.4, 420);
    },
    (trip) => arrive(trip),
    () => leaveMap(),
  );
  setMode("map");
  chart.open(voyage, garage, garage.loadout().range, input.usingPad);
};

const leaveMap = (): void => {
  if (mode !== "map" || chart!.busy) return;
  chart!.close();
  setMode(cameFrom);
};

/** Up and down through the buttons of the menu. */
const walk = (by: number): void => {
  const buttons = [...menu.querySelectorAll<HTMLButtonElement>("button:not([hidden])")];
  const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
  buttons[(at + by + buttons.length) % buttons.length]?.focus();
};

go.addEventListener("click", accept);
shopButton.addEventListener("click", enterHangar);
mapButton.addEventListener("click", enterMap);
other.addEventListener("click", another);
el("course").addEventListener("click", change);
el("enemies").addEventListener("click", disarm);
el("invert").addEventListener("click", () => flip("invert"));
el("lean").addEventListener("click", () => {
  input.tilt.toggle();
  showMenu();
});
el("whole").addEventListener("click", () => {
  narrow = filled();
  if (fills()) void whole(!narrow);
  else el<HTMLDialogElement>("home").showModal();
});
document.addEventListener("fullscreenchange", showMenu);
el("mute").addEventListener("click", () => flip("mute"));
el("mouse").addEventListener("click", () => {
  input.nextMouse();
  showMenu();
});
input.onLost = () => mode === "playing" && flight.alive && setMode("paused");
input.onRefused = () => mode === "playing" && !input.usingPad && !input.usingStick && view.hud.say("CLICK TO STEER WITH THE MOUSE", "info", 3);
const rig = new Rig(input, () => showMenu());
el("joystick").addEventListener("click", () => rig.start());
const binds = new Binds(input, () => showMenu());
el("keyboard").addEventListener("click", () => binds.start());
// What stands on the keys here, as soon as the browser tells.
void learn().then(() => mode !== "playing" && showMenu());
window.addEventListener("resize", () => view.resize());
window.addEventListener("pointerdown", () => sound.wake());
window.addEventListener("keydown", () => sound.wake());
const connected = (): void => {
  if (mode !== "playing") showMenu();
};
window.addEventListener("gamepadconnected", connected);
window.addEventListener("gamepaddisconnected", () => {
  if (mode === "playing" && (input.usingPad || input.usingStick)) setMode("paused");
  else connected();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden && mode === "playing") setMode("paused");
  sound.rest(document.hidden);
});

const handleEvents = (): void => {
  for (const e of flight.events.splice(0)) {
    view.event(e, flight);
    if (mode !== "playing") continue;
    sound.event(e);
    if (e.type === "hit") input.rumble(0.35 + e.damage / 70, 0.5, 130 + Math.min(300, e.damage * 4));
    if (e.type === "boost") input.rumble(0.25, 0.5, 220);
    if (e.type === "shot") input.rumble(0, 0.22, 45);
    if (e.type === "flare") input.rumble(0, 0.3, 40);
    if (e.type === "noFlares") view.hud.say("NO FLARES LEFT", "warn", 1);
    if (e.type === "overheat") view.hud.say("LASER HOT", "warn", 1.4);
    if (e.type === "shieldDown") view.hud.say("SHIELD DOWN", "danger", 2);
    if (e.type === "shieldFull") view.hud.say("SHIELD FULL", "info", 1.2);
    if (e.type === "crash") {
      input.rumble(1, 1, 900);
      overFor = 0;
      setBest();
    }
  }
};

/** The core is gone: nothing can hurt the ship any more, and soon it flies home by itself. */
const win = (): void => {
  wonFor = 0;
  flight.safe = true;
  flight.distance = flight.world.course.length;
  earn("core", PAY.core[course]);
  view.hud.say("CORE DESTROYED", "info", 3.5);
  input.rumble(1, 1, 1400);
  setBest();
};

const setBest = (): void => {
  if (flight.distance <= best) return;
  best = flight.distance;
  localStorage.setItem(recordKey(), String(Math.round(best)));
};

const DOWN = { bolt: "ENEMY DOWN", rock: "ENEMY CRASHED", ship: "ENEMY RAMMED" };

const handleCourse = (): void => {
  for (const e of flight.world.events.splice(0)) {
    if (mode !== "playing" || !flight.alive) continue;
    sound.worldEvent(e);
    if (e.type === "tunnelAhead") view.hud.say(e.tunnel.home ? "TUNNELS LEFT AND RIGHT" : e.tunnel.side < 0 ? "TUNNEL ON THE LEFT" : "TUNNEL ON THE RIGHT", "info", 2.6);
    if (e.type === "tunnelPassed") earn("tunnels", PAY.tunnel);
    if (e.type === "doorPassed") earn("doors", PAY.door);
    if (e.type === "doorCloses") view.hud.say(e.door.kind === "slide" ? "DOOR CLOSING" : "JAWS CLOSING", "warn", 2.4);
  }
  for (const e of [...battery.events.splice(0), ...cordon.events.splice(0)]) {
    view.batteryEvent(e);
    if (e.type === "doomed") struckDown = true;
    if (mode !== "playing" || (!flight.alive && e.type !== "doomed")) continue;
    const at = e.type === "shot" ? e.from : e.type === "down" ? e.turret.pos : e.type === "coreHit" ? e.core.pos : undefined;
    if (at) side.copy(at).sub(flight.pos);
    const near = at ? clamp(1 - side.length() / 500, 0, 1) : 0;
    sound.batteryEvent(e, near, at ? side.normalize().applyQuaternion(quat.clone().invert()).x * 0.9 : 0);
    if (e.type === "doom") input.rumble(0.6, 1, 450);
    if (e.type === "down") {
      const { rocket } = e.turret.mount;
      view.hud.say(rocket ? "LAUNCHER DOWN" : "TURRET DOWN", "info", 1.2);
      earn("turrets", rocket ? PAY.launcher : PAY.turret);
    } else if (e.type === "coreHit") input.rumble(0, 0.12, 40);
    else if (e.type === "coreDown") win();
  }
};

const handleMissiles = (): void => {
  for (const e of missiles.events.splice(0)) {
    view.missileEvent(e, flight);
    if (mode !== "playing" || (!flight.alive && e.type !== "blast")) continue;
    side.copy(e.type === "launch" ? e.from : e.type === "fooled" ? e.missile.pos : e.at).sub(flight.pos);
    const near = clamp(1 - side.length() / 500, 0, 1);
    sound.missileEvent(e, near, clamp(side.normalize().applyQuaternion(quat.clone().invert()).x, -0.9, 0.9));
    if (e.type === "launch") view.hud.say("MISSILE LAUNCHED", "danger", 1.3);
    if (e.type === "fooled") view.hud.say("MISSILE FOOLED", "info", 1);
    if (e.type === "blast" && e.how === "shot") view.hud.say("MISSILE SHOT DOWN", "info", 1.2);
    if (e.type === "blast" && e.how === "hit") input.rumble(1, 0.8, 380);
  }
};

const handleHunt = (): void => {
  for (const e of rwr.events.splice(0)) if (mode === "playing" && flight.alive) sound.rwrEvent(e);
  // Its own events first: the last of them is its end, and the sound of that needs to know where it was.
  for (const { flight: foe } of hunt.foes)
    for (const e of foe.events.splice(0)) {
      view.foeEvent(e, foe);
      if (mode !== "playing") continue;
      side.copy(foe.pos).sub(flight.pos);
      const near = clamp(1 - side.length() / 420, 0, 1);
      sound.foeEvent(e, near, clamp(side.normalize().applyQuaternion(quat.clone().invert()).x, -0.9, 0.9));
      if (e.type === "crash") input.rumble(0.5, 0.3, 260);
    }
  for (const e of hunt.events.splice(0)) {
    if (mode !== "playing" || !flight.alive) continue;
    sound.huntEvent(e);
    if (e.type === "arrive") view.hud.say("ENEMY COMING FROM BEHIND", "danger", 2.4);
    if (e.type === "guards") view.hud.say(e.count > 1 ? `${e.count} SHIPS GUARD THE CORE` : "A SHIP GUARDS THE CORE", "danger", 2.6);
    if (e.type === "down") {
      view.hud.say(e.led ? "LED INTO THE WALL" : DOWN[e.by], "info", 2.2);
      earn("enemies", bounty(e));
    }
    if (e.type === "lost") view.hud.say(flight.distance > flight.world.course.length - 800 ? "ENEMY BREAKS OFF" : "ENEMY LEFT BEHIND", "info", 1.8);
  }
};

/** Moves the game on by `dt` seconds and draws it. `by` flies instead of the player. */
const advance = (dt: number, by?: Autopilot): void => {
  if (mode !== "paused") {
    left += dt;
    while (left >= STEP) {
      left -= STEP;
      const auto = wonFor > 1 ? home : (by ?? (mode === "title" ? pilot : undefined));
      const c: Controls = auto ? auto.step(STEP, flight) : input.controls;
      flight.world.step(STEP, -flight.pos.z);
      // Thumbs have enough to do: on a phone the flares go by themselves too.
      flight.step(STEP, HANDHELD && !auto && missiles.flareNow ? { ...c, flare: true } : c);
      if (mode !== "title") {
        flight.world.watch(flight.pos);
        hunt.step(STEP);
        // One thing at a time: with an enemy about, the turrets take turns.
        battery.step(STEP, hunt.about ? 1 : 2);
        cordon.step(STEP);
        missiles.step(STEP, hunt, battery);
        rwr.step(STEP, hunt, battery, cordon, missiles);
      }
    }
    if (mode === "playing" && flight.alive) {
      while (paidKm + 1 <= flight.distance / 1000) earn("way", payForKm(++paidKm));
      sound.siren(dt, flight.safe ? 0 : Math.max(cordon.alarm, flight.astray > ASTRAY ? 1 : 0));
      if (wonFor >= 0) {
        wonFor += dt;
        if (wonFor > 5.5) setMode("won");
      }
    }
    handleEvents();
    handleHunt();
    handleMissiles();
    handleCourse();
    if (!flight.alive) {
      overFor += dt;
      if (mode === "title" || mode === "won") launch();
      else if (mode === "playing" && overFor > 1.5) setMode("over");
    }
  }
  // The title flight never gets as far as the core: it starts again before that.
  if (mode === "title" && flight.distance > flight.world.course.length - 1100) launch();
  const t = left / STEP;
  pos.lerpVectors(flight.wasPos, flight.pos, t);
  quat.slerpQuaternions(flight.wasQuat, flight.quat, t);
  side.copy(flight.clearNormal).negate().applyQuaternion(quat.clone().invert());
  sound.update(dt, flight, side.x, mode === "playing" ? 1 : 0);
  if (hunt.foe) side.copy(hunt.foe.pos).sub(pos).normalize().applyQuaternion(quat.clone().invert());
  sound.hunt(dt, hunt, flight, side.x, mode === "playing" ? 1 : 0);
  const next = missiles.next;
  if (next) side.copy(next.missile.pos).sub(pos).normalize().applyQuaternion(quat.clone().invert());
  sound.missile(dt, mode === "playing" && flight.alive ? next?.left : undefined, side.x);
  const door = flight.world.doorAfter(-flight.pos.z, 700);
  if (door?.closing && flight.alive) sound.horn(dt, door.gap / door.open, mode === "playing" ? 1 : 0);
  view.hud.flareKey = input.usingTouch ? "PRESS" : input.usingPad ? "B" : input.usingStick && input.setup.flare ? `BUTTON ${input.setup.flare.button + 1}` : input.keyOf("flare").toUpperCase();
  view.render(mode === "paused" ? 0 : dt, flight, pos, quat, input.look, mode === "title" || mode === "won" ? -1 : mark, hunt, battery, cordon, rwr, missiles, t);
  if (view.switched && mode === "playing") sound.lamps(view.lamps);
};

/** Its guards wait this far before the core, and from there on it is one fight. */
const CORE = 1000;

const moment = (): Moment => {
  if (mode === "hangar" || mode === "map") return mode;
  if (mode === "title" || mode === "over") return "title";
  if (mode === "won" || wonFor >= 0) return "won";
  if (battery.core.alive && -flight.pos.z > flight.world.course.length - CORE) return "core";
  if (hunt.about) return "fight";
  return course === "cave" || course === "shaft" ? "dark" : "flight";
};

/** Whether the enemy and the player go for each other right now: a shot in the air or just landed, or a missile. */
const shooting = (): boolean => {
  if (!hunt.about || !flight.alive) return false;
  const near = hunt.foes.some(({ flight: f }) => f.alive && !f.safe && (f.guns.bolts.length || f.calm < 1));
  return near || flight.guns.bolts.length > 0 || flight.calm < 1 || !!missiles.next;
};

/** What the menu was last written for. */
let touched = false;
let keyed = true;

/** One turn of the game: what was pressed, then the flight. */
const tick = (dt: number): void => {
  sound.playMusic(dt, score, moment(), mode === "playing" ? "flight" : mode === "paused" ? "paused" : "menu", shooting());
  if (input.usingTouch !== touched || input.keyed !== keyed) {
    [touched, keyed] = [input.usingTouch, input.keyed];
    if (mode !== "playing") showMenu();
  }
  // Upright there is no room for a cockpit: the flight waits until the phone is turned.
  const upright = mode === "playing" && input.usingTouch && window.innerHeight > window.innerWidth;
  el("turn").hidden = !upright;
  if (upright) input.tilt.centre();
  input.flying = mode === "playing" && !upright;
  input.ship = flight;
  input.poll(dt);
  let keys = input.takeMenu();
  if (rig.open) {
    rig.update(dt);
    // What is pressed there is meant for that window.
    keys = [];
  }
  if (binds.open) keys = [];
  if (keys.length) sound.wake();
  // Somebody still shooting as the ship is lost must not land on another course: X is both.
  const early = mode === "over" && overFor < 2.6;
  for (const k of keys) {
    if (early && k !== "accept" && k !== "pause" && k !== "mute") continue;
    // In flight Back throws flares, as B does. In a menu it is the sound.
    if (k === "back") {
      if (mode !== "playing") flip("mute");
      continue;
    }
    if (mode === "map") {
      if (k === "map" || ((k === "pause" || k === "other") && !chart!.back())) leaveMap();
      else if (k === "mute") flip(k);
      else chart!.key(k);
      continue;
    }
    if (mode === "hangar") {
      if (k === "pause" || k === "other") leaveHangar();
      else if (k === "mute") flip(k);
      else shop.key(k);
      continue;
    }
    if (k === "accept" && mode !== "playing") {
      // The button that is lit, or the first one.
      const lit = document.activeElement;
      if (lit instanceof HTMLButtonElement && menu.contains(lit)) lit.click();
      else accept();
    } else if (mode !== "playing" && (k === "up" || k === "left" || k === "down" || k === "right")) walk(k === "up" || k === "left" ? -1 : 1);
    else if (k === "hangar" || k === "prev") enterHangar();
    else if (k === "map" || k === "next") enterMap();
    else if (k === "other") another();
    else if (k === "course") change();
    else if (k === "enemies") disarm();
    else if (k === "pause") {
      if (mode === "playing" && flight.alive) setMode("paused");
      else if (mode === "paused") setMode("playing");
    } else if (k === "invert" || k === "mute") flip(k);
  }
  if (mode === "hangar") {
    shop.hint(input.usingPad);
    hangar!.show(shop.shown.id as ShipId);
    sound.update(dt, flight, 0, 0);
    sound.hunt(dt, hunt, flight, 0, 0);
    hangar!.update(dt, window.innerWidth, window.innerHeight, shop.covers, input.look);
    view.renderPlace(dt, hangar!);
    return;
  }
  if (mode === "map") {
    chart!.hint(input.usingPad, input.usingTouch);
    chart!.update(dt, input.look, input.zoom);
    sound.update(dt, flight, 0, 0);
    sound.hunt(dt, hunt, flight, 0, 0);
    view.renderPlace(dt, chart!.view);
    return;
  }
  view.hud.aim = mode === "playing" ? input.aimed : undefined;
  advance(upright ? 0 : dt);
};

let last = performance.now();
let slow = 0;
const frame = (now: number): void => {
  requestAnimationFrame(frame);
  const dt = clamp((now - last) / 1000, 0, 0.05);
  // Below about 50 frames a second for a while, or 37 on a phone: give up some sharpness, never speed.
  slow = clamp(slow + (now - last > (LIGHT ? 27 : 20) && now - last < 200 ? 1 : -2), 0, 90);
  if (slow >= 90 && !document.hidden) {
    view.easeLoad();
    slow = 0;
  }
  last = now;
  tick(dt);
};

launch();
setMode("title");
requestAnimationFrame(frame);

// For looking at the game from the console: game.fly(20) flies 20 seconds on autopilot.
if (import.meta.env.DEV)
  Object.assign(window, {
    game: {
      view,
      input,
      sound,
      score,
      start,
      setMode,
      tick,
      get hunt() {
        return hunt;
      },
      garage,
      voyage,
      shop,
      get chart() {
        return chart;
      },
      get missiles() {
        return missiles;
      },
      get rwr() {
        return rwr;
      },
      get cordon() {
        return cordon;
      },
      get battery() {
        return battery;
      },
      get flight() {
        return flight;
      },
      get mode() {
        return mode;
      },
      fly(seconds: number, controls?: Partial<Controls>) {
        const p = controls ? ({ step: () => ({ ...input.controls, ...controls }) } as unknown as Autopilot) : new Autopilot();
        for (let t = 0; t < seconds; t += 1 / 30) advance(1 / 30, p);
        return { d: Math.round(flight.distance), shield: Math.round(flight.shield), hull: Math.round(flight.hull), speed: Math.round(flight.speed), mode };
      },
    },
  });

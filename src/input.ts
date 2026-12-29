import { idle, type Controls } from "./core/flight";
import { clamp, ease } from "./core/noise";
import { KEY_JOBS, namesOf, plain, readKeys, turnRound, USUAL, type KeyJob, type Keys } from "./keys";
import { HANDHELD } from "./device";
import { nextSpeed, push, readSpeed, steer, wheel, type Aim } from "./mouse";
import { axisOf, curve, deadOf, guess, hatOf, isDown, isStick, load, rollsOf, save, speedOf, type Device, type Setup } from "./stick";
import { Tilt } from "./tilt";
import { Touch } from "./touch";

export type MenuKey = "accept" | "other" | "pause" | "invert" | "mute" | "back" | "course" | "hangar" | "up" | "down" | "left" | "right" | "prev" | "next" | "map" | "enemies";

const ARROWS: Record<string, MenuKey> = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" };

/** The dead zone of a gamepad. A joystick has its own, which the pilot sets. */
const PAD = 0.12;

/** Gamepad or joystick first, mouse, keyboard and fingers as well. Turns them all into what the pilot wants. */
export class Input {
  readonly controls: Controls = { ...idle(), crawls: true };
  readonly look = { x: 0, y: 0 };
  /** On: stick back lifts the nose, as in a plane. For the gamepad and the joystick. */
  invert = localStorage.getItem("stickBack") !== "down";
  /** Which key does what in flight. */
  binds = readKeys(localStorage.getItem("keyboard"));
  /** The same for the stick on the screen, where up is up unless the pilot wants it otherwise. */
  private touchBack = localStorage.getItem("touchBack") === "up";
  /** How far the mouse has to go to steer, or "off": then it only fires. */
  mouse = readSpeed(localStorage.getItem("mouse"));
  /** On: the mouse pulled back lifts the nose. */
  mouseBack = localStorage.getItem("mouseBack") === "up";
  /** Of mouse and keys, the mouse steered last. */
  moused = this.mouse !== "off";
  /** The mouse was let go by the browser and not by the game, by Esc or by another window. */
  onLost: () => void = () => {};
  /** The browser does not give the mouse to the game: it wants a click first. */
  onRefused: () => void = () => {};
  padName = "";
  usingPad = false;
  /** The keys for that steered last. With a joystick, too, some keys are pressed, such as I: they do not count. */
  private byKeys = true;
  private onScreen = false;
  /** The phone itself as the stick, instead of thumb and arrows. It wants to know how the `ship` lies. */
  readonly tilt = new Tilt();
  ship = { roll: 0, pitch: 0 };
  readonly touch = new Touch(() => this.pressed.push("pause"));
  /** The joystick, with its lever and pedals if those are devices of their own. */
  sticks: Device[] = [];
  usingStick = false;
  /** In flight the right stick, the hat and the arrows work the small thrusters. With the right stick pressed, or Shift, they turn the pilot's head. */
  flying = false;
  /** Throttle and brake without the lever, which stands wherever it was left: for the map. */
  zoom = 0;
  private own = load();
  private fresh: Setup = {};
  private wasStick = { fire: false, boost: false, pause: false };
  private stood = 0;
  /** The lever sets the speed, until somebody uses the triggers or their keys: then it has to be moved first. */
  private leads = true;
  /** Where the lever stood when it last had a say. */
  private left = 0;
  private keys = new Set<string>();
  private buttons = new Set<number>();
  private aim: Aim = { x: 0, y: 0 };
  /** Seconds of throttle that the wheel still has to give, less than 0: of brake. */
  private wheeled = 0;
  private wants = false;
  private lostAt = -1e9;
  private heldAt = 0;
  private pressed: MenuKey[] = [];
  private was: boolean[] = [];
  /** Which way the stick is pushed in a menu, and seconds until that counts again. */
  private push = "";
  private again = 0;
  private kx = 0;
  private ky = 0;

  constructor() {
    // For a day the keys could only be turned round.
    if (localStorage.getItem("keysBack") === "up") this.setKeys(turnRound(this.binds));
    localStorage.removeItem("keysBack");
    this.usingTouch = HANDHELD;
    window.addEventListener("keydown", (e) => {
      // A slider has its own use for the arrows.
      if (e.ctrlKey || e.metaKey || e.altKey || (e.target instanceof HTMLInputElement && e.code !== "Escape")) return;
      // Esc has just taken the mouse away, and that was a pause already. Not every browser tells of the key as well.
      if (e.code === "Escape" && performance.now() - this.lostAt < 300) return;
      const job = KEY_JOBS.find((j) => this.binds[j.job] === plain(e.code))?.job;
      if (/^Arrow/.test(e.code) || (e.code === "Space" && !(e.target instanceof HTMLButtonElement)) || (job && this.flying)) e.preventDefault();
      // A key still held from flying must not press a menu button.
      if (e.repeat) {
        if (/^Arrow/.test(e.code)) this.pressed.push(ARROWS[e.code]!);
        if (e.code === "Space" || e.code === "Enter") e.preventDefault();
        return;
      }
      this.keys.add(e.code);
      if (job === "noseUp" || job === "noseDown" || job === "left" || job === "right") {
        this.byKeys = true;
        if (this.flying) this.moused = false;
      }
      this.usingPad = this.usingStick = this.usingTouch = false;
      const menu: Record<string, MenuKey> = { Escape: "pause", KeyP: "pause", KeyI: "invert", KeyM: "mute", KeyN: "other", KeyC: "course", KeyH: "hangar", KeyG: "map", KeyE: "enemies", ...ARROWS };
      // In flight a key does what the pilot has put on it, and nothing else.
      const m = !this.flying || !job ? menu[e.code] : undefined;
      if (m) this.pressed.push(m);
    });
    window.addEventListener("keyup", (e) => this.keys.delete(e.code));
    window.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "touch") {
        this.usingTouch = true;
        this.usingPad = this.usingStick = false;
      } else if (e.target instanceof HTMLCanvasElement && this.flying && !this.held) {
        this.usingTouch = false;
        this.grab();
      }
    });
    // With one button down, `pointerdown` does not tell of the next.
    window.addEventListener("mousedown", (e) => {
      // After a finger the browser plays a mouse too.
      if (this.onScreen || !(e.target instanceof HTMLCanvasElement)) return;
      // The middle one would scroll the page.
      if (e.button === 1) e.preventDefault();
      this.buttons.add(e.button);
    });
    window.addEventListener("mouseup", (e) => this.buttons.delete(e.button));
    window.addEventListener("pointercancel", () => this.buttons.clear());
    window.addEventListener("contextmenu", (e) => {
      if (this.flying) e.preventDefault();
    });
    window.addEventListener("mousemove", (e) => {
      if (this.held) push(this.aim, e.movementX, e.movementY, this.mouse);
    });
    window.addEventListener("wheel", (e) => {
      if (this.held && e.deltaY) this.wheeled = wheel(this.wheeled, e.deltaY);
    }, { passive: true });
    document.addEventListener("pointerlockchange", () => {
      this.centre();
      if (this.held) {
        this.heldAt = performance.now();
        // Too late: the flight is over.
        if (!this.wants) document.exitPointerLock();
        return;
      }
      if (!this.wants) return;
      this.wants = false;
      // Given and taken back at once: nobody has pressed anything, so the flight goes on without it.
      if (performance.now() - this.heldAt < 150) return this.onRefused();
      this.lostAt = performance.now();
      this.pressed = this.pressed.filter((m) => m !== "pause");
      this.onLost();
    });
    window.addEventListener("blur", () => {
      this.keys.clear();
      this.buttons.clear();
    });
  }

  /** Fingers on the screen fly the ship. The page shows other things then: see `.touch` in the style. */
  get usingTouch(): boolean {
    return this.onScreen;
  }

  private set usingTouch(on: boolean) {
    this.onScreen = on;
    document.documentElement.classList.toggle("touch", on);
  }

  /** The phone is flown by moving it, or will be as soon as its sensors speak. */
  get byMotion(): boolean {
    return this.onScreen && window.isSecureContext && this.tilt.wanted && !this.tilt.silent;
  }

  /** The keyboard steers, and neither pad nor joystick nor fingers. */
  get keyed(): boolean {
    return this.byKeys && !this.onScreen;
  }

  setKeys(keys: Keys): void {
    this.binds = keys;
    localStorage.setItem("keyboard", JSON.stringify(keys));
  }

  /** What stands on the keys of these jobs. */
  keyOf(...jobs: KeyJob[]): string {
    return namesOf(this.binds, jobs);
  }

  /** Whether the stick that is in use lifts the nose when it is pulled back. */
  get back(): boolean {
    return this.byMotion ? this.tilt.back : this.onScreen ? this.touchBack : this.invert;
  }

  /** The game has the mouse: no pointer, and moving it steers. */
  get held(): boolean {
    return !!document.pointerLockElement;
  }

  /** Where the mouse has been pushed, right and up as the nose goes. Nothing while it does not steer. */
  get aimed(): Aim | undefined {
    return this.held && this.moused ? { x: this.aim.x, y: this.mouseBack ? -this.aim.y : this.aim.y } : undefined;
  }

  /** Flight begins: from now on the mouse is a stick. */
  grab(tries = 4): void {
    if (this.mouse === "off") return;
    this.wants = true;
    const no = (): void => {
      if (!this.wants || this.held) return;
      // For a second after Esc the browser keeps it to itself.
      if (tries > 1) setTimeout(() => this.wants && !this.held && this.grab(tries - 1), 450);
      else {
        this.wants = false;
        this.onRefused();
      }
    };
    // Older browsers give nothing back, and those of phones and tablets may not know of it at all.
    const asked = document.getElementById("view")!.requestPointerLock?.() as Promise<void> | undefined;
    asked?.catch(no);
  }

  /** The pointer is wanted again. */
  release(): void {
    this.wants = false;
    this.wheeled = 0;
    this.buttons.clear();
    if (this.held) document.exitPointerLock();
  }

  private centre(): void {
    this.aim.x = this.aim.y = 0;
  }

  nextMouse(): void {
    this.mouse = nextSpeed(this.mouse);
    this.moused = this.mouse !== "off";
    localStorage.setItem("mouse", this.mouse);
  }

  /** Which way is up, for whatever steers. */
  get ups(): string {
    if (!this.keyed) return this.invert ? "Stick back: nose up" : "Stick back: nose down";
    if (this.moused) return this.mouseBack ? "Mouse back: nose up" : "Mouse forward: nose up";
    return `${this.keyOf("noseUp")}: nose up, ${this.keyOf("noseDown")}: down`;
  }

  toggleInvert(): void {
    if (this.byMotion) {
      this.tilt.flip();
      return;
    }
    if (this.onScreen) {
      this.touchBack = !this.touchBack;
      localStorage.setItem("touchBack", this.touchBack ? "up" : "down");
      return;
    }
    if (this.keyed && this.moused) {
      this.mouseBack = !this.mouseBack;
      localStorage.setItem("mouseBack", this.mouseBack ? "up" : "down");
      this.centre();
      return;
    }
    if (this.keyed) {
      this.setKeys(turnRound(this.binds));
      return;
    }
    this.invert = !this.invert;
    localStorage.setItem("stickBack", this.invert ? "up" : "down");
  }

  /** What is where on the joystick: as the pilot has set it, or as it is on most. */
  get setup(): Setup {
    return this.own ?? this.fresh;
  }

  /** The pilot has set it. */
  get known(): boolean {
    return !!this.own;
  }

  setUp(some: Setup): void {
    this.own = { ...this.setup, ...some };
    save(this.own);
  }

  clear(): void {
    const { turns, dead } = this.setup;
    this.own = { turns, dead };
  }

  /** Buttons pressed since the last call. */
  takeMenu(): MenuKey[] {
    return this.pressed.splice(0);
  }

  poll(dt: number): void {
    // On the map the usual ones zoom, whatever they do in flight.
    const binds = this.flying ? this.binds : USUAL;
    const k = (job: KeyJob): number => (this.keys.has(binds[job]) || (binds[job] === "ShiftLeft" && this.keys.has("ShiftRight")) ? 1 : 0);
    // A key is all or nothing, so it is eased in like a stick.
    const arrows = [k("slideRight") - k("slideLeft"), k("slideUp") - k("slideDown")] as const;
    const x = k("right") - k("left");
    const y = k("noseUp") - k("noseDown");
    let looks = k("look") > 0;
    this.kx += (x - this.kx) * ease(dt, x ? 0.14 : 0.06);
    this.ky += (y - this.ky) * ease(dt, y ? 0.14 : 0.06);

    const c = this.controls;
    let yaw = this.kx;
    let up = this.ky;
    c.roll = k("rollRight") - k("rollLeft");
    c.throttle = k("faster");
    c.brake = k("slower");
    c.boost = k("boost") > 0;
    c.fire = this.buttons.has(0) || k("fire") > 0;
    c.flare = k("flare") > 0;
    if (this.held) {
      c.boost ||= this.buttons.has(2);
      c.flare ||= this.buttons.has(1);
      if (this.wheeled > 0) c.throttle = 1;
      if (this.wheeled < 0) c.brake = 1;
      this.wheeled = Math.sign(this.wheeled) * Math.max(0, Math.abs(this.wheeled) - dt);
      // The keys steer: the mouse begins again from the middle.
      if (x || y) this.centre();
      const to = steer(this.aim);
      if (to.x || to.y) {
        yaw += to.x;
        up += this.mouseBack ? -to.y : to.y;
        this.moused = this.byKeys = true;
        this.usingPad = this.usingStick = this.usingTouch = false;
      }
    }
    this.look.x = this.look.y = 0;
    this.touch.show(this.flying && this.onScreen);
    if (this.onScreen) {
      const { touch } = this;
      document.documentElement.classList.toggle("tilts", this.tilt.on);
      if (this.tilt.on) {
        const by = this.tilt.fly(this.ship);
        yaw += by.yaw;
        up += by.pitch;
        c.roll += by.roll;
      } else {
        yaw += touch.stick.x;
        up += this.touchBack ? -touch.stick.y : touch.stick.y;
        c.roll += touch.has("rollRight") - touch.has("rollLeft");
      }
      c.throttle = Math.max(c.throttle, touch.has("faster"));
      c.brake = Math.max(c.brake, touch.has("slower"));
      c.boost ||= touch.has("boost") > 0;
      c.fire ||= touch.has("fire") > 0;
      c.flare ||= touch.has("flare") > 0;
    }

    const all = [...(navigator.getGamepads?.() ?? [])].filter((p): p is Gamepad => !!p?.connected);
    this.sticks = all.filter(isStick);
    const pads = all.filter((p) => !isStick(p));
    const pad = pads.find((p) => p.mapping === "standard") ?? pads[0];
    this.padName = pad?.id ?? "";
    if (pad) {
      const b = (i: number): number => pad.buttons[i]?.value ?? 0;
      const px = curve(pad.axes[0] ?? 0, PAD);
      const py = curve(pad.axes[1] ?? 0, PAD);
      yaw += px;
      up += this.invert ? py : -py;
      c.roll += b(5) - b(4);
      c.throttle = Math.max(c.throttle, b(7));
      c.brake = Math.max(c.brake, b(6));
      c.boost ||= b(0) > 0.5;
      c.fire ||= b(2) > 0.5;
      // B is under the thumb. Back does the same.
      c.flare ||= b(1) > 0.5 || b(8) > 0.5;
      this.look.x = curve(pad.axes[2] ?? 0, PAD);
      this.look.y = -curve(pad.axes[3] ?? 0, PAD);
      const now = pad.buttons.map((q) => q.pressed);
      looks ||= !!now[11];
      if (px || py || now.some(Boolean)) {
        this.usingPad = true;
        this.usingStick = this.usingTouch = this.byKeys = false;
        this.centre();
      }
      const menu: [number, MenuKey][] = [[0, "accept"], [1, "other"], [9, "pause"], [3, "invert"], [8, "back"], [2, "course"], [4, "prev"], [5, "next"], [12, "up"], [13, "down"], [14, "left"], [15, "right"]];
      for (const [i, m] of menu) if (now[i] && !this.was[i]) this.pressed.push(m);
      this.was = now;
      this.walk(dt, pad.axes[0] ?? 0, pad.axes[1] ?? 0);
    }
    this.zoom = c.throttle - c.brake;
    if (this.usingPad || this.zoom) this.leads = false;
    c.keeps = true;
    if (this.sticks.length) {
      const { sticks } = this;
      if (!this.own) this.fresh = guess(sticks);
      const { setup } = this;
      const side = curve(axisOf(sticks, setup.turn), deadOf(setup, "turn"));
      const twist = curve(axisOf(sticks, setup.roll), deadOf(setup, "roll"));
      const back = curve(axisOf(sticks, setup.pitch), deadOf(setup, "pitch"));
      const rolls = rollsOf(setup);
      yaw += rolls ? twist : side;
      c.roll += rolls ? side : twist;
      up += this.invert ? back : -back;
      const stands = axisOf(sticks, setup.lever);
      if (Math.abs(stands - this.left) > 0.1) this.leads = !this.zoom;
      if (this.leads && setup.lever) {
        const lever = speedOf(stands, deadOf(setup, "lever"));
        c.throttle = lever.throttle;
        c.brake = lever.brake;
        // It stays where it is put, and so does the speed.
        c.keeps = false;
      }
      if (this.leads || this.zoom) this.left = stands;
      const now = { fire: isDown(sticks, setup.fire), boost: isDown(sticks, setup.boost), pause: isDown(sticks, setup.pause) };
      c.fire ||= now.fire;
      c.boost ||= now.boost;
      c.flare ||= isDown(sticks, setup.flare);
      const hat = hatOf(sticks);
      this.look.x = clamp(this.look.x + hat.x, -1, 1);
      this.look.y = clamp(this.look.y + hat.y, -1, 1);
      if (side || back || Math.abs(stands - this.stood) > 0.1 || now.fire || now.boost || hat.x || hat.y) {
        this.usingStick = true;
        this.usingPad = this.usingTouch = this.byKeys = false;
        this.stood = stands;
        this.centre();
      }
      // In a menu the trigger is yes and the pause button goes back.
      if (now.fire && !this.wasStick.fire) this.pressed.push("accept");
      if (now.pause && !this.wasStick.pause) this.pressed.push("pause");
      this.wasStick = now;
      if (!pad) this.walk(dt, hat.x || axisOf(sticks, setup.turn), hat.y ? -hat.y : axisOf(sticks, setup.pitch));
    }
    c.side = c.lift = 0;
    if (this.flying) {
      const [side, lift] = [clamp(this.look.x + arrows[0], -1, 1), clamp(this.look.y + arrows[1], -1, 1)];
      if (looks) [this.look.x, this.look.y] = [side, lift];
      else {
        [c.side, c.lift] = [side, lift];
        this.look.x = this.look.y = 0;
      }
    }
    c.yaw = clamp(yaw, -1, 1);
    c.pitch = clamp(up, -1, 1);
    c.roll = clamp(c.roll, -1, 1);
  }

  /** A stick pushed to one side walks through a menu, step by step. */
  private walk(dt: number, x: number, y: number): void {
    const push = Math.max(Math.abs(x), Math.abs(y)) < 0.6 ? "" : Math.abs(y) >= Math.abs(x) ? (y < 0 ? "up" : "down") : x < 0 ? "left" : "right";
    this.again -= dt;
    if (push && (push !== this.push || this.again <= 0)) {
      this.again = push === this.push ? 0.16 : 0.4;
      this.pressed.push(push);
    }
    this.push = push;
  }

  rumble(strong: number, weak: number, ms: number): void {
    // A phone can only shake as a whole: for what hits it, not for every shot.
    if (this.onScreen && strong >= 0.3) navigator.vibrate?.(Math.min(250, ms * strong));
    if (!this.usingPad) return;
    const pad = [...(navigator.getGamepads?.() ?? [])].find((p) => p?.connected);
    void pad?.vibrationActuator
      ?.playEffect("dual-rumble", { duration: ms, strongMagnitude: clamp(strong, 0, 1), weakMagnitude: clamp(weak, 0, 1) })
      .catch(() => {});
  }
}

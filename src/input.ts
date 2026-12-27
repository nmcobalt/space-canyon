import { idle, type Controls } from "./core/flight";
import { clamp, ease } from "./core/noise";
import { HANDHELD } from "./device";
import { axisOf, curve, deadOf, guess, hatOf, isDown, isStick, load, rollsOf, save, speedOf, type Device, type Setup } from "./stick";
import { Tilt } from "./tilt";
import { Touch } from "./touch";

export type MenuKey = "accept" | "other" | "pause" | "invert" | "mute" | "back" | "course" | "hangar" | "up" | "down" | "left" | "right" | "prev" | "next" | "map";

const ARROWS: Record<string, MenuKey> = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" };

/** The dead zone of a gamepad. A joystick has its own, which the pilot sets. */
const PAD = 0.12;

/** Gamepad or joystick first, keyboard as a spare. Turns them all into what the pilot wants. */
export class Input {
  readonly controls: Controls = { ...idle(), crawls: true };
  readonly look = { x: 0, y: 0 };
  /** On: stick back lifts the nose, as in a plane. For the gamepad and the joystick. */
  invert = localStorage.getItem("stickBack") !== "down";
  /** The same for the keys, where W is up unless the pilot wants it otherwise: then S is. */
  private keysBack = localStorage.getItem("keysBack") === "up";
  /** The same for the stick on the screen, where up is up unless the pilot wants it otherwise. */
  private touchBack = localStorage.getItem("touchBack") === "up";
  padName = "";
  usingPad = false;
  /** W A S D steered last. With a joystick, too, some keys are pressed, such as I: they do not count. */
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
  private trigger = false;
  private pressed: MenuKey[] = [];
  private was: boolean[] = [];
  /** Which way the stick is pushed in a menu, and seconds until that counts again. */
  private push = "";
  private again = 0;
  private kx = 0;
  private ky = 0;

  constructor() {
    this.usingTouch = HANDHELD;
    window.addEventListener("keydown", (e) => {
      // A slider has its own use for the arrows.
      if (e.ctrlKey || e.metaKey || e.altKey || (e.target instanceof HTMLInputElement && e.code !== "Escape")) return;
      if (/^Arrow/.test(e.code) || (e.code === "Space" && !(e.target instanceof HTMLButtonElement))) e.preventDefault();
      // A key still held from flying must not press a menu button.
      if (e.repeat) {
        if (/^Arrow/.test(e.code)) this.pressed.push(ARROWS[e.code]!);
        if (e.code === "Space" || e.code === "Enter") e.preventDefault();
        return;
      }
      this.keys.add(e.code);
      if (/^Key[WASD]$/.test(e.code)) this.byKeys = true;
      this.usingPad = this.usingStick = this.usingTouch = false;
      const menu: Record<string, MenuKey> = { Escape: "pause", KeyP: "pause", KeyI: "invert", KeyM: "mute", KeyN: "other", KeyC: "course", KeyH: "hangar", KeyG: "map", ...ARROWS };
      const m = menu[e.code];
      if (m) this.pressed.push(m);
    });
    window.addEventListener("keyup", (e) => this.keys.delete(e.code));
    window.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "touch") {
        this.usingTouch = true;
        this.usingPad = this.usingStick = false;
      } else if (e.button === 0 && e.target instanceof HTMLCanvasElement) this.trigger = true;
    });
    for (const type of ["pointerup", "pointercancel"]) window.addEventListener(type, () => (this.trigger = false));
    window.addEventListener("blur", () => {
      this.keys.clear();
      this.trigger = false;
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

  /** Whether the stick that is in use, or the key S, lifts the nose when it is pulled back. */
  get back(): boolean {
    return this.byMotion ? this.tilt.back : this.onScreen ? this.touchBack : this.keyed ? this.keysBack : this.invert;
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
    if (this.keyed) {
      this.keysBack = !this.keysBack;
      localStorage.setItem("keysBack", this.keysBack ? "up" : "down");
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
    const k = (...codes: string[]): number => (codes.some((c) => this.keys.has(c)) ? 1 : 0);
    // A key is all or nothing, so it is eased in like a stick.
    const arrows = [k("ArrowRight") - k("ArrowLeft"), k("ArrowUp") - k("ArrowDown")] as const;
    const x = k("KeyD") - k("KeyA");
    const y = k("KeyS") - k("KeyW");
    let looks = k("ShiftLeft", "ShiftRight") > 0;
    this.kx += (x - this.kx) * ease(dt, x ? 0.14 : 0.06);
    this.ky += (y - this.ky) * ease(dt, y ? 0.14 : 0.06);

    const c = this.controls;
    let yaw = this.kx;
    let up = this.keysBack ? this.ky : -this.ky;
    c.roll = k("KeyE") - k("KeyQ");
    c.throttle = k("KeyR");
    c.brake = k("KeyF");
    c.boost = this.keys.has("Space");
    c.fire = this.trigger || this.keys.has("KeyX");
    c.flare = this.keys.has("KeyV");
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

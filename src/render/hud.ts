import { Vector3 } from "three";
import type { Hunt } from "../core/hunt";
import type { Missiles } from "../core/missiles";
import type { Cordon } from "../core/cordon";
import { ROW } from "../core/course";
import { clamp } from "../core/noise";
import { Core } from "../core/reactor";
import type { Battery } from "../core/turrets";
import type { World } from "../core/world";
import { GATE } from "../core/course";
import { ASTRAY, type Craft, type Flight } from "../core/flight";
import { drawRadar } from "./radar";

export const HUD_W = 1640;
export const HUD_H = 1000;
const CX = HUD_W / 2;
const CY = HUD_H / 2;
const R = 372;
/** Drawn smaller than it is laid out: it is sent to the graphics card every time, and that is what costs. */
const DETAIL = 0.8;
/** The radar: where it stands and how big it is. */
const RX = CX + R + 190;
const RY = CY + 270;
const RR = 104;
/** The map of the whole way, beside the radar: its middle, its lower end, its height and half its width. */
const MX = RX + RR + 72;
const MY = RY + RR - 6;
const MH = 316;
const MW = 44;
const deg = Math.PI / 180;
const EDGE = "rgba(24, 9, 4, 0.55)";
/** Over snow or pale sand the marks need more of an outline to be read. */
const PALE_EDGE = "rgba(4, 22, 38, 0.92)";
let edge = EDGE;
/** How much wider the outline is than the line. */
const HALO = 4;

const MINT = "#7dffe0";
const AMBER = "#ffc046";
const RED = "#ff5b45";
const FOE = "#ff6fe0";
const CORE = "#9cc8ff";
/** How far from the middle the mark of the mouse goes. */
const AIM = 150;
const FONT = '"Bahnschrift", "DIN Alternate", "Roboto Condensed", "Segoe UI", sans-serif';

/** Draws the hologram: one broken ring around the view, with everything the pilot needs on it. */
export class Hud {
  readonly canvas = document.createElement("canvas");
  private g: CanvasRenderingContext2D;
  private message = "";
  private messageLeft = 0;
  private messageColor = MINT;
  private shownShield = 1;
  /** What throws flares: the name of the button in the pilot's hands. */
  flareKey = "V";
  /** Where the mouse has been pushed, 1 at most, if it steers. */
  aim?: { x: number; y: number };
  private blank = false;
  private paid = 0;
  private paidLeft = 0;
  private way?: { world: World; path: Path2D; loops: Path2D; narrow: Path2D; x(d: number): number; y(d: number): number };
  private v = new Vector3();

  constructor() {
    this.canvas.width = HUD_W * DETAIL;
    this.canvas.height = HUD_H * DETAIL;
    // Kept in main memory: reading it back from the graphics card on every frame took 19 ms.
    this.g = this.canvas.getContext("2d", { willReadFrequently: true })!;
    this.g.scale(DETAIL, DETAIL);
    this.g.lineJoin = "round";
  }

  say(text: string, level: "info" | "warn" | "danger", seconds = 1.6): void {
    this.message = text;
    this.messageLeft = seconds;
    this.messageColor = level === "info" ? MINT : level === "warn" ? AMBER : RED;
  }

  /** Credits earned: they show for a moment, added up when they come close together. */
  pay(credits: number): void {
    this.paid = (this.paidLeft > 0 ? this.paid : 0) + credits;
    this.paidLeft = 2;
  }

  /** Returns whether there was anything to clear. */
  clear(): boolean {
    if (this.blank) return false;
    this.g.clearRect(0, 0, HUD_W, HUD_H);
    this.messageLeft = this.paidLeft = 0;
    return (this.blank = true);
  }

  private arc(from: number, to: number, r: number, width: number, color: string, alpha: number): void {
    const g = this.g;
    g.globalAlpha = alpha;
    g.beginPath();
    g.arc(CX, CY, r, Math.min(from, to), Math.max(from, to));
    this.line(color, width);
  }

  /** Strokes the path with a dark edge, which keeps it readable against a bright sky. */
  private line(color: string, width: number): void {
    const g = this.g;
    g.strokeStyle = edge;
    g.lineWidth = width + HALO;
    g.stroke();
    g.strokeStyle = color;
    g.lineWidth = width;
    g.stroke();
  }

  /** A gauge in cells: `fill` of it lit, from `from` towards `to` (radians, clockwise, 0 on the right). */
  private cells(from: number, to: number, n: number, r: number, width: number, fill: number, color: string): void {
    const step = (to - from) / n;
    for (let i = 0; i < n; i++) {
      const part = Math.min(1, Math.max(0, fill * n - i));
      const a = from + step * (i + 0.1);
      const b = from + step * (i + 0.9);
      this.arc(a, b, r, width, color, 0.2);
      if (part > 0) this.arc(a, a + (b - a) * part, r, width, color, 0.95);
    }
  }

  /** Whether the ground out there is so light that it swallows thin marks. */
  pale = false;

  private text(s: string, x: number, y: number, size: number, align: CanvasTextAlign, color = MINT, alpha = 1): void {
    const g = this.g;
    g.globalAlpha = alpha;
    g.fillStyle = color;
    g.textAlign = align;
    g.font = `600 ${size}px ${FONT}`;
    g.strokeStyle = edge;
    g.lineWidth = 6;
    g.strokeText(s, x, y);
    g.fillText(s, x, y);
  }

  /** The whole way from above, start at the bottom and the core at the top. Much narrower than it is long, so its turns are drawn larger. */
  private route(f: Flight, hunt: Hunt, time: number): void {
    const g = this.g;
    const { course, core } = f.world;
    if (this.way?.world !== f.world) {
      const STEPS = 110;
      const xs = Array.from({ length: STEPS + 1 }, (_, i) => course.centre((i / STEPS) * course.length));
      const low = Math.min(...xs);
      const high = Math.max(...xs);
      const k = MW / Math.max(120, (high - low) / 2);
      const x = (d: number): number => MX + (course.centre(d) - (low + high) / 2) * k;
      const y = (d: number): number => MY - (d / course.length) * MH;
      const path = new Path2D();
      const narrow = new Path2D();
      xs.forEach((_, i) => path.lineTo(x((i / STEPS) * course.length), y((i / STEPS) * course.length)));
      for (let s = 0; s < course.last; s++) {
        if (!course.narrow(s)) continue;
        const from = (s + 0.2) * 420;
        narrow.moveTo(x(from), y(from));
        for (let d = from; d < from + 260; d += ROW * 8) narrow.lineTo(x(d), y(d));
      }
      // The tunnels as loops beside it.
      const loops = new Path2D();
      for (const t of f.world.tunnels) {
        const mid = (t.from + t.to) / 2;
        loops.moveTo(x(t.from), y(t.from));
        loops.quadraticCurveTo(x(mid) + t.side * 30, y(mid), x(t.to), y(t.to));
      }
      this.way = { world: f.world, loops, path, narrow, x, y };
    }
    const { path, narrow, loops, x, y } = this.way;
    const d = clamp(-f.pos.z, 0, course.length);
    const line = (p: Path2D, color: string, width: number): void => {
      g.strokeStyle = color;
      g.lineWidth = width;
      g.stroke(p);
    };
    g.lineCap = "round";
    g.globalAlpha = 0.34;
    line(path, "#1b0b08", 19);
    g.globalAlpha = 0.45;
    line(path, MINT, 4);
    g.globalAlpha = 0.85;
    line(loops, MINT, 3);
    g.globalAlpha = 0.95;
    line(narrow, AMBER, 7);
    // What is behind you is solid.
    g.save();
    g.beginPath();
    g.rect(MX - 90, y(d), 180, MH + 30);
    g.clip();
    line(path, MINT, 7);
    g.restore();
    g.lineCap = "butt";
    const spot = (at: number, size: number, color: string): void => {
      g.beginPath();
      g.arc(x(at), y(at), size, 0, Math.PI * 2);
      g.strokeStyle = edge;
      g.lineWidth = 5;
      g.stroke();
      g.fillStyle = color;
      g.fill();
    };
    g.globalAlpha = core.alive ? 0.8 + 0.2 * Math.sin(time * 5) : 0.35;
    const cx = x(course.length);
    const cy = y(course.length) - 4;
    g.beginPath();
    g.moveTo(cx, cy - 16);
    g.lineTo(cx + 14, cy);
    g.lineTo(cx, cy + 16);
    g.lineTo(cx - 14, cy);
    g.closePath();
    g.strokeStyle = edge;
    g.lineWidth = 6;
    g.stroke();
    g.fillStyle = CORE;
    g.fill();
    this.text("CORE", cx, cy - 26, 22, "center", CORE);
    for (const { flight: foe } of hunt.foes) if (foe.alive && !foe.safe) spot(clamp(-foe.pos.z, 0, course.length), 7, FOE);
    g.globalAlpha = 1;
    spot(d, 10, "#ffffff");
    this.text(`${(Math.max(0, course.length - d) / 1000).toFixed(1)} KM`, MX, RY + RR + 32, 26, "center", MINT);
  }

  /** What is left of the core, and where it is when it is out of sight. */
  private target(f: Flight): void {
    const { core } = f.world;
    const g = this.g;
    const part = core.health / Core.HEALTH;
    const color = part < 0.35 ? AMBER : CORE;
    const n = 20;
    for (let i = 0; i < n; i++) {
      g.globalAlpha = i < part * n ? 0.95 : 0.22;
      g.fillStyle = edge;
      g.fillRect(CX - 172 + i * 17.2 - 2, 146, 18, 18);
      g.fillStyle = color;
      g.fillRect(CX - 172 + i * 17.2, 148, 14, 14);
    }
    this.text("CORE", CX, 128, 30, "center", color);
    this.v.copy(core.pos).sub(f.pos).applyQuaternion(f.quat.clone().invert());
    const off = Math.atan2(Math.hypot(this.v.x, this.v.y), -this.v.z);
    if (off < 0.55) return;
    g.save();
    g.translate(CX, CY);
    g.rotate(Math.atan2(-this.v.y, this.v.x));
    g.globalAlpha = 0.95;
    g.beginPath();
    g.moveTo(R - 58, 0);
    g.lineTo(R - 96, -30);
    g.lineTo(R - 84, 0);
    g.lineTo(R - 96, 30);
    g.closePath();
    g.strokeStyle = edge;
    g.lineWidth = 8;
    g.stroke();
    g.fillStyle = color;
    g.fill();
    g.restore();
  }

  /** The flares that are left, and while a missile is on its way: where from, how far, and what to do. */
  private defence(time: number, f: Flight, missiles: Missiles): void {
    const g = this.g;
    const { left, burning } = f.flares;
    const { count, rate } = f.loadout.decoy;
    const low = left < rate * 3;
    const color = !left ? RED : low ? AMBER : MINT;
    this.text(String(left), CX - R - 48, CY + 142, 44, "right", color);
    this.text("FLARES", CX - R - 50, CY + 170, 22, "right", color, 0.75);
    g.globalAlpha = 1;
    // One box for a tenth of them.
    for (let i = 0; i < 10; i++) {
      const lit = i < Math.ceil((left / count) * 10);
      g.globalAlpha = lit ? 0.95 : 0.22;
      g.fillStyle = edge;
      g.fillRect(CX - R - 62 - i * 14, CY + 182, 12, 12);
      g.fillStyle = color;
      g.fillRect(CX - R - 60 - i * 14, CY + 184, 8, 8);
    }
    const { next } = missiles;
    if (!next || !f.alive) return;
    const { far, left: seconds } = next;
    const on = Math.sin(time * (seconds < 1.2 ? 40 : 20)) > -0.4;
    if (on) this.text("MISSILE", CX, CY + 200, 52, "center", RED);
    this.text(`${Math.round(far / 10) * 10} M`, CX, CY + 236, 30, "center", RED);
    if (left && !burning.length) this.text(`${this.flareKey}: FLARES`, CX, CY + 270, 26, "center", AMBER);
    for (const m of missiles.list) {
      if (!m.homing) continue;
      this.v.copy(m.pos).sub(f.pos).applyQuaternion(f.quat.clone().invert());
      // In view it has its own mark.
      if (-this.v.z > Math.hypot(this.v.x, this.v.y) * 1.6) continue;
      g.save();
      g.translate(CX, CY);
      g.rotate(Math.atan2(-this.v.y, this.v.x));
      g.globalAlpha = m === next.missile && !on ? 0.35 : 0.95;
      g.beginPath();
      for (const r of [R - 44, R - 74]) {
        g.moveTo(r - 22, -44);
        g.lineTo(r, 0);
        g.lineTo(r - 22, 44);
      }
      this.line(RED, 9);
      g.restore();
    }
  }

  private radar(time: number, f: Flight, hunt: Hunt, missiles: Missiles, battery?: Battery): void {
    const { foe } = hunt;
    drawRadar({ g: this.g, line: (color, width) => this.line(color, width), edge, ink: MINT }, { x: RX, y: RY, r: RR }, time, f, hunt, missiles, battery);
    if (foe?.alive) this.text(`${Math.round(foe.pos.distanceTo(f.pos) / 10) * 10} M`, RX, RY + RR + 32, 26, "center", FOE);
  }

  draw(dt: number, time: number, f: Flight, best: number, scale: number, hunt: Hunt, battery: Battery, cordon: Cordon, missiles: Missiles): void {
    const g = this.g;
    this.blank = false;
    edge = this.pale ? PALE_EDGE : EDGE;
    g.clearRect(0, 0, HUD_W, HUD_H);
    g.lineCap = "butt";
    this.gauges(dt, time, f, f.speed * 3.6, "KM/H", (f.speed - f.loadout.ship.slow) / (f.loadout.ship.boost - f.loadout.ship.slow), Math.round(f.altitude), "ALT M", f.altitude / 160);
    this.nose(f, scale);
    this.radar(time, f, hunt, missiles, battery);
    this.defence(time, f, missiles);
    this.route(f, hunt, time);
    if (cordon.out > 0 && f.alive && !f.safe) {
      if (Math.sin(time * 20) > -0.5) this.text(-f.pos.z < GATE ? "GO BACK IN" : "GET BACK DOWN", CX, CY - 116, 56, "center", RED);
      this.arc(200 * deg, 340 * deg, R - 34, 12, RED, 0.35 + 0.6 * cordon.alarm);
    }
    if (f.astray > ASTRAY && f.alive && cordon.out <= 0) {
      if (Math.sin(time * 20) > -0.5) this.text("WRONG WAY", CX, CY - 116, 56, "center", RED);
      this.text("TURN AROUND", CX, CY - 78, 28, "center", RED);
      this.arc(200 * deg, 340 * deg, R - 34, 12, RED, 0.35 + 0.6 * Math.min(1, f.astray - ASTRAY));
    }
    const { closest } = hunt;
    const behind = closest && this.v.copy(closest.flight.pos).sub(f.pos).applyQuaternion(f.quat.clone().invert()).z > 0;
    if (behind && !missiles.next && hunt.lock > 0.35 && Math.sin(time * 22) > -0.4) this.text("BEHIND YOU", CX, CY + 205, 36, "center", RED);

    // How far along.
    this.text(`${(f.distance / 1000).toFixed(1)} KM`, CX, 92, 46, "center", f.distance > best && best > 0 ? AMBER : MINT);
    if (battery.atCore) this.target(f);
    else if (best > 0)
      this.text(f.distance > best ? "NEW RECORD" : `BEST ${(best / 1000).toFixed(1)}`, CX, 124, 22, "center", MINT, 0.75);

    this.words(dt);
    g.globalAlpha = 1;
  }

  /** Shield, hull, speed, height and the heat of the laser: the ring itself. Speed and height as they are to be written, and as a part of the whole. */
  private gauges(dt: number, time: number, f: Craft, fast: number | string, fastIn: string, part: number, high: number | string, highIn: string, up: number): void {
    const { ship, shield } = f.loadout;

    // Shield along the bottom, hull right under it.
    const s = f.shield / shield.capacity;
    this.shownShield += (s - this.shownShield) * Math.min(1, dt * 14);
    const low = s < 0.3;
    const blink = !low || Math.sin(time * 14) > -0.2;
    const hurt = f.calm < 0.35;
    const color = s <= 0 ? RED : low ? AMBER : hurt ? "#ffffff" : MINT;
    if (blink || s <= 0) this.cells(132 * deg, 48 * deg, 26, R, 20, this.shownShield, color);
    if (s <= 0 && blink) this.arc(48 * deg, 132 * deg, R, 3, RED, 0.9);
    const hull = f.hull / ship.hull;
    this.cells(118 * deg, 62 * deg, 12, R + 25, 7, hull, hull < 0.4 ? RED : hull < 1 ? AMBER : MINT);
    this.text(s <= 0 ? "NO SHIELD" : "SHIELD", CX, CY + R - 28, 24, "center", color, blink ? 0.95 : 0.35);

    // Speed on the left, with the boost tank beside it.
    const pace = clamp(part, 0, 1);
    this.arc(152 * deg, 208 * deg, R, 2, MINT, 0.4);
    this.arc(152 * deg, (152 + 56 * pace) * deg, R, 9, f.boosting ? AMBER : MINT, 0.95);
    this.cells(152 * deg, 208 * deg, 8, R + 22, 8, f.boostFuel, f.boosting ? AMBER : MINT);
    this.text(typeof fast === "string" ? fast : String(Math.round(fast)), CX - R - 48, CY + 16, 74, "right", f.boosting ? AMBER : MINT);
    this.text(fastIn, CX - R - 50, CY + 48, 24, "right", MINT, 0.75);
    if (f.boosting) this.text("BOOST", CX - R - 50, CY - 58, 28, "right", AMBER);

    // Height above the ground on the right.
    const ground = f.altitude < 14 ? AMBER : MINT;
    this.arc(-28 * deg, 28 * deg, R, 2, MINT, 0.4);
    this.arc((28 - 56 * clamp(up, 0, 1)) * deg, 28 * deg, R, 9, ground, 0.95);
    // Heat of the laser beside it.
    const { heat, jammed } = f.guns;
    if (!jammed || Math.sin(time * 16) > -0.3)
      this.cells(28 * deg, -28 * deg, 8, R + 22, 8, heat, jammed ? RED : heat > 0.7 ? AMBER : MINT);
    if (jammed) this.text("HOT", CX + R + 50, CY - 58, 28, "left", RED);
    this.text(String(high), CX + R + 48, CY + 16, 74, "left", ground);
    this.text(highIn, CX + R + 50, CY + 48, 24, "left", MINT, 0.75);
  }

  /** Rock close by: a warning on the ring, on the side it is. */
  private rock(f: Craft): void {
    if (f.clearance >= 11) return;
    this.v.copy(f.clearNormal).negate().applyQuaternion(f.quat.clone().invert());
    if (Math.hypot(this.v.x, this.v.y) <= 0.3) return;
    const a = Math.atan2(-this.v.y, this.v.x);
    const near = 1 - f.clearance / 11;
    this.arc(a - 0.2, a + 0.2, R - 66, 5 + 12 * near, near > 0.6 ? RED : AMBER, 0.35 + 0.65 * near);
  }

  /** The nose, the way the ship really takes, and what is close to it. */
  private nose(f: Craft, scale: number): void {
    const g = this.g;
    this.rock(f);
    // Nose, and the path the ship really takes.
    g.globalAlpha = 0.95;
    g.beginPath();
    g.moveTo(CX - 30, CY);
    g.lineTo(CX - 11, CY);
    g.moveTo(CX + 11, CY);
    g.lineTo(CX + 30, CY);
    g.moveTo(CX, CY - 24);
    g.lineTo(CX, CY - 11);
    this.line(MINT, 4);
    this.v.copy(f.vel).applyQuaternion(f.quat.clone().invert());
    if (this.v.z < -5) {
      const x = CX + Math.max(-300, Math.min(300, (this.v.x / -this.v.z) * scale));
      const y = CY - Math.max(-300, Math.min(300, (this.v.y / -this.v.z) * scale));
      g.globalAlpha = 0.75;
      g.beginPath();
      g.arc(x, y, 9, 0, Math.PI * 2);
      this.line(MINT, 3);
    }
  }

  /** The mouse as a stick: how far it is out of the middle, and to which side. The ring is as far as it goes. */
  private stick(): void {
    if (!this.aim) return;
    const { g } = this;
    const { x, y } = this.aim;
    const far = Math.hypot(x, y);
    const [px, py] = [CX + x * AIM, CY - y * AIM];
    g.globalAlpha = 0.12 + 0.3 * far * far;
    g.beginPath();
    g.arc(CX, CY, AIM, 0, Math.PI * 2);
    this.line("#ffffff", 2);
    if (far * AIM > 44) {
      const from = 34 / (far * AIM);
      g.globalAlpha = 0.45;
      g.beginPath();
      g.moveTo(CX + x * AIM * from, CY - y * AIM * from);
      g.lineTo(px, py);
      this.line("#ffffff", 2);
    }
    g.globalAlpha = 0.95;
    g.beginPath();
    g.arc(px, py, 5, 0, Math.PI * 2);
    this.line("#ffffff", 5);
  }

  /** What has just been earned, and what there is to say. */
  private words(dt: number): void {
    this.stick();
    if (this.paidLeft > 0) {
      this.paidLeft -= dt;
      this.text(`+${this.paid.toLocaleString("en")} CREDITS`, CX, CY - 246, 34, "center", AMBER, clamp(this.paidLeft * 3, 0, 1));
    }
    if (this.messageLeft > 0) {
      this.messageLeft -= dt;
      this.text(this.message, CX, CY - 190, 44, "center", this.messageColor, Math.min(1, this.messageLeft * 4));
    }
  }
}

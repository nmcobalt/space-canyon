import { CanvasTexture, LinearFilter, Vector3 } from "three";
import { clamp } from "../core/noise";
import { Flight, type Craft } from "../core/flight";
import type { Hunt } from "../core/hunt";
import type { ShipId } from "../core/data";
import type { Missiles } from "../core/missiles";
import { Core } from "../core/reactor";
import { bearing, HEARS, type Rwr } from "../core/rwr";
import type { Battery } from "../core/turrets";
import { FOE } from "./foe";
import { drawRadar } from "./radar";
import { Scope } from "./scope";
import { shipShape } from "./ships";

/** Where a page stands in the picture: left, lower, right and upper edge. */
export type Page = [number, number, number, number];
/** The big screen, and beside it the round one of the warning receiver, as high as wide. */
const WIDE = 1520;
const H = 240;
const ALL = WIDE + H;
/** How wide the part in the middle is, that shows what lies ahead. */
const W = 320;
/** Finer than it is laid out: it is large, and seen from close by. */
const FINE = 1.15;
export const PAGES = { wide: [0, 1, WIDE / ALL, 0] as Page, threat: [WIDE / ALL, 1, 1, 0] as Page } as const;
/** Where the first page ends, for the shader. */
export const SPLIT = WIDE / ALL;

const RED = "#ff5b45";
const AMBER = "#ffc046";
const DARK = "#04090b";
const FONT = '"Bahnschrift", "DIN Alternate", "Roboto Condensed", "Segoe UI", sans-serif';

/** What there is to show, and who is about. */
export interface Shown {
  time: number;
  f: Craft;
  hunt: Pick<Hunt, "lock">;
  rwr: Pick<Rwr, "contacts">;
  fight?: { hunt: Hunt; missiles: Missiles; battery: Battery };
}

/** One part of the big screen: where it is, how often it is drawn, in seconds, and what. */
interface Part {
  x: number;
  w: number;
  every: number;
  draw(s: Shown): void;
  old: number;
}

/**
 * The big screen of the cockpit, in five parts, and the round scope: the ship, the land from above with all who are about,
 * what lies ahead, the list of threats, and guns and engine.
 */
export class Screens {
  readonly texture: CanvasTexture;
  private g: CanvasRenderingContext2D;
  private shape = document.createElement("canvas");
  private ink = "#7dffe0";
  private round = false;
  private wait = 0;
  private scope: Scope;
  /** Another ship: all of it is drawn at once. */
  private anew = true;
  private hitFrom = 0;
  private hitAge = 9;
  private v = new Vector3();
  private readonly parts: Part[];

  constructor() {
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(ALL * FINE);
    canvas.height = Math.round(H * FINE);
    this.g = canvas.getContext("2d", { willReadFrequently: true })!;
    this.g.scale(FINE, FINE);
    this.scope = new Scope(this.g, W / 2, 128);
    this.texture = new CanvasTexture(canvas);
    // As with the hologram: sent as it is, the shader does the rest.
    this.texture.flipY = false;
    this.texture.generateMipmaps = false;
    this.texture.minFilter = LinearFilter;
    this.shape.width = this.shape.height = 180;
    const part = (x: number, w: number, rate: number, draw: (s: Shown) => void): Part => ({ x, w, every: 1 / rate, draw: draw.bind(this), old: 9 });
    this.parts = [part(0, 280, 7, this.ship), part(280, W, 14, this.around), part(600, W, 20, this.level), part(920, W, 9, this.threats), part(1240, 280, 8, this.power), part(WIDE, H, 9, this.threat)];
  }

  /** `ink` is the colour this ship's screens write in, `round` whether the big one has round ends. */
  fit(ship: string, ink: string, round = false): void {
    this.ink = ink;
    this.round = round;
    this.anew = true;
    const g = this.shape.getContext("2d")!;
    g.clearRect(0, 0, 180, 180);
    // The ship from above, from its own model.
    const all = new Path2D();
    const p = shipShape(ship as ShipId).getAttribute("position");
    const v = this.v;
    for (let i = 0; i < p.count; i += 3) {
      const at = [0, 1, 2].map((j) => {
        v.fromBufferAttribute(p, i + j);
        return [90 + v.x * 13, 100 + v.z * 13] as const;
      });
      const [a, b, c] = at as [readonly [number, number], readonly [number, number], readonly [number, number]];
      // All of them the same way round, or two that lie on each other would cancel out.
      const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      for (const [k, q] of (area > 0 ? [a, b, c] : [a, c, b]).entries()) {
        if (k) all.lineTo(q[0], q[1]);
        else all.moveTo(q[0], q[1]);
      }
      all.closePath();
    }
    g.lineJoin = "round";
    g.strokeStyle = g.fillStyle = "#fff";
    g.lineWidth = 4;
    g.stroke(all);
    // Only the outline stays solid.
    g.globalCompositeOperation = "destination-out";
    g.globalAlpha = 0.8;
    g.fill(all, "nonzero");
    g.globalAlpha = 1;
    g.globalCompositeOperation = "source-over";
  }

  /** Something hit the ship from this direction, as the pilot sees it. */
  hit(dir: Vector3): void {
    this.hitFrom = Math.atan2(dir.x, -dir.z);
    this.hitAge = 0;
  }

  private text = (s: string, x: number, y: number, size: number, align: CanvasTextAlign, color = this.ink, alpha = 1): void => {
    const { g } = this;
    g.globalAlpha = alpha;
    g.fillStyle = color;
    g.textAlign = align;
    g.font = `600 ${size}px ${FONT}`;
    g.fillText(s, x, y);
    g.globalAlpha = 1;
  };

  /** Every time one or two parts of it, those that have waited longest for their turn. */
  update(dt: number, s: Shown): void {
    this.hitAge += dt;
    this.wait += dt;
    if (this.wait < 1 / 41) return;
    const { parts } = this;
    const all = this.anew;
    if (all) {
      this.anew = false;
      this.g.fillStyle = DARK;
      this.g.fillRect(0, 0, WIDE, H);
    }
    for (const p of parts) p.old += this.wait;
    this.wait = 0;
    const due = [...parts].sort((a, b) => b.old / b.every - a.old / a.every);
    for (const p of all ? parts : due.slice(0, 2)) if (all || p.old > p.every * 0.6) this.paint(p, s);
    this.texture.needsUpdate = true;
  }

  private paint(p: Part, s: Shown): void {
    const { g } = this;
    p.old = 0;
    g.save();
    g.beginPath();
    g.rect(p.x, 0, p.w, H);
    g.clip();
    g.translate(p.x, 0);
    g.fillStyle = DARK;
    g.fillRect(0, 0, p.w, H);
    // A thin line between two parts.
    if (p.x && p.x < WIDE) {
      g.globalAlpha = 0.3;
      g.fillStyle = this.ink;
      g.fillRect(0, 10, 1.5, H - 20);
      g.globalAlpha = 1;
    }
    // Where the ends are round, what stands there moves in.
    if (this.round && (p.x === 0 || p.x + p.w === WIDE)) {
      g.translate(p.x === 0 ? p.w : 0, H / 2);
      g.scale(0.88, 0.88);
      g.translate(p.x === 0 ? -p.w : 0, -H / 2);
    }
    p.draw(s);
    g.restore();
  }

  private head(title: string, right = "", color = this.ink, w = W): void {
    const { g } = this;
    this.text(title, 12, 26, 23, "left");
    if (right) this.text(right, w - 12, 26, 21, "right", color, 0.95);
    g.globalAlpha = 0.35;
    g.fillStyle = this.ink;
    g.fillRect(12, 34, w - 24, 2);
    g.globalAlpha = 1;
  }

  private ship({ time, f }: Shown): void {
    const { g, ink } = this;
    const { ship, shield } = f.loadout;
    const s = clamp(f.shield / shield.capacity, 0, 1);
    const h = clamp(f.hull / ship.hull, 0, 1);
    const [cx, cy] = [96, 138];
    this.head(ship.name.toUpperCase(), s <= 0 ? "NO SHIELD" : f.calm < shield.delay && s < 1 ? "HIT" : s < 1 ? "CHARGING" : "", s <= 0 ? RED : AMBER, 280);
    // The ship itself takes the colour of its hull.
    g.drawImage(this.shape, cx - 76, cy - 76, 152, 152);
    g.globalCompositeOperation = "multiply";
    g.fillStyle = h < 0.4 ? RED : h < 1 ? AMBER : ink;
    g.fillRect(cx - 84, cy - 84, 168, 168);
    g.globalCompositeOperation = "source-over";
    // The shield around it, in pieces that go out one by one.
    const n = 24;
    g.lineWidth = 9;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const lit = i < s * n;
      const near = Math.cos(a - this.hitFrom) > 0.72 && this.hitAge < 0.5;
      g.strokeStyle = near ? "#ffffff" : s < 0.3 ? AMBER : ink;
      g.globalAlpha = near ? 1 : lit ? 0.85 : 0.14;
      g.beginPath();
      g.arc(cx, cy, 86, a - Math.PI / 2 + 0.03, a - Math.PI / 2 + (Math.PI * 2) / n - 0.03);
      g.stroke();
    }
    this.text("SHIELD", 198, 70, 20, "left", ink, 0.75);
    this.text(String(Math.max(0, Math.round(f.shield))), 198, 112, 46, "left", s <= 0 ? (Math.sin(time * 12) > 0 ? RED : "#5a1c14") : s < 0.3 ? AMBER : ink);
    this.text("HULL", 198, 158, 20, "left", ink, 0.75);
    this.text(String(Math.max(0, Math.round(f.hull))), 198, 200, 46, "left", h < 0.4 ? RED : h < 1 ? AMBER : ink);
  }

  /**
   * The round scope of the warning receiver. The ship in the middle, nose up: who is near the middle is near the ship. An
   * arrow is a ship, a square a gun, a red dart a missile. Amber round it: it takes aim. Red, and a red piece of the rim: it shoots.
   */
  private threat({ time, f, rwr }: Shown): void {
    const { g, ink } = this;
    const [cx, cy, R] = [H / 2, H / 2, 114];
    const ring = (r: number, width: number, color: string, alpha: number): void => {
      g.globalAlpha = alpha;
      g.strokeStyle = color;
      g.lineWidth = width;
      g.beginPath();
      g.arc(cx, cy, r, 0, Math.PI * 2);
      g.stroke();
    };
    ring(R - 16, 2.5, ink, 0.6);
    ring((R - 16) * 0.5, 2, ink, 0.4);
    g.fillStyle = ink;
    for (let i = 0; i < 12; i++) {
      g.save();
      g.translate(cx, cy);
      g.rotate((i * Math.PI) / 6);
      g.globalAlpha = i ? 0.55 : 1;
      g.fillRect(i ? -1.5 : -3, -(R - 16), i ? 3 : 6, i % 3 ? 7 : 13);
      g.restore();
    }
    g.globalAlpha = 0.9;
    g.beginPath();
    g.moveTo(cx, cy - 11);
    g.lineTo(cx + 8, cy + 9);
    g.lineTo(cx - 8, cy + 9);
    g.fill();
    const flash = Math.sin(time * 26) > -0.2;
    // The worst last, on top.
    for (const c of [...rwr.contacts.values()].sort((a, b) => a.threat - b.threat)) {
      const { round, up, far } = bearing(c.pos, f.pos, f.quat, this.v);
      const r = 32 + (R - 58) * Math.sqrt(clamp(far / HEARS, 0, 1));
      const [x, y] = [cx + Math.sin(round) * r, cy - Math.cos(round) * r];
      const on = c.threat === 3 ? (flash ? 1 : 0.35) : c.threat ? 1 : 0.3;
      if (c.threat > 1) {
        // On the rim it can be seen without looking.
        g.globalAlpha = on;
        g.strokeStyle = c.threat === 3 ? RED : AMBER;
        g.lineWidth = c.threat === 3 ? 15 : 9;
        g.beginPath();
        g.arc(cx, cy, R - 7, round - Math.PI / 2 - 0.24, round - Math.PI / 2 + 0.24);
        g.stroke();
        g.lineWidth = 4;
        g.beginPath();
        g.arc(x, y, 24, 0, Math.PI * 2);
        g.stroke();
      }
      g.globalAlpha = c.threat ? 1 : 0.35;
      g.fillStyle = c.kind === "missile" ? RED : FOE;
      g.beginPath();
      if (c.kind === "missile") {
        // It points at the middle: that is where it is going.
        const [ux, uy] = [(cx - x) / r, (cy - y) / r];
        g.moveTo(x + ux * 16, y + uy * 16);
        g.lineTo(x - ux * 16 - uy * 9, y - uy * 16 + ux * 9);
        g.lineTo(x - ux * 16 + uy * 9, y - uy * 16 - ux * 9);
        g.closePath();
      } else if (c.kind === "ship") {
        g.moveTo(x, y - 17);
        g.lineTo(x + 15, y + 13);
        g.lineTo(x, y + 5);
        g.lineTo(x - 15, y + 13);
        g.closePath();
      } else g.rect(x - 11, y - 11, 22, 22);
      // A dark edge keeps two of them apart.
      g.strokeStyle = "#04110f";
      g.lineWidth = 4;
      g.stroke();
      g.fill();
      // Well above the wings or below them.
      if (Math.abs(up) > 0.42) {
        g.fillStyle = "#ffffff";
        g.fillRect(x - 11, up > 0 ? y - 27 : y + 22, 22, 5);
      }
    }
    g.globalAlpha = 1;
  }

  /** In a fight: the canyon from above, nose up, and everybody in it. */
  private around({ time, f, fight }: Shown): void {
    if (!fight || !(f instanceof Flight)) return;
    const { g, ink } = this;
    const line = (color: string, width: number): void => {
      g.strokeStyle = color;
      g.lineWidth = width;
      g.stroke();
    };
    drawRadar({ g, ink, edge: DARK, line }, { x: 118, y: 122, r: 108 }, time, f, fight.hunt, fight.missiles, fight.battery);
    // The whole way as a bar: where the ship is, and what is left.
    const { course, core } = f.world;
    const d = clamp(-f.pos.z / course.length, 0, 1);
    const [low, long] = [212, 164];
    g.globalAlpha = 0.3;
    g.fillStyle = ink;
    g.fillRect(256, low - long, 6, long);
    g.globalAlpha = 1;
    g.fillRect(256, low - long * d, 6, long * d);
    g.beginPath();
    g.moveTo(268, low - long * d);
    g.lineTo(284, low - long * d - 9);
    g.lineTo(284, low - long * d + 9);
    g.fill();
    for (const { flight } of fight.hunt.foes) {
      if (!flight.alive || flight.safe) continue;
      g.fillStyle = FOE;
      g.fillRect(250, low - long * clamp(-flight.pos.z / course.length, 0, 1) - 4, 18, 7);
    }
    this.text("CORE", 259, 34, 20, "center", core.alive ? "#9cc8ff" : ink, core.alive ? 1 : 0.4);
    this.text(`${(Math.max(0, course.length + f.pos.z) / 1000).toFixed(1)} KM`, 266, 234, 20, "center");
  }

  /** An arrow that points to where something lies: 0 is straight ahead, right is positive. */
  private arrow(x: number, y: number, round: number, color: string, size = 1): void {
    const { g } = this;
    g.save();
    g.translate(x, y);
    g.rotate(round);
    g.scale(size, size);
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(0, -13);
    g.lineTo(9, 9);
    g.lineTo(0, 4);
    g.lineTo(-9, 9);
    g.fill();
    g.restore();
  }

  /** In a fight: who is about, the worst first: which way, what, how far, and what it is doing. */
  private threats({ time, f, rwr, fight }: Shown): void {
    const { g, ink } = this;
    const flash = Math.sin(time * 22) > -0.3;
    const { next } = fight?.missiles ?? {};
    const atCore = fight?.battery.atCore && f instanceof Flight && f.world.core.alive;
    const rows = [...rwr.contacts.entries()].map(([key, c]) => ({ key, c, ...bearing(c.pos, f.pos, f.quat, this.v) })).sort((a, b) => Number(b.c.kind === "missile") - Number(a.c.kind === "missile") || b.c.threat - a.c.threat || a.far - b.far);
    this.head(next ? "MISSILE" : "THREATS", next ? `${next.left.toFixed(1)} S` : rows.length ? String(rows.length) : "", next ? (flash ? RED : "#5a1c14") : ink);
    let y = 64;
    if (atCore) {
      const part = clamp((f as Flight).world.core.health / Core.HEALTH, 0, 1);
      this.text("CORE", 12, y, 22, "left", "#9cc8ff");
      for (let i = 0; i < 16; i++) {
        g.globalAlpha = i < part * 16 ? 0.95 : 0.16;
        g.fillStyle = part < 0.35 ? AMBER : "#9cc8ff";
        g.fillRect(78 + i * 14.4, y - 16, 11, 17);
      }
      g.globalAlpha = 1;
      y += 34;
    }
    for (const { key, c, round, far } of rows.slice(0, atCore ? 5 : 6)) {
      const color = c.kind === "missile" ? RED : FOE;
      const alpha = c.threat ? 1 : 0.4;
      g.globalAlpha = alpha;
      this.arrow(24, y - 7, round, color, 0.95);
      this.text(c.kind === "missile" ? "MISSILE" : c.kind === "ship" ? "FIGHTER" : "GUN", 44, y, 22, "left", color, alpha);
      this.text(`${Math.round(far / 10) * 10} M`, 204, y, 22, "right", color, alpha);
      const foe = c.kind === "ship" ? (key as Flight) : undefined;
      // What is left of a ship, instead of a word, while it only flies about.
      if (foe && c.threat < 2) {
        const left = clamp((Math.max(0, foe.shield) + foe.hull) / (foe.loadout.shield.capacity + foe.loadout.ship.hull), 0, 1);
        g.globalAlpha = 0.25;
        g.fillStyle = FOE;
        g.fillRect(222, y - 13, 86, 9);
        g.globalAlpha = 1;
        g.fillRect(222, y - 13, 86 * left, 9);
      } else {
        const word = c.kind === "missile" ? "HOMING" : ["LOST", "SEES", "AIMS", "FIRES"][c.threat]!;
        this.text(word, 308, y, 21, "right", c.threat === 3 ? (flash ? RED : "#7a2a20") : c.threat === 2 ? AMBER : ink, alpha);
      }
      y += 31;
    }
    if (!rows.length) this.text("NOBODY HEARD", W / 2, 140, 22, "center", ink, 0.5);
  }

  private bar(y: number, word: string, part: number, color: string, w = 280): void {
    const { g } = this;
    this.text(word, 12, y + 16, 20, "left", this.ink, 0.8);
    const step = (w - 110) / 13;
    for (let i = 0; i < 13; i++) {
      g.globalAlpha = i < part * 13 ? 0.95 : 0.15;
      g.fillStyle = color;
      g.fillRect(98 + i * step, y, step - 3, 18);
    }
    g.globalAlpha = 1;
  }

  /** In a fight: speed, boost, the heat of the laser, and the flares. */
  private power({ time, f, hunt }: Shown): void {
    const { ink } = this;
    const { heat, jammed } = f.guns;
    const locked = hunt.lock > 0.35;
    this.head(f.loadout.weapon.name.toUpperCase(), !(jammed || locked) || Math.sin(time * 14) > -0.4 ? (jammed ? "TOO HOT" : locked ? "LOCKED ON" : "READY") : "", jammed || locked ? RED : ink, 280);
    this.text(String(Math.round(f.speed * 3.6)), 142, 88, 52, "right", f.boosting ? AMBER : ink);
    this.text("KM/H", 150, 88, 20, "left", ink, 0.75);
    if (f.boosting) this.text("BOOST", 150, 64, 20, "left", AMBER);
    this.bar(104, "BOOST", f.boostFuel, f.boosting ? AMBER : ink);
    this.bar(134, "HEAT", heat, jammed ? RED : heat > 0.7 ? AMBER : ink);
    if (!(f instanceof Flight)) return;
    const { left } = f.flares;
    const { count, rate } = f.loadout.decoy;
    const color = !left ? RED : left < rate * 3 ? AMBER : ink;
    this.bar(164, "FLARES", left / count, color);
    this.text(String(left), 12, 226, 34, "left", color);
    this.text("LEFT", 62, 226, 20, "left", ink, 0.75);
    this.text(`${Math.round(f.altitude)} M`, 268, 226, 34, "right", f.altitude < 14 ? AMBER : ink);
  }

  private level({ f }: Shown): void {
    const { g, ink, scope } = this;
    const [cx, cy] = [W / 2, 128];
    const course = (((-f.yaw * 180) / Math.PI) % 360 + 360) % 360;
    scope.draw(f, ink);
    // The ship itself: two wings and a point.
    g.strokeStyle = AMBER;
    g.lineWidth = 3;
    g.beginPath();
    for (const s of [-1, 1]) {
      g.moveTo(cx + s * 76, cy);
      g.lineTo(cx + s * 34, cy);
      g.lineTo(cx + s * 34, cy + 8);
    }
    g.rect(cx - 3, cy - 3, 6, 6);
    g.stroke();
    g.fillStyle = "#04090b";
    g.fillRect(4, H - 27, 84, 23);
    this.text("TERRAIN", 9, H - 9, 17, "left", ink, 0.9);
    // The heading as a band above.
    g.fillStyle = "#04090b";
    g.fillRect(0, 0, W, 38);
    g.fillStyle = ink;
    for (let a = Math.ceil((course - 32) / 5) * 5; a < course + 32; a += 5) {
      const x = cx + (a - course) * 5;
      g.fillRect(x - 1, 30, 2, a % 15 ? 5 : 8);
      if (a % 15 === 0) this.text(String((a + 360) % 360).padStart(3, "0"), x, 24, 18, "center", ink, 0.8);
    }
    g.fillStyle = AMBER;
    g.beginPath();
    g.moveTo(cx, 32);
    g.lineTo(cx - 7, 42);
    g.lineTo(cx + 7, 42);
    g.fill();
  }
}

import type { Vector3 } from "three";
import type { Flight } from "../core/flight";
import type { Hunt } from "../core/hunt";
import type { Missiles } from "../core/missiles";
import type { Battery } from "../core/turrets";

/** How many metres it reaches. */
const REACH = 280;
const REACH_AT_CORE = 460;
const AMBER = "#ffc046";
const RED = "#ff5b45";
const FOE = "#ff6fe0";
const CORE = "#9cc8ff";

/** What it draws with: `line` strokes the path. */
export interface Pen {
  g: CanvasRenderingContext2D;
  line(color: string, width: number): void;
  edge: string;
  /** The colour of whatever is no danger. */
  ink: string;
}

/** Seen from above, nose up: the walls, the turrets, the missiles, and the enemy. */
export const drawRadar = (pen: Pen, { x: RX, y: RY, r: RR }: { x: number; y: number; r: number }, time: number, f: Flight, hunt: Hunt, missiles: Missiles, battery?: Battery): void => {
  const { g, ink } = pen;
  const { course, core } = f.world;
  const cos = Math.cos(f.yaw);
  const sin = Math.sin(f.yaw);
  const near = battery?.atCore;
  const reach = near ? REACH_AT_CORE : REACH;
  const k = RR / reach;
  /** From metres in the world to the dial. */
  const at = (x: number, z: number): [number, number] => {
    const dx = x - f.pos.x;
    const dz = z - f.pos.z;
    return [(dx * cos - dz * sin) * k, (dx * sin + dz * cos) * k];
  };
  const { lock } = hunt;
  const alarm = lock > 0.35;
  g.globalAlpha = 0.34;
  g.fillStyle = "#1b0b08";
  g.beginPath();
  g.arc(RX, RY, RR, 0, Math.PI * 2);
  g.fill();
  g.save();
  g.clip();
  g.globalAlpha = 0.65;
  for (const s of [-1, 1]) {
    g.beginPath();
    for (let i = -14; i <= 14; i++) {
      const d = -f.pos.z + (i / 14) * reach;
      const [x, y] = at(course.side(d, s), -d);
      if (i === -14) g.moveTo(RX + x, RY + y);
      else g.lineTo(RX + x, RY + y);
    }
    pen.line(ink, 3);
  }
  // Tunnels: both walls, thinner.
  g.globalAlpha = 0.6;
  for (const t of f.world.tunnels) {
    if (!t.near(-f.pos.z, reach)) continue;
    for (const s of [-1, 1]) {
      g.beginPath();
      t.points.forEach((p, i) => {
        // Square to the way it runs there.
        const a = t.points[Math.max(0, i - 1)]!;
        const b = t.points[Math.min(t.points.length - 1, i + 1)]!;
        const off = (s * t.radii[i]!) / Math.hypot(b.x - a.x, b.z - a.z);
        const [x, y] = at(p.x - (b.z - a.z) * off, p.z + (b.x - a.x) * off);
        if (i) g.lineTo(RX + x, RY + y);
        else g.moveTo(RX + x, RY + y);
      });
      pen.line(ink, 2);
    }
  }
  // A door: a bar across with the gap left in it.
  const door = f.world.doorAfter(-f.pos.z - REACH, REACH * 2);
  if (door) {
    const gap = door.kind === "slide" ? door.gap : 0;
    g.beginPath();
    for (const s of [-1, 1]) {
      const a = at(door.x + s * course.halfWidth(door.d), -door.d);
      const b = at(door.x + s * gap, -door.d);
      g.moveTo(RX + a[0], RY + a[1]);
      g.lineTo(RX + b[0], RY + b[1]);
    }
    pen.line(door.closing ? RED : AMBER, 6);
  }
  if (near) {
    // The ring around the core, with its openings, and the core.
    g.beginPath();
    for (const p of core.piers) {
      const ex = Math.cos(p.yaw) * p.hx;
      const ez = -Math.sin(p.yaw) * p.hx;
      const a = at(p.x - ex, p.z - ez);
      const b = at(p.x + ex, p.z + ez);
      g.moveTo(RX + a[0], RY + a[1]);
      g.lineTo(RX + b[0], RY + b[1]);
    }
    // And the wall that ends the way.
    const end = core.wall[0]!;
    const a = at(end.x - end.hx, end.z);
    const b = at(end.x + end.hx, end.z);
    g.moveTo(RX + a[0], RY + a[1]);
    g.lineTo(RX + b[0], RY + b[1]);
    pen.line(ink, 5);
    const [x, y] = at(core.pos.x, core.pos.z);
    g.globalAlpha = 1;
    g.beginPath();
    g.arc(RX + x, RY + y, 9, 0, Math.PI * 2);
    pen.line(CORE, 5);
  }
  for (const t of battery?.turrets ?? []) {
    if (!t.alive) continue;
    const [x, y] = at(t.pos.x, t.pos.z);
    g.globalAlpha = 0.95;
    g.fillStyle = t.charge > 0 || t.shots > 0 ? RED : FOE;
    g.beginPath();
    g.arc(RX + x, RY + y, 7, 0, Math.PI * 2);
    g.fill();
  }
  g.restore();
  g.globalAlpha = alarm ? 0.6 + 0.4 * Math.sin(time * 22) : 0.55;
  g.beginPath();
  g.arc(RX, RY, RR, 0, Math.PI * 2);
  pen.line(alarm ? RED : ink, alarm ? 7 : 3);
  // You.
  g.globalAlpha = 0.95;
  g.beginPath();
  g.moveTo(RX, RY - 11);
  g.lineTo(RX + 8, RY + 9);
  g.lineTo(RX - 8, RY + 9);
  g.closePath();
  g.fillStyle = ink;
  g.fill();
  for (const r of hunt.foes) if (r.flight.alive) arrow(pen, RX, RY, RR, f, r.flight.pos, r.flight.yaw, at, FOE);
  for (const m of missiles.list) if (m.homing) arrow(pen, RX, RY, RR, f, m.pos, Math.atan2(-m.vel.x, -m.vel.z), at, RED, 0.75);
};

/** An enemy or a missile on the radar: at its edge when it is farther away. */
const arrow = ({ g, edge }: Pen, RX: number, RY: number, RR: number, f: Flight, pos: Vector3, yaw: number, at: (x: number, z: number) => [number, number], color: string, size = 1): void => {
  let [x, y] = at(pos.x, pos.z);
  const out = Math.hypot(x, y) / (RR - 8);
  if (out > 1) {
    x /= out;
    y /= out;
  }
  g.save();
  g.translate(RX + x, RY + y);
  g.rotate(f.yaw - yaw);
  g.scale(size, size);
  g.beginPath();
  g.moveTo(0, -17);
  g.lineTo(12, 11);
  g.lineTo(0, 5);
  g.lineTo(-12, 11);
  g.closePath();
  g.strokeStyle = edge;
  g.lineWidth = 6;
  g.globalAlpha = out > 1 ? 0.55 : 1;
  g.stroke();
  g.fillStyle = color;
  g.fill();
  g.restore();
};

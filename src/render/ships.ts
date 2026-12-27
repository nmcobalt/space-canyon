import { Group, Mesh, MeshStandardMaterial, ShaderMaterial, type BufferGeometry } from "three";
import type { ShipId } from "../core/data";
import { BLACK, METAL, RUBBER, skin, type P, type Skin } from "./kit";
import { Labels } from "./labels";
import { lampGlow, meshOf, plating, Yard } from "./yard";

/** Lights that tell left from right, and one that flashes. */
const beacons = (y: Yard, tip: P, top: P): void => {
  for (const s of [-1, 1]) {
    y.at(tip[0] * s, tip[1], tip[2], 0, 180, 0, () => {
      y.box(0, 0, 0.1, 0.08, 0.16, BLACK, 0.015, 0, -0.08);
      y.lamp(0, 0, 0.075, 0.055, s < 0 ? "#ff3a2a" : "#3dff8a", 2.2, "on", 0.03, 0.08);
    });
  }
  y.at(...top, -90, 0, 0, () => {
    y.lathe(0, 0, [[0.07, -0.03], [0.07, 0.025], [0.05, 0.035]], BLACK, 8);
    y.lamp(0, 0, 0.06, 0.06, "#ffffff", 3, "blink", 0.05, 0.03);
  });
};

/** An opening for air on the front of something: `w` x `h`, looking ahead. */
const intake = (y: Yard, x: number, up: number, z: number, w: number, h: number, lip: Skin): void =>
  y.sides(() =>
    y.at(x, up, z, 0, 180, 0, () => {
      y.box(0, 0, w, h, 0.02, RUBBER, 0.004);
      for (const a of [-1, 1]) y.box(0, (a * h) / 2, w + 0.08, 0.05, 0.12, lip, 0.015);
      for (const a of [-1, 1]) y.box((a * w) / 2, 0, 0.05, h + 0.05, 0.12, lip, 0.015);
      const n = Math.max(2, Math.round(w / 0.12));
      for (let i = 1; i < n; i++) y.box((i / n - 0.5) * w, 0, 0.022, h, 0.07, METAL, 0.005);
    }),
  );

const OUT: P = [0, 1, 0];
const AHEAD: P = [0, 0, -1];

/** A dart with a high back and wings that hang down at the tips. */
const kestrel = (y: Yard): void => {
  const hull = skin("#d9d2c4", 0.52, 0.12, 0.5);
  const dark = skin("#4a4e57", 0.5, 0.35, 0.45);
  const paint = skin("#d9642c", 0.48, 0.08, 0.6);
  const glow = "#ffa860";
  y.block([[0, -0.15, -5.2], [-0.62, -0.1, -2.4], [0.62, -0.1, -2.4], [0, 0.45, -2.6], [0, -0.55, -2.2], [-1, 0.1, 0.4], [1, 0.1, 0.4], [-0.6, 0.75, 0.6], [0.6, 0.75, 0.6], [0, -0.65, 0.8]], hull, { size: 0.85, tone: (p) => (p.z < -3.6 && p.y < -0.2 ? dark : undefined) });
  y.block([[-1, 0.1, 0.4], [1, 0.1, 0.4], [-0.6, 0.75, 0.6], [0.6, 0.75, 0.6], [0, -0.65, 0.8], [-0.7, 0.5, 3.2], [0.7, 0.5, 3.2], [-0.7, -0.3, 3], [0.7, -0.3, 3]], dark, { size: 0.6, busy: 0.5 });
  y.glass([[0, 0.42, -2.9], [-0.42, 0.45, -1.4], [0.42, 0.45, -1.4], [0, 1.02, -1], [-0.36, 0.8, 0.1], [0.36, 0.8, 0.1], [0, 1.05, 0]], dark);
  y.plate([[0.8, 0.1, -0.9], [0.8, 0.1, 2.4], [3, 0.35, 0.7], [3, 0.35, 2.3]], 0.1, hull, { size: 0.8, tone: (p) => (p.z > 2.0 ? dark : undefined) });
  y.plate([[3, 0.35, 0.7], [3, 0.35, 2.3], [4.2, -0.85, 1.7], [4.2, -0.85, 2.7]], 0.08, paint, { size: 0.7, tone: (p) => (p.x > 3.9 ? dark : p.x > 3.75 ? hull : undefined) });
  y.plate([[1.1, 0.23, -0.55], [1.7, 0.3, -0.1], [1.1, 0.23, 2.42], [1.7, 0.3, 2.38]], 0.1, paint, { size: 0.9 });
  y.pair([[0.55, 0.5, 1.4], [0.7, 0.5, 3], [0.5, 0.5, 3], [1.15, 1.75, 2.8], [1.2, 1.75, 3.5], [1.1, 1.75, 3.5]], paint, { size: 0.6, tone: (p) => (p.y > 1.45 ? dark : undefined) });
  // Scoops under the wings, back to the engines.
  y.pair([[0.7, -0.5, -0.5], [1.32, -0.34, -0.3], [0.8, 0.04, -0.7], [1.36, 0.08, -0.5], [0.6, -0.42, 2.5], [1.12, -0.3, 2.5], [0.6, 0.1, 2.5], [1.12, 0.1, 2.5]], hull, { size: 0.7, busy: 0.3 });
  y.engine(0.62, 0.12, 3.9, 0.52, 1.6, dark, paint, glow);
  y.block([[0, -0.15, -5.26], [-0.26, -0.13, -4.15], [0.26, -0.13, -4.15], [0, 0.13, -4.2], [0, -0.35, -4.1]], paint, { size: 2 });
  y.gun(2.9, -0.1, 0.8, 3, 0.09, 0.42);
  y.finish();
  if (y.bare) return;

  intake(y, 1.05, -0.17, -0.55, 0.5, 0.36, paint);
  y.sides(() => {
    // The joint where the wing bends, and what moves its flap.
    y.bar([[3, 0.37, 0.72], [3, 0.37, 2.28]], 0.17, 0.17, METAL, 0.05, [0.4, 1, 0]);
    for (const z of [0.95, 1.5, 2.05]) y.bar([[3, 0.37, z - 0.12], [3, 0.37, z + 0.12]], 0.24, 0.24, dark, 0.06, [0.4, 1, 0]);
    for (const x of [1.95, 2.55]) {
      y.bar([[x, 0.06 + x * 0.05, 1.5], [x, 0.04 + x * 0.05, 2.5]], 0.09, 0.12, dark, 0.03, OUT);
      y.pipe([[x, 0.05 + x * 0.05, 2.35], [x, 0.17 + x * 0.05, 2.62]], 0.025, METAL);
    }
    // From the back of the cabin over the spine to the engine.
    y.pipe([[0.3, 0.8, 0.45], [0.36, 0.84, 1.1], [0.4, 0.72, 2.1], [0.52, 0.62, 2.7]], 0.05, METAL);
    y.pipe([[0.18, 0.82, 0.5], [0.2, 0.86, 1.2], [0.24, 0.74, 2.3], [0.42, 0.6, 2.8]], 0.035, RUBBER);
    y.on([2.35, 3, 1.35], [0, -1, 0], AHEAD, () => y.box(0, 0, 0.5, 0.05, 0.012, skin("#d9b13a", 0.6, 0, 0.3, 3), 0.004));
  });
  y.words("NO STEP", [2.35, 3, 1.65], [0, -1, 0], AHEAD, 0.13, "#8a2f18");
  y.words("KS-4", [5, 0.02, -1.6], [-1, 0, 0], OUT, 0.24, "#3a3c42");
  y.words("07", [5, 1.12, 2.75], [-1, 0, 0], OUT, 0.42, "#f4ecdc");
  // Its spine, a mast, and the needle that feels the wind.
  y.bar([[0, 0.8, 0.5], [0, 0.82, 1.4], [0, 0.6, 3.1]], 0.2, 0.16, paint, 0.05, OUT);
  y.pipe([[0, 0.86, 1.6], [0, 1.5, 2.0]], 0.018, METAL, 5);
  y.pipe([[0, -0.15, -4.8], [0, -0.17, -6]], 0.022, METAL, 6);
  y.pipe([[0, -0.16, -5.05], [0, -0.165, -5.45]], 0.045, dark, 8);
  beacons(y, [4.22, -0.84, 1.8], [0, 0.93, 1.0]);
  y.seat(0.62, -0.55, 0.75);
  y.gear(0, -0.45, -2.6, hull);
  y.gear(1.0, -0.35, 1.5, hull, 0.5);
};

/** A round little bird: all cockpit and one big engine, with wings that reach forward. */
const wren = (y: Yard): void => {
  const hull = skin("#4fa39a", 0.45, 0.1, 0.65);
  const dark = skin("#3a4852", 0.55, 0.35, 0.4);
  const cream = skin("#f2e6c8", 0.5, 0.05, 0.6);
  const brass = skin("#b98a42", 0.34, 0.85, 0.2);
  y.block([[0, -0.1, -3], [-0.8, -0.35, -2], [0.8, -0.35, -2], [0, -0.75, -1.4], [-1.15, 0, 0], [1.15, 0, 0], [-0.7, 0.55, -0.6], [0.7, 0.55, -0.6], [0, -0.9, 0.4], [-0.8, 0.7, 1.4], [0.8, 0.7, 1.4], [-0.9, -0.5, 1.6], [0.9, -0.5, 1.6]], hull, { size: 0.6, busy: 0.3, tone: (p) => (p.y < -0.45 ? cream : p.z > 1.15 ? dark : undefined) });
  y.glass([[0, 0.05, -2.75], [-0.68, 0.1, -1.8], [0.68, 0.1, -1.8], [-0.62, 0.6, -0.3], [0.62, 0.6, -0.3], [0, 0.98, -0.9], [0, 1, -0.2]], brass);
  y.plate([[0.9, 0.35, 0.1], [0.9, 0.35, 1.5], [2.5, 0.75, -0.9], [2.5, 0.75, 0.1]], 0.09, cream, { size: 0.6, tone: (p) => (p.x > 1.55 && p.x < 1.85 ? hull : undefined) });
  y.plate([[2.5, 0.75, -0.9], [2.5, 0.75, 0.1], [3.1, -0.3, -2.1], [3.1, -0.3, -1.3]], 0.07, hull, { size: 0.55, tone: (p) => (p.y < -0.05 ? cream : undefined) });
  y.block([[0, 0.6, 0.5], [-0.09, 0.6, 1.6], [0.09, 0.6, 1.6], [0, 1.7, 1.9], [0, 1.65, 2.5]], cream, { size: 0.6, bevel: 0.02 });
  y.engine(0, 0.05, 2.9, 0.92, 1.9, dark, cream, "#6df5d8", 20);
  y.engine(1.05, -0.3, 1.9, 0.26, 1.1, dark, brass, "#6df5d8", 10);
  y.gun(1.2, -0.35, -0.6, 1.9, 0.07, 0.25);
  y.finish();
  if (y.bare) return;

  y.sides(() => {
    // Old wings, held by struts and wire.
    y.bar([[0.95, -0.35, 0.5], [2.1, 0.55, -0.1]], 0.06, 0.13, brass, 0.025, OUT);
    y.bar([[0.95, -0.35, 0.9], [2.1, 0.55, 0.25]], 0.06, 0.13, brass, 0.025, OUT);
    y.pipe([[0.12, 1.45, 1.75], [2.35, 0.82, -0.1]], 0.01, METAL, 4);
    y.bar([[2.5, 0.78, -0.88], [2.5, 0.78, 0.08]], 0.16, 0.16, brass, 0.05, [0.4, 1, 0]);
    // A tank with straps behind the cabin.
    y.at(0.62, 0.72, 0.35, 0, 0, 0, () => {
      y.lathe(0, 0, [[0.06, -0.45], [0.15, -0.38], [0.17, -0.25], [0.17, 0.35], [0.15, 0.48], [0.06, 0.55]], cream, 12);
      for (const z of [-0.18, 0.28]) y.lathe(0, 0, [[0.185, z], [0.185, z + 0.06]], brass, 12);
    });
    y.pipe([[0.62, 0.72, 0.85], [0.66, 0.78, 1.15], [0.6, 0.74, 1.5]], 0.035, brass);
    y.pipe([[1.0, 0.1, 0.4], [1.12, -0.02, 0.9], [1.08, -0.18, 1.2]], 0.045, METAL);
    y.on([2.1, 3, -0.1], [0, -1, 0], AHEAD, () => {
      y.lathe(0, 0, [[0.24, 0], [0.24, 0.012]], brass, 18);
      y.lathe(0, 0, [[0.17, 0.012], [0.17, 0.018]], cream, 18);
    });
  });
  y.words("3", [4, 1.32, 1.95], [-1, 0, 0], OUT, 0.32, "#2f6d66");
  y.words("LITTLE WREN", [1.5, -0.08, -0.75], [-1, 0, 0], OUT, 0.13, "#f6ecd2");
  // One round eye in front, and a hoop to pull it by.
  y.at(0, -0.3, -2.62, 20, 180, 0, () => {
    y.lathe(0, 0, [[0.2, -0.1], [0.2, 0.07], [0.17, 0.09], [0.15, 0.06], [0.05, 0.03]], brass, 16);
    y.lamp(0, 0, 0.18, 0.18, "#fff0c8", 1.7, "on", 0.02, 0.045);
  });
  y.pipe([[-0.2, -0.66, -1.75], [-0.16, -0.8, -1.95], [0.16, -0.8, -1.95], [0.2, -0.66, -1.75]], 0.03, METAL);
  y.pipe([[0.35, 0.68, 0.9], [0.4, 1.7, 1.2]], 0.014, METAL, 5);
  beacons(y, [3.12, -0.28, -2.05], [0, 1.72, 2.2]);
  y.seat(0.5, -0.65, 0.9);
  y.gear(0, -0.65, -1.3, cream);
  y.gear(0.75, -0.55, 1.1, cream, 0.45);
};

/** A needle with small wings in front and a delta far behind. */
const heron = (y: Yard): void => {
  const hull = skin("#e9edf2", 0.3, 0.12, 0.22);
  const dark = skin("#363c50", 0.4, 0.4, 0.25);
  const blue = skin("#2f5fd0", 0.28, 0.2, 0.25);
  const glow = "#7db8ff";
  y.block([[0, -0.1, -7.4], [-0.42, 0, -3.6], [0.42, 0, -3.6], [0, 0.36, -3.8], [0, -0.42, -3.4], [-0.72, 0.1, 0.6], [0.72, 0.1, 0.6], [0, 0.72, 0.4], [0, -0.55, 0.8]], hull, { size: 1.15, busy: 0.12, tone: (p) => (p.z < -6.3 ? dark : p.z < -5.9 ? blue : p.y < -0.2 ? dark : undefined) });
  y.block([[-0.72, 0.1, 0.6], [0.72, 0.1, 0.6], [0, 0.72, 0.4], [0, -0.55, 0.8], [-1.1, 0.3, 3.4], [1.1, 0.3, 3.4], [-0.9, -0.45, 3.2], [0.9, -0.45, 3.2]], blue, { size: 0.8, busy: 0.35, tone: (p) => (p.z > 2.6 ? dark : undefined) });
  y.glass([[0, 0.3, -4.1], [-0.3, 0.34, -2.8], [0.3, 0.34, -2.8], [0, 0.8, -2.2], [-0.28, 0.62, -0.8], [0.28, 0.62, -0.8], [0, 0.85, -1]], hull);
  y.plate([[0.36, 0.05, -4.2], [0.4, 0.05, -3.4], [1.5, 0.2, -3.2], [1.5, 0.2, -2.9]], 0.05, blue, { size: 0.8 });
  y.plate([[0.7, 0, -0.4], [0.9, 0, 3.4], [3.9, -0.2, 3.1], [3.9, -0.2, 3.9]], 0.08, hull, { size: 1, tone: (p) => (p.z > 3.05 && p.x > 1.4 ? dark : p.x > 3.2 ? blue : undefined) });
  y.plate([[1.5, -0.03, 1.0], [1.8, -0.05, 1.25], [1.5, -0.03, 3.5], [1.8, -0.05, 3.52]], 0.1, blue, { size: 1.2 });
  y.pair([[3.8, -0.9, 3.2], [3.95, -0.9, 3.9], [3.75, 1.1, 3.7], [3.9, 1.1, 4.3], [3.7, -0.9, 3.9]], blue, { size: 0.7, tone: (p) => (p.y > 0.75 || p.y < -0.65 ? hull : undefined) });
  // The long cheeks that lead the air to the engines.
  y.pair([[0.5, -0.38, -0.9], [0.98, -0.3, -0.5], [0.55, 0.06, -1.1], [1.02, 0.12, -0.7], [0.5, -0.5, 2.6], [1.3, -0.42, 2.6], [0.5, 0.1, 2.6], [1.3, 0.16, 2.6]], hull, { size: 1, tone: (p) => (p.y < -0.32 ? dark : undefined) });
  y.engine(0.78, 0, 4.3, 0.62, 2.6, dark, hull, glow, 20);
  y.gun(2.2, -0.25, 1.4, 2.8, 0.08, 0.2);
  y.finish();
  if (y.bare) return;

  intake(y, 0.77, -0.13, -0.85, 0.4, 0.34, blue);
  y.sides(() => {
    // Thin lights along the body, and fences on the wing that keep the air straight.
    y.on([4, -0.02, -2.0], [-1, 0, 0], OUT, () => y.lamp(0, 0, 1.5, 0.022, glow, 1.5, "on", 0.012, -0.012));
    y.at(3.86, 0.1, 4.02, 14, 0, 0, () => y.lamp(0, 0, 0.03, 1.5, glow, 1.4, "on", 0.01));
    for (const x of [3.05]) y.bar([[x, 0.0 - (x - 0.9) * 0.06, 2.1 + (x - 2.5) * 0.5], [x, 0.03 - (x - 0.9) * 0.06, 3.5]], 0.025, 0.2, dark, 0.008, OUT);
    // Vanes and pipes over the engines.
    for (let i = 0; i < 5; i++) y.at(0.78, 0.53, 2.3 + i * 0.2, -25, 0, 0, () => y.box(0, 0, 0.42, 0.13, 0.03, dark, 0.006));
    y.pipe([[0.3, 0.62, 0.9], [0.36, 0.6, 1.7], [0.45, 0.5, 2.6], [0.55, 0.42, 3.1]], 0.035, METAL);
  });
  y.words("11", [2.35, 3, 2.45], [0, -1, 0], AHEAD, 0.6, "#2f5fd0");
  y.words("HERON", [5, 0.12, -1.9], [-1, 0, 0], OUT, 0.17, "#2f5fd0");
  y.words("HRN 11", [5, 0.35, 3.75], [-1, 0, 0], OUT, 0.17, "#ffffff");
  y.bar([[0, 0.76, -0.6], [0, 0.8, 0.5], [0, 0.55, 3.2]], 0.09, 0.2, dark, 0.03, OUT);
  y.pipe([[0, -0.09, -6.7], [0, -0.11, -8.1]], 0.02, METAL, 6);
  beacons(y, [3.86, -0.76, 3.32], [0, 0.88, 0.6]);
  y.seat(0.42, -1.4, 0.7);
  y.gear(0, -0.3, -3.3, hull);
  y.gear(1.05, -0.4, 1.9, hull, 0.35);
};

/** A slab with shoulders: four engines, plates over plates. */
const condor = (y: Yard): void => {
  const hull = skin("#7d8471", 0.62, 0.2, 0.7);
  const dark = skin("#41443b", 0.6, 0.35, 0.6);
  const paint = skin("#d8a53a", 0.55, 0.1, 0.75);
  const glow = "#ffbe58";
  y.block([[-0.8, -0.3, -4.4], [0.8, -0.3, -4.4], [-0.5, 0.25, -4], [0.5, 0.25, -4], [-1.5, -0.7, -2], [1.5, -0.7, -2], [-1.4, 0.7, -1.4], [1.4, 0.7, -1.4], [-1.8, -0.8, 2.6], [1.8, -0.8, 2.6], [-1.5, 1, 2.4], [1.5, 1, 2.4]], hull, { size: 0.95, busy: 0.4, bevel: 0.06, tone: (p) => (p.y < -0.5 ? dark : undefined) });
  y.glass([[-0.5, 0.3, -3.9], [0.5, 0.3, -3.9], [-0.7, 0.62, -2.2], [0.7, 0.62, -2.2], [-0.45, 1.15, -1.9], [0.45, 1.15, -1.9], [-0.5, 1.2, -0.6], [0.5, 1.2, -0.6]], paint);
  y.block([[-0.7, 1, -0.6], [0.7, 1, -0.6], [-0.5, 1.5, 0.2], [0.5, 1.5, 0.2], [-0.7, 1.4, 2.8], [0.7, 1.4, 2.8], [-0.9, 0.9, 3], [0.9, 0.9, 3]], dark, { size: 0.6, busy: 0.6 });
  y.plate([[1.4, 0.3, -2.2], [1.6, 0.3, 2.6], [3.6, 0.5, -1.2], [3.6, 0.5, 2.4]], 0.32, hull, { size: 0.9, busy: 0.35, bevel: 0.06 });
  y.plate([[3.5, 0.5, -1.7], [3.5, 0.5, 2.7], [5, -0.7, -0.9], [5, -0.7, 2.3]], 0.22, dark, { size: 0.9, bevel: 0.06 });
  y.plate([[3.7, 0.72, -1.2], [3.7, 0.72, 2.2], [4.6, 0, -0.7], [4.6, 0, 1.9]], 0.18, paint, { size: 1, bevel: 0.05 });
  y.plate([[1.7, 0.66, -1.4], [1.7, 0.66, 0.2], [3.2, 0.8, -0.8], [3.2, 0.8, 0.2]], 0.1, paint, { size: 0.9 });
  y.pair([[1.4, 0.9, 1.6], [1.6, 0.9, 3], [1.3, 0.9, 3], [1.9, 2, 2.9], [2, 2, 3.6], [1.8, 2, 3.6]], paint, { size: 0.6, tone: (p) => (p.y > 1.7 ? dark : undefined) });
  y.engine(0.85, 0.1, 3.7, 0.66, 1.6, dark, hull, glow);
  y.engine(2.5, 0.35, 3.5, 0.6, 2.2, dark, paint, glow);
  y.gun(2.9, -0.25, -1, 3.2, 0.16, 0.5);
  y.finish();
  if (y.bare) return;

  const stripes = skin("#d8a53a", 0.6, 0.1, 0.5, 3);
  intake(y, 2.45, 0.36, -1.75, 0.95, 0.36, stripes);
  y.sides(() => {
    // Armour bolted on the shoulder, clamps that hold it, and stripes where it hurts to stand.
    y.bar([[3.55, 0.76, -1.6], [3.55, 0.76, 2.6]], 0.22, 0.16, hull, 0.05, OUT);
    for (const z of [-1.2, -0.2, 0.8, 1.8]) y.bar([[3.35, 0.86, z], [3.62, 0.9, z], [3.9, 0.68, z]], 0.2, 0.09, dark, 0.03, OUT);
    y.on([2.5, 3, 1.7], [0, -1, 0], AHEAD, () => y.box(0, 0, 1.5, 0.16, 0.014, stripes, 0.004));
    y.on([2.5, 3, 0.95], [0, -1, 0], AHEAD, () => {
      y.scaled(6, () => y.grille(0, 0, 0.2, 0.1, 5, dark));
    });
    for (const [a, r, s] of [[0.0, 0.06, METAL], [0.14, 0.045, RUBBER], [0.26, 0.05, paint]] as const) y.pipe([[1.0 + a, 0.98, 0.1], [1.05 + a, 1.08, 0.9], [1.0 + a, 1.1, 2.0], [0.9 + a, 0.9, 2.9]], r, s);
    y.on([1.05, 0.0, -9], [0, 0, 1], OUT, () => {
      y.lathe(0, 0, [[0.15, -0.05], [0.15, 0.1], [0.12, 0.12], [0.1, 0.08]], dark, 12);
      y.lamp(0, 0, 0.15, 0.15, "#fff0c8", 1.6, "on", 0.02, 0.07);
    });
  });
  y.words("C-16", [4.2, 3, 0.5], [0, -1, 0], AHEAD, 0.4, "#33352d");
  // A small dome that looks around, and masts.
  y.at(0, 1.47, 1.3, -90, 0, 0, () => y.lathe(0, 0, [[0.32, -0.05], [0.32, 0.06], [0.26, 0.09], [0.24, 0.2], [0.15, 0.3], [0.05, 0.33]], hull, 14));
  y.pipe([[0.4, 1.42, 2.3], [0.42, 2.3, 2.6]], 0.02, METAL, 5);
  y.pipe([[-0.35, 1.42, 2.4], [-0.35, 1.95, 2.55]], 0.03, METAL, 5);
  // A bumper: it has met walls before.
  y.bar([[-0.85, -0.34, -4.3], [-0.8, -0.34, -4.52], [0.8, -0.34, -4.52], [0.85, -0.34, -4.3]], 0.14, 0.16, stripes, 0.03, OUT);
  beacons(y, [5.02, -0.7, -0.75], [0, 1.52, 0.4]);
  y.seat(0.78, -1.3, 1);
  y.gear(0, -0.55, -2.7, hull);
  y.gear(1.35, -0.7, 1.4, hull, 0.4);
};

const YARD: Record<ShipId, (y: Yard) => void> = { kestrel, wren, heron, condor };
const SEED: Record<ShipId, number> = { kestrel: 11, wren: 23, heron: 5, condor: 42 };

/** Only the outer shape, for a drawing of it. */
export const shipShape = (id: ShipId): BufferGeometry => {
  const y = new Yard(SEED[id], undefined, true);
  YARD[id](y);
  return y.body.geometry();
};

/** The ship on its wheels, with all there is to see from outside. */
export const buildShip = (id: ShipId, lamps: ShaderMaterial = lampGlow()): Group => {
  const labels = new Labels();
  const y = new Yard(SEED[id], labels);
  YARD[id](y);
  const ship = new Group();
  ship.add(meshOf(y, plating(0.03), lamps));
  const panes = new Mesh(y.panes.geometry(), new MeshStandardMaterial({ color: "#3d6470", roughness: 0.07, metalness: 0.85, transparent: true, opacity: 0.86 }));
  panes.castShadow = true;
  const print = new Mesh(y.labels.geometry(), new MeshStandardMaterial({ map: labels.texture, transparent: true, depthWrite: false, roughness: 0.6 }));
  print.receiveShadow = true;
  ship.add(panes, print);
  return ship;
};

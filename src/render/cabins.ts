import type { ShipId } from "../core/data";
import { Kit, skin, type P, type Skin } from "./kit";
import type { Labels } from "./labels";
import { PAGES } from "./screens";

/**
 * The four cockpits. Metres, the pilot's eye at 0, nose along -z. What matters for the view: the upper edge of the
 * dash stays below the hologram, and nothing but thin frames stands above it.
 */
export interface Cabin {
  /** The colour its screens write in, and the light under the edge of the dash. */
  ink: string;
  glow: string;
  /** The big screen has round ends, so nothing may be written in the corners. */
  round?: boolean;
  /** How bright the sun may shine back from its metal. Without it there is no limit. */
  glint?: number;
  build(kit: Kit): void;
}

const RUBBER = skin("#25272b", 0.8, 0, 0.1);
const STEEL = skin("#8b8d92", 0.36, 0.75, 0.2, 4);

/** The big screen: how far down the dash its middle is, how wide and how high. It ends where the view does. */
const WIDE = [-0.124, 1.24, 0.196] as const;

/** What the four have in common, in the materials of each. */
interface Trim {
  /** The big pieces, the panels the instruments sit in, what is padded, and the colour of the ship. */
  shell: Skin;
  panel: Skin;
  pad: Skin;
  paint: Skin;
  frame: Skin;
  /** Printed words. */
  ink: string;
}

/** Everything below the edge of the windows: floor, walls, side consoles, seat, pedals and the wall behind. */
const tub = (k: Kit, t: Trim, sill: number, wide: number, lamp: string): void => {
  const floor = -1.36;
  // Floor with a grating, and the well for the feet.
  k.sheet([[[-1, floor, 1], [1, floor, 1]], [[-1, floor, -1.2], [1, floor, -1.2]], [[-1, -1, -1.5], [1, -1, -1.5]]], RUBBER);
  k.at(0, floor, -0.35, -90, 0, 0, () => {
    for (let i = 0; i < 11; i++) k.box(0, -0.75 + i * 0.13, 1.04, 0.06, 0.018, t.panel, 0.004);
    k.both((s) => k.box(s * 0.53, -0.1, 0.05, 1.5, 0.03, STEEL, 0.004));
  });
  k.both((s) => {
    // Pedals.
    k.at(s * 0.17, floor + 0.13, -1.05, -38, 0, 0, () => {
      k.box(0, 0, 0.12, 0.2, 0.02, STEEL, 0.004, 0.02);
      for (let i = 0; i < 4; i++) k.box(0, -0.066 + i * 0.044, 0.1, 0.016, 0.006, RUBBER, 0.002, 0, 0.02);
    });
    k.bar([[s * 0.17, floor, -1.2], [s * 0.17, floor + 0.12, -1.08]], 0.03, 0.03, STEEL);
    // The wall from the sill down, with ribs on it.
    const w = wide - 0.02;
    k.sheet([[[s * w, sill, -1], [s * w, sill, 0.95]], [[s * w, sill - 0.28, -1], [s * w, sill - 0.28, 0.95]], [[s * (w - 0.2), floor, -1.2], [s * (w - 0.2), floor, 0.95]]], t.panel);
    for (let i = 0; i < 6; i++) k.bar([[s * (w - 0.012), sill - 0.02, -0.72 + i * 0.32], [s * (w - 0.012), sill - 0.27, -0.72 + i * 0.32], [s * (w - 0.2), floor, -0.72 + i * 0.32]], 0.045, 0.03, t.shell, 0.008, [-s, 0.2, 0]);
    // The sill: a padded rail, a line of paint under it, and a light strip.
    k.bar([[s * wide, sill, -0.8], [s * (wide + 0.01), sill, 0.1], [s * (wide - 0.03), sill + 0.01, 0.95]], 0.12, 0.06, t.pad, 0.018, [0, 1, 0]);
    k.bar([[s * (wide - 0.055), sill - 0.045, -0.75], [s * (wide - 0.055), sill - 0.045, 0.9]], 0.022, 0.012, t.paint, 0.003, [-s, 0, 0]);
    // Side console: a long box beside the seat, full of boards.
    const x = s * 0.72;
    const top = -0.7;
    k.at(x, floor, 0.02, -90, 0, 0, () => k.box(0, 0, 0.36, 1.36, top - floor, t.shell, 0.012, 0.03));
    k.at(x, top, 0.02, -90, 0, 0, () => {
      const names = s < 0 ? ["POWER", "FUEL", "SHIELD", "AIR"] : ["RADIO", "LIGHTS", "GUNS", "HULL"];
      names.forEach((name, i) => k.board(0, 0.42 - i * 0.29, 0.31, 0.26, t.panel, name, t.ink));
    });
    k.at(s * 0.535, top - 0.12, 0.02, 0, s * -90, 0, () => {
      k.grille(-0.3, -0.06, 0.4, 0.2, 7, t.panel);
      k.lamp(0.28, 0.04, 0.5, 0.008, lamp, 0.9);
      k.text(s < 0 ? "KEEP CLEAR OF SEAT RAIL" : "NO STEP", 0.28, -0.04, 0.02, t.ink);
    });
    // Cables along the wall.
    k.pipe([[s * (w - 0.04), sill - 0.16, -0.9], [s * (w - 0.05), sill - 0.18, -0.3], [s * (w - 0.04), sill - 0.14, 0.2], [s * (w - 0.06), sill - 0.2, 0.9]], 0.013, RUBBER);
    k.pipe([[s * (w - 0.04), sill - 0.2, -0.9], [s * (w - 0.055), sill - 0.215, -0.2], [s * (w - 0.04), sill - 0.18, 0.4], [s * (w - 0.06), sill - 0.24, 0.9]], 0.009, t.paint);
    k.pipe([[s * (w - 0.05), sill - 0.24, -0.9], [s * (w - 0.055), sill - 0.24, 0.9]], 0.016, STEEL, 8);
    for (let i = 0; i < 5; i++) k.at(s * (w - 0.02), sill - 0.2, -0.56 + i * 0.32, 0, s * -90, 0, () => k.whole(() => k.box(0, 0, 0.03, 0.13, 0.05, STEEL, 0.004, 0.006)));
    k.at(s * (w - 0.03), sill - 0.2, -0.4, 0, s * -90, 0, () => k.whole(() => {
      k.box(0, 0, 0.17, 0.13, 0.07, t.shell, 0.006, 0.012);
      k.screws(0, 0, 0.14, 0.1, 0.07);
      k.text(s < 0 ? "SCRUBBER" : "FUSES 1-12", 0, 0.02, 0.018, t.ink, 0.071);
      k.lamp(0, -0.025, 0.03, 0.008, "#5dffb0", 1.3, "blink", 0.003, 0.07);
    }));
  });
  // Seat: cushion, back and the straps over it. The pilot sits where the camera is.
  k.at(0, -0.92, 0.12, -84, 0, 0, () => {
    k.box(0, 0, 0.46, 0.5, 0.07, t.pad, 0.02, 0.05);
    k.both((s) => k.box(s * 0.235, 0, 0.07, 0.5, 0.11, t.pad, 0.02, 0.02));
    k.box(0, 0.1, 0.05, 0.06, 0.012, STEEL, 0.003, 0.012, 0.07);
    k.both((s) => k.bar([[0, 0.1, 0.075], [s * 0.2, 0, 0.09]], 0.035, 0.006, RUBBER, 0.001, [0, 0, 1]));
  });
  k.at(0, floor, 0.12, -90, 0, 0, () => k.box(0, 0, 0.34, 0.42, 0.42, t.shell, 0.02, 0.04));
  k.at(0, -0.4, 0.44, -8, 0, 0, () => {
    k.box(0, 0, 0.5, 0.95, 0.08, t.pad, 0.03, 0.08);
    k.box(0, 0.42, 0.28, 0.18, 0.12, t.pad, 0.03, 0.04);
  });
  // The wall behind.
  k.sheet([[[-wide, 0.35, 0.98], [wide, 0.35, 0.98]], [[-wide, floor, 0.98], [wide, floor, 0.98]]], t.panel);
  k.at(0, 0, 0.97, 0, 180, 0, () => {
    k.both((s) => {
      k.board(s * 0.62, -0.1, 0.5, 0.34, t.shell, s > 0 ? "BREAKERS A" : "BREAKERS B", t.ink);
      k.grille(s * 0.62, -0.55, 0.5, 0.36, 9, t.shell);
      k.pipe([[s * 0.95, 0.3, 0.03], [s * 0.93, -0.3, 0.05], [s * 0.95, -1.2, 0.03]], 0.025, STEEL, 8);
    });
  });
};

/** A lever on a slotted quadrant, at the pilot's left hand. */
const throttle = (k: Kit, t: Trim, x: number, y: number, z: number): void =>
  k.whole(() => {
    k.at(x, y - 0.17, z, -62, 0, 0, () => {
      k.box(0, 0, 0.15, 0.2, 0.05, t.shell, 0.008, 0.02);
      k.box(0, 0, 0.05, 0.17, 0.002, RUBBER, 0.0005, 0, 0.05);
      k.screws(0, 0, 0.12, 0.16, 0.05);
      ["MAX", "CRZ", "MIN"].forEach((w, i) => k.text(w, -0.05, 0.062 - i * 0.062, 0.011, t.ink, 0.051));
      for (let i = 0; i < 9; i++) k.box(0.036, 0.066 - i * 0.0165, i % 4 ? 0.01 : 0.018, 0.0022, 0.0006, skin(t.ink, 0.7, 0, 0), 0.0001, 0, 0.05);
    });
    k.at(x, y - 0.17, z, 0, 0, 0, () =>
      k.limb("throttle", () => {
        k.bar([[0, 0, 0], [0, 0.13, 0.02]], 0.018, 0.026, STEEL, 0.004, [0, 0, 1]);
        k.at(0, 0.15, 0.024, 0, 90, 0, () => {
          k.prism([[-0.05, -0.03], [0.045, -0.034], [0.058, -0.008], [0.04, 0.026], [-0.03, 0.03], [-0.056, 0.008]], -0.03, 0.03, RUBBER, 0.01);
          k.prism([[-0.02, 0.026], [0.03, 0.023], [0.026, 0.034], [-0.016, 0.037]], -0.02, 0.02, t.paint, 0.004);
        });
        k.at(-0.031, 0.155, 0.02, 0, -90, 0, () => {
          k.lathe(0.012, 0, [[0.009, 0], [0.009, 0.004], [0.006, 0.007]], STEEL, 8);
          k.lamp(-0.018, 0, 0.012, 0.006, "#ffb340", 1.6, "boost");
        });
      }),
    );
  });

/** The stick, with its trigger and hat. `y` is where the hand is. */
const stick = (k: Kit, t: Trim, x: number, y: number, z: number, long = 0.2): void =>
  k.whole(() => {
    k.at(x, y - long, z, -90, 0, 0, () => {
      k.box(0, 0, 0.17, 0.17, 0.03, t.shell, 0.008, 0.03, -0.02);
      k.screws(0, 0, 0.13, 0.13, 0.01);
      k.lathe(0, 0, [[0.062, 0.01], [0.055, 0.022], [0.058, 0.028], [0.044, 0.04], [0.047, 0.046], [0.032, 0.058], [0.034, 0.064], [0.02, 0.078]], RUBBER, 14);
    });
    k.at(x, y - long, z, 0, 0, 0, () =>
      k.limb("stick", () => {
        k.pipe([[0, 0.04, 0], [0, long - 0.06, 0.004]], 0.013, STEEL, 8);
        k.at(0, long - 0.08, 0.004, -96, 0, 0, () => {
          k.lathe(0, 0, [[0.024, 0], [0.027, 0.006], [0.023, 0.02], [0.025, 0.045], [0.021, 0.07], [0.026, 0.095], [0.031, 0.115], [0.029, 0.132], [0.02, 0.14]], RUBBER, 10);
          k.lathe(0, 0.004, [[0.009, 0.14], [0.009, 0.146], [0.006, 0.151]], STEEL, 8);
          k.lamp(0.014, -0.006, 0.007, 0.007, "#ff5b45", 1.5, "ready", 0.004, 0.139);
        });
        k.at(0, long + 0.012, -0.032, 200, 0, 0, () => k.box(0, 0, 0.012, 0.035, 0.012, t.paint, 0.003));
      }),
    );
  });

/** A frame around the windows: a bar with screws along it and a rubber seal towards the glass. */
const frame = (k: Kit, points: P[], w: number, h: number, s: Skin, seal = 0.02, up?: P): void => {
  k.bar(points, w, h, s, Math.min(0.012, w * 0.2), up);
  const out = points.map(([x, y, z]) => [x * 1.035, y * 1.035, z * 1.035] as P);
  k.bar(out, w + seal, 0.012, RUBBER, 0.002, up);
};

/** Screws along a line, facing the pilot. */
const rivets = (k: Kit, a: P, b: P, n: number, off: number, r = 0.006): void => {
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    const p: P = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    const l = Math.hypot(...p);
    const yaw = (Math.atan2(-p[0], -p[2]) * 180) / Math.PI;
    const pitch = (Math.asin(p[1] / l) * 180) / Math.PI;
    k.at(p[0] * (1 - off / l), p[1] * (1 - off / l), p[2] * (1 - off / l), pitch, yaw, 0, () => k.whole(() => k.screw(0, 0, r)));
  }
};

/** What can be seen of the ship's own nose. */
const nose = (k: Kit, s: Skin, stripe: Skin, tip: P, w: number): void => {
  const [x, y, z] = tip;
  k.sheet([
    [[-w * 1.7, -0.98, -1.35], [-w * 0.55, -0.8, -1.35], [w * 0.55, -0.8, -1.35], [w * 1.7, -0.98, -1.35]],
    [[-w, y - 0.12, z * 0.72], [-w * 0.35, y * 0.93, z * 0.72], [w * 0.35, y * 0.93, z * 0.72], [w, y - 0.12, z * 0.72]],
    [[x - w * 0.14, y - 0.05, z], [x - 0.05, y, z], [x + 0.05, y, z], [x + w * 0.14, y - 0.05, z]],
  ], s);
  k.sheet([[[-0.07, -0.79, -1.36], [0.07, -0.79, -1.36]], [[-0.05, y * 0.925, z * 0.72], [0.05, y * 0.925, z * 0.72]]], stripe);
};

/** Honest and even: warm grey metal, orange lines, one big screen, and round clocks beside it. */
const kestrel: Cabin = {
  ink: "#7dffe0",
  glow: "#ffb070",
  build(k) {
    const t: Trim = {
      shell: skin("#6d6a62", 0.55, 0.15, 0.55),
      panel: skin("#45474a", 0.62, 0.1, 0.5),
      pad: skin("#2a2624", 0.85, 0, 0, 1),
      paint: skin("#d9642c", 0.5, 0.05, 0.7),
      frame: skin("#8a867b", 0.5, 0.2, 0.6),
      ink: "#ddd6c4",
    };
    tub(k, t, -0.44, 1.24, this.glow);
    nose(k, skin("#d9d2c4", 0.5, 0.1, 0.3), t.paint, [0, -1.5, -3.6], 0.55);
    // The middle of the dash.
    k.panel([-0.68, -0.5, -1.05], [0.68, -0.5, -1.05], [0, -0.86, -0.75], (w, h) => {
      k.box(0, -h / 2, w, h, 0.02, t.panel, 0.004, 0, -0.02);
      k.whole(() => {
        k.wide(0, ...WIDE, PAGES.wide, t.shell, { cut: 0.008, b: 0.018 });
        k.both((s) => {
          for (let i = 0; i < 4; i++) k.screw(s * (0.08 + i * 0.17), -0.0165, 0.0035, 0.013);
          for (let i = 0; i < 10; i++) k.button(s * (0.03 + i * 0.06), -0.25, 0.042, 0.012, i % 5 ? RUBBER : t.paint);
        });
        k.board(-0.24, -0.345, 0.44, 0.15, t.shell, "START", t.ink);
        k.board(0.24, -0.345, 0.44, 0.15, t.shell, "SYSTEMS", t.ink);
      });
    });
    k.both((s) => {
      k.panel(s < 0 ? [-1.2, -0.35, -0.74] : [0.68, -0.5, -1.05], s < 0 ? [-0.68, -0.5, -1.05] : [1.2, -0.35, -0.74], [s * 0.8, -0.78, -0.66], (w, h) => {
        k.box(0, -h / 2, w, h, 0.02, t.panel, 0.004, 0, -0.02);
        k.whole(() => {
          const x = -s * (w / 2);
          if (s < 0) {
            k.dial(x - 0.078, -0.088, 0.05, "speed", { title: "SPEED", marks: ["0", "3", "6", "9", "12"], red: 0.8 });
            k.dial(x - 0.21, -0.088, 0.05, "boost", { title: "BOOST", marks: ["0", "", "½", "", "F"], red: 0.8, low: true });
          } else {
            k.scope(x + 0.12, -0.112, 0.086, PAGES.threat, t.shell);
          }
          k.board(x + s * 0.145, s < 0 ? -0.245 : -0.274, 0.25, s < 0 ? 0.13 : 0.1, t.shell, s < 0 ? "ENGINE" : "GUNS", t.ink);
          k.board(x + s * 0.37, -0.17, 0.18, 0.28, t.shell, s < 0 ? "TANKS" : "CABIN", t.ink);
        });
      });
      // The padded edge above it, with an orange line.
      k.bar([[0, -0.507, -1.065], [s * 0.68, -0.507, -1.065], [s * 1.24, -0.325, -0.735]], 0.036, 0.075, t.pad, 0.012, [0, 0.55, 0.83]);
      k.bar([[0, -0.487, -1.09], [s * 0.68, -0.487, -1.09], [s * 1.26, -0.302, -0.75]], 0.008, 0.03, t.paint, 0.002, [0, 0.55, 0.83]);
      // Windscreen frame: post, roof rail, and the hoop behind the head.
      const foot: P = [s * 1.6, -0.86, -1.3];
      const top: P = [s * 1.16, 0.98, -0.98];
      frame(k, [foot, [s * 1.45, 0, -1.2], top], 0.075, 0.09, t.frame);
      rivets(k, foot, [s * 1.45, 0, -1.2], 9, 0.045);
      rivets(k, [s * 1.45, 0, -1.2], top, 9, 0.045);
      frame(k, [top, [s * 0.86, 1.14, 0], [s * 0.72, 1.06, 0.95]], 0.07, 0.07, t.frame);
      frame(k, [[s * 1.24, -0.44, 0.35], [s * 1.12, 0.45, 0.35], [s * 0.82, 1.13, 0.25]], 0.09, 0.07, t.frame);
      rivets(k, [s * 1.24, -0.44, 0.35], [s * 1.12, 0.45, 0.35], 8, 0.036);
      // A handle to climb out by,
      k.pipe([[s * 1.38, 0.18, -1.13], [s * 1.31, 0.2, -1.06], [s * 1.26, 0.42, -1.02], [s * 1.31, 0.46, -1.05]], 0.012, t.paint, 7);
      k.pipe([[s * 1.5, -0.5, -1.18], [s * 1.42, 0, -1.13], [s * 1.2, 0.9, -0.95], [s * 0.9, 1.08, -0.2]], 0.009, RUBBER);
    });
    frame(k, [[-1.16, 0.98, -0.98], [-0.6, 1.05, -1.06], [0.6, 1.05, -1.06], [1.16, 0.98, -0.98]], 0.08, 0.08, t.frame);
    rivets(k, [-1.1, 1.0, -0.99], [1.1, 1.0, -0.99], 18, 0.03);
    frame(k, [[-0.86, 1.14, 0], [0.86, 1.14, 0]], 0.09, 0.07, t.frame);
    k.at(0, 1.08, -0.46, 84, 0, 0, () => k.whole(() => {
      k.board(0, 0, 0.56, 0.3, t.shell, "OVERHEAD", t.ink);
    }));
    k.bar([[0, 1.06, -1.02], [0, 1.13, -0.6], [0, 1.15, 0]], 0.1, 0.05, t.frame);
    k.at(0, -0.4665, -1.08, -20, 0, 0, () => k.whole(() => k.warnings(0, 0, 0.5, 0.017, WARNINGS)));
    k.both((s) => k.bar([[s * 0.02, -0.505, -1.036], [s * 0.67, -0.505, -1.036]], 0.004, 0.003, STEEL));
    throttle(k, t, -0.66, -0.5, -0.74);
    stick(k, t, 0.0, -0.66, -0.52, 0.42);
  },
};

const WARNINGS: Parameters<Kit["warnings"]>[4] = [
  ["SHIELD", "noShield", "#ff5b45"],
  ["HULL", "hull", "#ffb340"],
  ["ROCK", "rock", "#ffb340"],
  ["LOCK", "lock", "#ff5b45"],
  ["MISSILE", "missile", "#ff5b45"],
  ["HOT", "hot", "#ff5b45"],
  ["TURN BACK", "back", "#ff5b45"],
  ["BOOST", "boost", "#7de8ff"],
  ["LIGHTS", "tunnel", "#7dffe0"],
];

/** Tiny and round: thin ribs like a bird cage, cream enamel, brass, a round screen in the middle and a charm that swings. */
const wren: Cabin = {
  ink: "#a6ffd0",
  glow: "#7dffe0",
  round: true,
  // All that brass round the middle screen would drown it in light.
  glint: 1,
  build(k) {
    const brass = skin("#b98a45", 0.34, 0.7, 0.2, 4);
    const t: Trim = {
      shell: skin("#d8c9a6", 0.45, 0.05, 0.6),
      panel: skin("#2f6660", 0.5, 0.05, 0.6),
      pad: skin("#6b3f28", 0.75, 0, 0, 1),
      paint: skin("#4fa39a", 0.45, 0.05, 0.6),
      frame: skin("#5fa79e", 0.45, 0.1, 0.6),
      ink: "#f2e6c8",
    };
    tub(k, t, -0.46, 1.2, this.glow);
    nose(k, skin("#4fa39a", 0.45, 0.1, 0.3), skin("#f2e6c8", 0.5, 0, 0.3), [0, -0.98, -2.35], 0.75);
    // The dash is one round shield of enamel with everything set into it.
    k.panel([-0.68, -0.505, -1.05], [0.68, -0.505, -1.05], [0, -0.87, -0.75], (w, h) => {
      k.box(0, -h / 2, w, h, 0.02, t.panel, 0.004, 0, -0.02);
      k.whole(() => {
        k.wide(0, ...WIDE, PAGES.wide, brass, { cut: 0.06, b: 0.016, deep: 0.018 });
        k.board(0, -0.33, 0.7, 0.15, t.shell, "EVERYTHING ELSE", "#3a2a1c");
      });
    });
    k.both((s) => {
      k.panel(s < 0 ? [-1.18, -0.33, -0.72] : [0.68, -0.505, -1.05], s < 0 ? [-0.68, -0.505, -1.05] : [1.18, -0.33, -0.72], [s * 0.82, -0.8, -0.64], (w, h) => {
        k.box(0, -h / 2, w, h, 0.02, t.panel, 0.004, 0, -0.02);
        k.whole(() => {
          const x = -s * (w / 2);
          if (s < 0) {
            k.dial(x - 0.074, -0.07, 0.043, "speed", { title: "SPEED", marks: ["0", "3", "6", "9", "12"], red: 0.8 }, brass);
            k.dial(x - 0.19, -0.07, 0.043, "height", { title: "HEIGHT", marks: ["0", "40", "80", "120", "160"], red: 0.9, low: true }, brass);
            k.dial(x - 0.074, -0.18, 0.036, "boost", { title: "BOOST", marks: ["0", "", "½", "", "F"], red: 0.8, low: true }, brass);
            k.dial(x - 0.18, -0.18, 0.036, "heat", { title: "HEAT", marks: ["0", "2", "4", "6", "8"], red: 0.75 }, brass);
          } else k.scope(x + 0.13, -0.112, 0.086, PAGES.threat, brass);
          k.lathe(x + s * 0.36, -0.11, [[0.085, 0], [0.085, 0.008], [0.076, 0.012], [0.068, 0.004]], brass, 18, false);
          for (let i = 0; i < 5; i++) k.at(x + s * 0.36, -0.11, 0.004, 0, 0, i * 36, () => k.box(0, 0, 0.14, 0.008, 0.004, brass, 0.001));
          k.lathe(x + s * 0.36, -0.11, [[0.018, 0.004], [0.018, 0.014], [0.012, 0.02]], brass, 10);
          k.board(x + s * 0.24, -0.29, 0.4, 0.14, t.shell, s < 0 ? "WATER" : "TEA", "#3a2a1c");
        });
      });
      // A rolled edge of leather with brass under it.
      k.pipe([[0, -0.51, -1.075], [s * 0.4, -0.511, -1.072], [s * 0.68, -0.476, -1.0], [s * 1.22, -0.305, -0.71]], 0.026, t.pad, 10);
      k.pipe([[0, -0.532, -1.036], [s * 0.4, -0.532, -1.036], [s * 0.67, -0.5, -0.975], [s * 1.2, -0.336, -0.7]], 0.006, brass, 6);
      // The cage: ribs that run from the nose over the head.
      const arc = (from: P, mid: P, to: P, n = 9): P[] =>
        Array.from({ length: n + 1 }, (_, i) => {
          const a = i / n;
          const f = (u: number, v: number, w: number): number => u * (1 - a) ** 2 + 2 * v * a * (1 - a) + w * a * a;
          return [f(from[0], mid[0], to[0]), f(from[1], mid[1], to[1]), f(from[2], mid[2], to[2])];
        });
      const post = arc([s * 1.42, -0.9, -1.25], [s * 1.78, 0.5, -1.25], [s * 0.85, 1.12, -0.85]);
      frame(k, post, 0.05, 0.05, t.frame, 0.014);
      for (let i = 0; i + 1 < post.length; i++) rivets(k, post[i]!, post[i + 1]!, 1, 0.026, 0.007);
      frame(k, arc([s * 0.85, 1.12, -0.85], [s * 0.62, 1.28, 0], [s * 0.6, 0.95, 0.95], 6), 0.05, 0.05, t.frame, 0.014);
      frame(k, arc([s * 1.2, -0.46, -0.05], [s * 1.4, 0.75, -0.05], [s * 0.7, 1.2, -0.05], 7), 0.05, 0.05, t.frame, 0.014);
      frame(k, arc([s * 1.18, -0.46, 0.6], [s * 1.3, 0.7, 0.6], [s * 0.6, 1.1, 0.5], 7), 0.05, 0.05, t.frame, 0.014);
      // Brass knees where they meet.
      k.at(s * 0.85, 1.1, -0.85, 75, 0, 0, () => k.whole(() => k.lathe(0, 0, [[0.05, 0], [0.05, 0.018], [0.036, 0.03]], brass, 10)));
    });
    frame(k, [[-0.85, 1.12, -0.85], [-0.4, 1.19, -0.92], [0.4, 1.19, -0.92], [0.85, 1.12, -0.85]], 0.05, 0.05, t.frame, 0.014);
    k.at(0, 1.13, -0.35, 86, 0, 0, () => k.whole(() => k.board(0, 0, 0.36, 0.2, t.shell, "UP HERE TOO", "#3a2a1c")));
    k.bar([[0, 1.18, -0.9], [0, 1.2, -0.5], [0, 1.19, 0], [0, 1.1, 0.5]], 0.07, 0.04, t.frame);
    k.at(0, -0.47, -1.09, -20, 0, 0, () => k.whole(() => k.warnings(0, 0, 0.46, 0.0165, WARNINGS, brass)));
    // The charm: a small brass bird on a thread.
    k.at(0.7, 1.12, -0.9, 0, 0, 0, () =>
      k.whole(() => k.limb("charm", () => {
        k.pipe([[0, 0, 0], [0, -0.5, 0]], 0.0026, skin("#c9b48a", 0.8, 0, 0), 5);
        k.at(0, -0.545, 0, 0, 20, 0, () => {
          k.prism([[-0.075, 0.006], [-0.02, -0.036], [0.034, -0.03], [0.06, 0.01], [0.09, 0.02], [0.06, 0.034], [0.036, 0.054], [0.006, 0.044], [-0.026, 0.014]], -0.009, 0.009, brass, 0.004);
          k.prism([[-0.05, 0.004], [0.02, -0.014], [0.024, 0.014], [-0.016, 0.024]], 0.009, 0.014, t.paint, 0.002);
        });
      })),
    );
    throttle(k, t, -0.68, -0.5, -0.74);
    stick(k, t, 0, -0.66, -0.52, 0.42);
  },
};

/** A racer: low, narrow and dark, woven carbon, one long band of screens, and lines of blue light. */
const heron: Cabin = {
  ink: "#9fd0ff",
  glow: "#4f9dff",
  build(k) {
    const t: Trim = {
      shell: skin("#d6dbe2", 0.35, 0.05, 0.2),
      panel: skin("#2e333f", 0.42, 0.1, 0, 2),
      pad: skin("#23262e", 0.8, 0, 0, 1),
      paint: skin("#2f5fd0", 0.35, 0.1, 0.3),
      frame: skin("#353a47", 0.4, 0.15, 0, 2),
      ink: "#c4d4ea",
    };
    tub(k, t, -0.46, 1.16, this.glow);
    nose(k, skin("#e9edf2", 0.35, 0.1, 0.2), t.paint, [0, -2.6, -6.2], 0.42);
    k.panel([-0.7, -0.515, -1.06], [0.7, -0.515, -1.06], [0, -0.88, -0.76], (w, h) => {
      k.box(0, -h / 2, w, h, 0.02, t.panel, 0.004, 0, -0.02);
      k.whole(() => {
        k.wide(0, ...WIDE, PAGES.wide, t.shell, { cut: 0.022, b: 0.012, deep: 0.01 });
        k.both((s) => {
          k.lamp(s * 0.25, -0.242, 0.42, 0.0035, "#4f9dff", 1.7);
          for (let i = 0; i < 7; i++) k.button(s * (0.07 + i * 0.058), -0.268, 0.04, 0.026, t.shell);
          k.board(s * 0.25, -0.36, 0.42, 0.12, t.shell, s < 0 ? "RACE" : "PIT", "#22262e");
        });
        k.guarded(0, -0.275);
        k.text("EJECT", 0, -0.31, 0.011, "#ff8a70");
      });
    });
    k.both((s) => {
      k.panel(s < 0 ? [-1.12, -0.37, -0.7] : [0.7, -0.515, -1.06], s < 0 ? [-0.7, -0.515, -1.06] : [1.12, -0.37, -0.7], [s * 0.82, -0.8, -0.62], (w, h) => {
        k.box(0, -h / 2, w, h, 0.02, t.panel, 0.004, 0, -0.02);
        k.whole(() => {
          const x = -s * (w / 2);
          if (s > 0) k.scope(x + 0.335, -0.112, 0.088, PAGES.threat, t.shell);
          else {
            k.prism([[-0.12, -0.2], [0.12, -0.2], [0.14, -0.06], [0.1, -0.03], [-0.1, -0.03], [-0.14, -0.06]].map(([a, b]) => [a! + x + s * 0.2, b!]), 0, 0.008, t.shell, 0.004);
            for (let i = 0; i < 6; i++) k.button(x + s * 0.2 + ((i % 3) - 1) * 0.066, -0.075 - Math.floor(i / 3) * 0.06, 0.046, 0.036, i === 1 ? t.paint : t.panel, 0.008);
            for (let i = 0; i < 6; i++) k.lamp(x + s * 0.2 + ((i % 3) - 1) * 0.066, -0.1 - Math.floor(i / 3) * 0.06, 0.03, 0.003, i % 4 ? "#9fd0ff" : "#ffb340", 1.4, i === 5 ? "blink" : "on", 0.002, 0.008);
            k.text("FLOW", x + s * 0.2, -0.186, 0.013, "#22262e", 0.0088);
          }
          // On the right the stick stands in front of the first hand of the panel.
          k.grille(x + s * (s < 0 ? 0.43 : 0.12), -0.13, 0.17, 0.17, 6, t.panel);
          k.board(x + s * 0.26, -0.3, 0.42, 0.13, t.panel, s < 0 ? "ENGINE" : "GUNS", t.ink);
        });
      });
      // A blade of white over the dash, with a line of light under it.
      k.bar([[0, -0.503, -1.09], [s * 0.69, -0.503, -1.09], [s * 1.18, -0.348, -0.7]], 0.018, 0.1, t.shell, 0.006, [0, 0.5, 0.86]);
      k.bar([[0, -0.506, -1.13], [s * 0.69, -0.506, -1.13], [s * 1.22, -0.332, -0.73]], 0.02, 0.06, t.panel, 0.006, [0, 0.5, 0.86]);
      k.panel(s < 0 ? [-0.6, -0.518, -1.045] : [0.02, -0.518, -1.045], s < 0 ? [-0.02, -0.518, -1.045] : [0.6, -0.518, -1.045], [0, -0.6, -0.97], (w) => k.lamp(0, 0, w, 0.0035, "#4f9dff", 1.9));
      // Posts that lean back hard, thin as blades.
      const foot: P = [s * 1.66, -0.86, -1.4];
      const top: P = [s * 0.98, 0.98, -0.82];
      const knee: P = [s * 1.4, 0.08, -1.12];
      frame(k, [foot, knee, top], 0.05, 0.11, t.frame, 0.014);
      const strip = (p: P, by = 0.95): P => [p[0] * by, p[1] * by, p[2] * by];
      k.bar([strip(foot), strip(knee), strip(top)], 0.006, 0.004, t.paint, 0.001);
      frame(k, [top, [s * 0.6, 1.02, 0.1], [s * 0.5, 0.9, 0.95]], 0.05, 0.09, t.frame, 0.014);
      frame(k, [[s * 1.16, -0.46, 0.1], [s * 0.98, 0.5, 0.32], [s * 0.58, 1, 0.45]], 0.07, 0.07, t.frame, 0.014);
      k.at(s * 1.32, -0.3, -1.06, 0, s * -51, 0, () => k.whole(() => {
        k.box(0, 0, 0.09, 0.05, 0.02, t.panel, 0.004, 0.01);
        k.text(s < 0 ? "07" : "HRN", 0, 0, 0.03, "#9fd0ff", 0.0212);
      }));
    });
    frame(k, [[-0.98, 0.98, -0.82], [0, 1.06, -0.95], [0.98, 0.98, -0.82]], 0.05, 0.09, t.frame, 0.014);
    k.bar([[0, 1.05, -0.9], [0, 1.08, -0.4], [0, 1.03, 0.2], [0, 0.95, 0.9]], 0.16, 0.05, t.frame);
    k.at(0, 1.045, -0.4, 90, 0, 0, () => k.whole(() => {
      for (let i = 0; i < 5; i++) k.toggle(-0.052 + i * 0.026, 0.08);
      k.guarded(0, -0.02);
      k.text("CANOPY", 0, 0.045, 0.012, t.ink);
    }));
    k.at(0, -0.4825, -1.115, -20, 0, 0, () => k.whole(() => k.warnings(0, 0, 0.56, 0.0145, WARNINGS)));
    throttle(k, t, -0.62, -0.49, -0.72);
    stick(k, t, 0.62, -0.47, -0.72, 0.2);
  },
};

/** A flying wall: thick armour with bolts, deep screens, yellow paint gone at the edges, switches everywhere. */
const condor: Cabin = {
  ink: "#ffcf70",
  glow: "#ffb040",
  build(k) {
    const t: Trim = {
      shell: skin("#5c6250", 0.62, 0.15, 0.85),
      panel: skin("#3c3f37", 0.66, 0.1, 0.7),
      pad: skin("#1f1f1c", 0.88, 0, 0, 1),
      paint: skin("#d8a53a", 0.55, 0.05, 0.95),
      frame: skin("#6e7562", 0.6, 0.2, 0.9),
      ink: "#e6d9b0",
    };
    const stripes = skin("#d8a53a", 0.6, 0.05, 0.8, 3);
    tub(k, t, -0.4, 1.28, this.glow);
    nose(k, skin("#7d8471", 0.6, 0.1, 0.6), t.paint, [0, -1.2, -2.9], 0.95);
    k.panel([-0.7, -0.485, -1.05], [0.7, -0.485, -1.05], [0, -0.86, -0.75], (w, h) => {
      k.box(0, -h / 2, w, h, 0.02, t.panel, 0.004, 0, -0.02);
      k.whole(() => {
        k.wide(0, -0.132, WIDE[1], WIDE[2], PAGES.wide, t.shell, { cut: 0.014, b: 0.026, deep: 0.03 });
        k.both((s) => {
          for (let i = 0; i < 5; i++) k.screw(s * (0.07 + i * 0.13), -0.0215, 0.006, 0.028);
          for (const y of [-0.06, -0.132, -0.204]) k.screw(s * 0.633, y, 0.006, 0.028);
        });
        for (let i = 0; i < 3; i++) k.board(-0.36 + i * 0.36, -0.345, 0.33, 0.15, t.shell, ["REACTOR", "ARMOUR", "LOADER"][i]!, t.ink);
      });
    });
    k.both((s) => {
      k.panel(s < 0 ? [-1.24, -0.3, -0.76] : [0.7, -0.485, -1.05], s < 0 ? [-0.7, -0.485, -1.05] : [1.24, -0.3, -0.76], [s * 0.84, -0.78, -0.66], (w, h) => {
        k.box(0, -h / 2, w, h, 0.02, t.panel, 0.004, 0, -0.02);
        k.whole(() => {
          const x = -s * (w / 2);
          k.box(x + s * 0.17, -0.1, 0.3, 0.175, 0.014, t.shell, 0.005, 0.01);
          k.at(0, 0, 0.014, 0, 0, 0, () => {
            if (s < 0) {
              k.dial(x - 0.097, -0.1, 0.05, "speed", { title: "SPEED", marks: ["0", "3", "6", "9", "12"], red: 0.8 }, t.paint);
              k.dial(x - 0.243, -0.1, 0.05, "hull", { title: "HULL", marks: ["0", "", "½", "", "1"], red: 0.65, low: true }, t.paint);
            } else {
              k.scope(x + 0.106, -0.1, 0.077, PAGES.threat, t.paint);
              k.dial(x + 0.262, -0.1, 0.041, "height", { title: "HEIGHT", marks: ["0", "40", "80", "120", "160"], red: 0.9, low: true }, t.paint);
            }
          });
          k.board(x + s * 0.17, -0.265, 0.32, 0.14, t.shell, s < 0 ? "ENGINE 1-4" : "HEAVY GUNS", t.ink);
          k.board(x + s * 0.43, -0.18, 0.2, 0.31, t.shell, s < 0 ? "TANKS" : "PLATES", t.ink);
        });
      });
      // The edge is a beam of armour with stripes on it.
      k.bar([[0, -0.494, -1.075], [s * 0.7, -0.494, -1.075], [s * 1.3, -0.262, -0.76]], 0.05, 0.07, t.shell, 0.012, [0, 0.5, 0.86]);
      k.bar([[s * 0.42, -0.477, -1.05], [s * 0.7, -0.477, -1.05], [s * 1.06, -0.32, -0.855]], 0.022, 0.02, stripes, 0.003, [0, 0.42, 0.9]);
      rivets(k, [s * 0.74, -0.475, -1.03], [s * 1.24, -0.285, -0.77], 8, 0.032, 0.008);
      // Posts like doors of a safe, and a second one behind.
      const foot: P = [s * 1.62, -0.86, -1.28];
      const top: P = [s * 1.22, 0.96, -1.0];
      const mid: P = [s * 1.47, 0, -1.17];
      frame(k, [foot, mid, top], 0.12, 0.13, t.frame, 0.03);
      k.bar([[foot[0] * 0.94, foot[1] * 0.94, foot[2] * 0.94], [mid[0] * 0.94, mid[1] * 0.94, mid[2] * 0.94], [top[0] * 0.94, top[1] * 0.94, top[2] * 0.94]], 0.05, 0.02, t.shell, 0.006);
      rivets(k, [foot[0] * 0.97, foot[1], foot[2] * 1.02], [mid[0] * 0.97, mid[1], mid[2] * 1.02], 7, 0.07, 0.011);
      rivets(k, [mid[0] * 0.97, mid[1], mid[2] * 1.02], [top[0] * 0.97, top[1], top[2] * 1.02], 7, 0.07, 0.011);
      frame(k, [top, [s * 1.02, 1.08, 0], [s * 0.9, 1.0, 0.95]], 0.12, 0.1, t.frame, 0.03);
      frame(k, [[s * 1.3, -0.4, -0.25], [s * 1.22, 0.4, -0.2], [s * 1.02, 1.05, -0.15]], 0.13, 0.1, t.frame, 0.03);
      rivets(k, [s * 1.27, -0.36, -0.25], [s * 1.2, 0.4, -0.2], 7, 0.055, 0.011);
      frame(k, [[s * 1.28, -0.4, 0.55], [s * 1.18, 0.4, 0.55], [s * 0.95, 1.02, 0.5]], 0.13, 0.1, t.frame, 0.03);
      // Handles, hoses, a fire bottle.
      k.pipe([[s * 1.4, -0.22, -1.1], [s * 1.3, -0.2, -1.02], [s * 1.26, 0.12, -0.99], [s * 1.33, 0.16, -1.03]], 0.016, t.paint, 8);
      k.pipe([[s * 1.42, -0.6, -1.08], [s * 1.36, 0.1, -1.03], [s * 1.14, 0.88, -0.9], [s * 0.98, 1, -0.4]], 0.018, RUBBER, 7);
      k.pipe([[s * 1.38, -0.6, -1.06], [s * 1.32, 0.12, -1.0], [s * 1.1, 0.86, -0.87], [s * 0.94, 0.98, -0.4]], 0.01, t.paint, 6);
      // Boxes under the roof, with the switches that found no room below.
      k.at(s * 0.62, 0.93, -0.8, 62, s * -18, 0, () => k.whole(() => {
        k.box(0, 0, 0.4, 0.2, 0.08, t.shell, 0.01, 0.016, -0.08);
        k.board(0, 0, 0.37, 0.17, t.panel, s < 0 ? "FIRE" : "ICE", t.ink);
      }));
    });
    frame(k, [[-1.22, 0.96, -1.0], [-0.6, 1.02, -1.08], [0.6, 1.02, -1.08], [1.22, 0.96, -1.0]], 0.14, 0.12, t.frame, 0.03);
    rivets(k, [-1.1, 0.975, -1.02], [1.1, 0.975, -1.02], 14, 0.07, 0.011);
    k.bar([[-1.02, 1.08, 0], [1.02, 1.08, 0]], 0.16, 0.1, t.frame);
    k.bar([[0, 1.0, -1.0], [0, 1.08, -0.5], [0, 1.08, 0]], 0.2, 0.08, t.frame);
    k.at(0, 1.0, -0.42, 88, 0, 0, () => k.whole(() => k.board(0, 0, 0.7, 0.42, t.shell, "OVERHEAD", t.ink)));
    k.at(0, -0.4605, -1.085, -20, 0, 0, () => k.whole(() => k.warnings(0, 0, 0.54, 0.019, WARNINGS)));
    throttle(k, t, -0.7, -0.48, -0.72);
    stick(k, t, 0, -0.64, -0.52, 0.42);
  },
};

export const CABINS: Record<ShipId, Cabin> = { kestrel, wren, heron, condor };

export const buildCabin = (ship: ShipId, labels: Labels): Kit => {
  const kit = new Kit(labels, ship.length * 101 + ship.charCodeAt(0));
  CABINS[ship].build(kit);
  return kit;
};

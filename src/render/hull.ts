import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Points,
  Quaternion,
  ShaderMaterial,
  Shape,
  ShapeGeometry,
  Vector3,
  type Object3D,
} from "three";
import type { Box } from "../core/boxes";
import { KIND } from "../core/houses";
import { ROW, SEGMENT } from "../core/course";
import type { Door } from "../core/door";
import { hash, rng } from "../core/noise";
import { DECK, LEDGES, type Trench } from "../core/trench";
import { BEAM_GLSL, beam } from "./beams";
import type { Brick } from "../core/boxes";
import { bricksMesh, type Glow } from "./blocks";
import { DETAIL_GLSL } from "./detail";
import { signs } from "./faces";
import { NOISE_GLSL, SKY_GLSL, type LookUniforms } from "./planet";
import { RIVER } from "./rock";
import { HAZE, LENGTH, ROWS, Terrain, WORLD_VERTEX } from "./terrain";
import { Works } from "./works";

/** What a surface is: the ship's own skin and walls, a block that stands in the way, or the leaf of a door. */
type Surface = "skin" | "block" | "leaf";

/** Rings of lamps all the way round, every so many metres. They light what is near them. Some are broken. Needs `gn`. */
const RINGS = 42;
const RING_LIGHT = /* glsl */ `
          float ring = floor(vWp.z / ${RINGS}.0 + 0.5), dz = vWp.z - ring * ${RINGS}.0;
          float part2 = floor(ring * ${RINGS}.0 / 420.0 + 0.01);
          float pick = hash31(vec3(part2, 81.0, 5.0));
          vec3 hue = pick < 0.4 ? vec3(1.0, 0.7, 0.4) : pick < 0.75 ? vec3(0.5, 0.86, 1.0) : vec3(1.0, 0.42, 0.2);
          float state = hash31(vec3(ring, 83.0, 5.0));
          float power = ring > 1.5 ? 0.0 : state < 0.08 ? 0.05 + 0.9 * step(0.55, hash31(vec3(floor(uTime * 11.0), ring, 7.0))) : 1.0;
          float face0 = 0.62 + 0.38 * clamp(-gn.z * sign(dz) + 0.6 * (1.0 - an.z), 0.0, 1.0);`;
/** For the blocks on its walls: their light inside the ship, and the soot in the depth of the trench. */
export const FITTINGS_GLSL = /* glsl */ `
        ink *= mix(0.55, 1.0, smoothstep(-4.0, 40.0, vWp.y));
        if (uInside > 0.5) {
          vec3 an = abs(gn);
          ${RING_LIGHT}
          lamp += ink * hue * (0.2 + 1.25 * power * exp(-dz * dz / 210.0)) * face0;
        }`;

/**
 * Metal plates, windows and lamps, all from the shader, measured in metres in the world. No two plates are the same:
 * some are tiled, some have louvres, ribs or a hatch, and all stand out a little, so that their edges catch the light.
 */
export const hullMaterial = (look: LookUniforms, surface: Surface, time: { value: number }): MeshLambertMaterial => {
  const m = new MeshLambertMaterial({ flatShading: true });
  const part = surface !== "skin";
  m.customProgramCacheKey = () => `hull-${surface}`;
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, look, { uTime: time }, beam);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vWp;\n${part ? "attribute vec3 local, size;\nattribute vec2 middle;\nvarying vec3 vLocal;\nvarying vec2 vAlong;\nflat varying vec3 vSize;" : "attribute vec4 cave;\nattribute vec2 trace;\nvarying vec4 vCave;\nvarying vec2 vTrace;"}`)
      .replace("#include <project_vertex>", `${WORLD_VERTEX}\n${part ? "vLocal = local; vSize = size; vAlong = middle + local.xz;" : "vCave = cave; vTrace = trace;"}`);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vWp;
        ${part ? "varying vec3 vLocal;\nvarying vec2 vAlong;\nflat varying vec3 vSize;" : "// Where the hull is cut open for a tunnel (above 0). On the wall of the tunnel itself: how dark it is, and in zw metres along and around (z is 0 elsewhere).\nvarying vec4 vCave;\n// Metres from the middle of the trench (see RIVER).\nvarying vec2 vTrace;"}
        uniform vec3 uStrata[5];
        uniform vec3 uSand;
        uniform float uHaze, uTime, uInside;
        ${SKY_GLSL}
        ${NOISE_GLSL}
        ${DETAIL_GLSL}
        ${part ? "" : BEAM_GLSL}
        // How much of a pixel lies within 'half' of a line that is 'd' away. Thin lines fade instead of flickering.
        float lineAt(float d, float w, float px) { return (1.0 - smoothstep(w, w + px, d)) * min(1.0, 1.6 * w / px + 0.08); }
        // Plates of 'size' metres, every row pushed along a bit. xy: which plate, zw: metres from its middle.
        vec4 plates(vec2 p, vec2 size, float salt) {
          float row = floor(p.y / size.y);
          p.x += hash31(vec3(row, salt, 5.0)) * size.x;
          vec2 q = p / size, id = floor(q);
          return vec4(id, (q - id - 0.5) * size);
        }
        // How a raised plate leans at its edges: 'to' is what is left to the edge on both axes.
        vec2 bevel(vec2 at, vec2 to, float w) {
          return to.x < to.y ? vec2(sign(at.x) * (1.0 - smoothstep(w * 0.6, w, to.x)), 0.0) : vec2(0.0, sign(at.y) * (1.0 - smoothstep(w * 0.6, w, to.y)));
        }`,
      )
      .replace(
        "#include <color_fragment>",
        `
        ${part ? "" : "if (vCave.x > 0.0) discard;"}
        vec3 gn = inverseTransformDirection(normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))), viewMatrix);
        vec3 an = abs(gn);
        ${part ? "" : "bool tube = vCave.z > 0.5;"}
        bool flatTop = an.y > 0.6${part ? "" : " && !tube"};
        ${
          part
            ? `// Along its own sides, whichever way the block is turned.
        bool facing = !flatTop && abs(vLocal.z) / vSize.z > abs(vLocal.x) / vSize.x;
        vec2 p = flatTop ? vWp.zx : vec2(facing ? vAlong.x : vAlong.y, vWp.y);`
            : `bool facing = !flatTop && an.z > 0.7;
        vec2 p = tube ? vCave.zw : flatTop ? vWp.zx : facing ? vWp.xy : vWp.zy;`
        }
        vec2 dp = fwidth(p);
        float px = max(max(dp.x, dp.y), 0.001);
        // How much of the fine work can still be seen.
        float fine = smoothstep(0.55, 0.12, px);
        vec4 big = plates(p, vec2(18.0, 9.0), flatTop ? 1.0 : 2.0);
        float tone = hash31(vec3(big.xy, 11.0)), kind = hash31(vec3(big.xy, 17.0));
        vec2 room = vec2(9.0, 4.5) - abs(big.zw);
        float rim0 = min(room.x, room.y);
        vec3 albedo = mix(uStrata[1], uStrata[0], smoothstep(0.1, 0.9, tone));
        if (tone < 0.16) albedo = mix(uStrata[2], uStrata[1], 0.25);
        vec2 g = bevel(big.zw, room, 0.4) * 0.55 * fine;
        float dark = 0.62 * lineAt(rim0, 0.1, px);
        if (kind < 0.36) {
          vec4 small = plates(p, vec2(6.0, 3.0), flatTop ? 3.0 : 4.0);
          vec2 left = vec2(3.0, 1.5) - abs(small.zw);
          albedo *= 1.0 + (hash31(vec3(small.xy, 13.0)) - 0.5) * 0.34 * smoothstep(1.2, 0.3, px);
          dark = max(dark, 0.42 * lineAt(min(left.x, left.y), 0.05, px));
          g += bevel(small.zw, left, 0.22) * 0.35 * fine;
        } else if (kind < 0.66) {
          // Something let into the plate: louvres, ribs, or a hatch with its bolts.
          vec2 half2 = kind < 0.46 ? vec2(6.4, 2.6) : kind < 0.56 ? vec2(7.6, 3.4) : vec2(2.2, 2.9);
          vec2 off = big.zw - vec2(kind < 0.56 ? 0.0 : (tone - 0.5) * 9.0, 0.0);
          vec2 left = half2 - abs(off);
          float in2 = min(left.x, left.y);
          float inside = step(0.0, in2);
          dark = max(dark, 0.6 * lineAt(abs(in2), 0.09, px));
          if (kind < 0.46) {
            float slat = fract(off.y / 0.74);
            dark = max(dark, inside * fine * 0.75 * smoothstep(0.55, 0.1, slat));
            g.y += inside * fine * 0.7;
            albedo *= mix(1.0, 0.72, inside);
          } else if (kind < 0.56) {
            float rib = fract(off.x / 1.52) - 0.5;
            g.x += inside * fine * (abs(rib) < 0.3 ? 0.0 : sign(rib) * 0.75);
            albedo *= 1.0 - 0.24 * inside * step(0.36, abs(rib)) * smoothstep(1.2, 0.3, px);
          } else {
            g += bevel(off, left, 0.35) * inside * 0.7 * fine;
            vec2 bolt = abs(abs(off) - half2 + 0.5);
            dark = max(dark, inside * fine * 0.8 * (1.0 - smoothstep(0.12, 0.12 + px, length(bolt))));
            albedo = mix(albedo, uStrata[2] * 1.4, 0.55 * inside * (1.0 - smoothstep(0.0, px, abs(off.y + 0.4) - 0.16)) * (1.0 - smoothstep(0.0, px, abs(off.x) - 0.9)));
          }
        } else if (kind > 0.93) {
          // A painted band across it.
          albedo = mix(albedo, uStrata[3], smoothstep(px, 0.0, abs(big.w + 1.2) - 0.9) * 0.9);
        }
        // Rain never falls here, but coolant drips: streaks that run down from the seams.
        float streak = vnoise(vec3(p.x * 0.9, p.y * 0.05, 7.0)) * 0.6 + vnoise(vec3(p.x * 3.1, p.y * 0.11, 9.0)) * 0.4;
        albedo *= 1.0 - (flatTop ? 0.16 : 0.34) * smoothstep(0.5, 0.78, streak);
        ${part ? "" : "// The floor is darker, so that what stands on it can be seen.\n        if (flatTop && vWp.y < 6.0) albedo = mix(albedo, uSand, 0.72);"}
        albedo *= 1.0 - dark;
        // Which way along and up lie in the world.
        vec3 way = flatTop ? vec3(0.0, 0.0, 1.0) : normalize(cross(vec3(0.0, 1.0, 0.0), gn) + 1e-5);
        if (!flatTop && (${part ? "false" : "facing"} ? way.x : way.z) < 0.0) way = -way;
        vec3 lean = way * g.x + (flatTop ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0)) * g.y;
        ${part ? "" : `if (tube) {
          // Round the wall there is no fixed way along and up: they come from how the metres change on the screen.
          vec3 dx = dFdx(vWp), dy = dFdy(vWp), ax = cross(gn, dx), ay = cross(dy, gn);
          vec2 ux = dFdx(p), uy = dFdy(p);
          vec3 t = ay * ux.x + ax * uy.x, b = ay * ux.y + ax * uy.y;
          lean = (t * g.x + b * g.y) / sqrt(max(max(dot(t, t), dot(b, b)), 1e-9)) * sign(dot(dx, ay));
        }`}
        // Metal that has been hit by dust for a hundred years: dents, scratches along the plates, and bare spots.
        if (px < 1.0) {
          vec4 feel = touch(vWp, gn, vec3(1.0), px);
          float scratch = vnoise(vec3(p.x * 1.7, p.y * 46.0, tone * 90.0)) * smoothstep(0.03, 0.008, px);
          lean += feel.xyz * 0.13;
          albedo *= max(1.0 + 0.2 * feel.w + 0.1 * dot(feel.xyz, uSun) + 0.24 * (scratch - 0.5 * smoothstep(0.03, 0.008, px)), 0.3);
        }
        // Soot in the depth of the trench.
        albedo *= mix(0.62, 1.0, smoothstep(-4.0, 40.0, vWp.y));
        vec3 lamp = vec3(0.0);
        ${surface === "skin" ? `if (tube) {
          // No lamps in there: only what the ship brings along.
          lamp += dazzle(albedo * headlight(normalize(gn + lean * 0.8))) * vCave.y;
        } else if (!flatTop) {
          // Rows of windows, some decks lit and some dark. A few decks have long ones, and here and there the light is cold.
          float deck = floor(p.y / 4.0);
          float hall = step(0.8, hash31(vec3(floor(deck / 2.0), floor(p.x / 94.0), 37.0)));
          vec2 cell = vec2(mix(2.6, 7.8, hall), 4.0);
          vec2 q = p / cell;
          vec2 id = floor(q);
          float on = step(0.6, hash31(vec3(floor(deck / 2.0), floor(p.x / 47.0), 23.0))) * step(0.55 - 0.3 * hall, hash31(vec3(id, 29.0)));
          vec2 at = (fract(q) - 0.5) * cell, w = abs(at);
          vec2 big2 = vec2(mix(0.55, 3.3, hall), 0.32);
          float pane = (1.0 - smoothstep(big2.x, big2.x + px, w.x)) * (1.0 - smoothstep(big2.y, big2.y + px, w.y));
          float frame = (1.0 - smoothstep(big2.x + 0.22, big2.x + 0.22 + px, w.x)) * (1.0 - smoothstep(big2.y + 0.2, big2.y + 0.2 + px, w.y));
          float alive = smoothstep(4.0, 7.0, vWp.y);
          albedo *= 1.0 - 0.6 * on * frame * alive * fine;
          // Somebody has put something in front of the light.
          pane *= 1.0 - 0.7 * fine * step(0.6, hash31(vec3(floor(at.x / 0.55), id))) * step(at.y, 0.12);
          pane = mix(pane, mix(0.07, 0.13, hall), smoothstep(0.8, 2.4, px));
          vec3 hue = hash31(vec3(floor(id / 3.0), 61.0)) > 0.8 ? vec3(0.62, 0.9, 1.15) : uStrata[4];
          lamp += hue * on * pane * (0.7 + 1.5 * hash31(vec3(id, 31.0))) * alive;
        } else if (flatTop) {
          // Small lamps on the skin outside, and on the floor two lines of light with pulses that run to the core.
          if (vWp.y > ${(DECK - 1).toFixed(1)}) {
            vec4 spot = plates(p, vec2(21.0, 17.0), 8.0);
            float dotAt = length(spot.zw - (vec2(hash31(vec3(spot.xy, 3.0)), hash31(vec3(spot.xy, 4.0))) - 0.5) * vec2(16.0, 12.0));
            lamp += uStrata[4] * step(0.62, hash31(vec3(spot.xy, 71.0))) * lineAt(dotAt, 0.28, px) * 2.6;
          } else if (vTrace.x > 500.0) {
            float off = abs(abs(vTrace.x - ${RIVER.toFixed(1)}) - 5.6);
            float pulse = fract(vWp.z * 0.0055 + uTime * 0.7);
            lamp += vec3(0.16, 0.6, 0.95) * lineAt(off, 0.12, px) * (0.35 + 2.6 * pow(1.0 - pulse, 9.0));
          }
        }` : ""}
        ${
          surface === "skin"
            ? `// A strip of light under each ledge and under the edge: it draws the way the trench runs.
        if (!flatTop && !tube) {
          float strip = lineAt(abs(vWp.y - ${(LEDGES[0] - 0.9).toFixed(1)}), 0.22, px) + lineAt(abs(vWp.y - ${(LEDGES[1] - 0.9).toFixed(1)}), 0.22, px) + lineAt(abs(vWp.y - ${(DECK - 3).toFixed(1)}), 0.22, px);
          lamp += vec3(0.32, 1.05, 1.5) * strip * step(-1.0, vWp.y) * step(vWp.y, ${DECK.toFixed(1)});
        }`
            : `vec3 rim = vSize - abs(vLocal);
        float edge = facing ? min(rim.x, rim.y) : flatTop ? min(rim.x, rim.z) : min(rim.y, rim.z);
        // Pale edges and a row of red lamps: what stands in the way has to be seen in time.
        albedo = mix(albedo, uStrata[0] * 1.5, 0.9 * (1.0 - smoothstep(0.55, 0.55 + px, edge)));
        float red = facing ? lineAt(abs(edge - 1.0), 0.2, px) * step(0.3, fract((abs(vLocal.x) + abs(vLocal.y)) / 4.0)) : 0.0;
        // Black around them, and amber where there is light all around: red would turn pink there, like what shoots.
        albedo *= 1.0 - 0.95 * red;
        lamp += mix(vec3(4.2, 0.16, 0.07), vec3(3.6, 1.15, 0.03), uInside) * red;`
        }
        ${
          surface === "leaf"
            ? `float stripes = smoothstep(-px, px, abs(fract((vLocal.x + vLocal.y) / 9.0) - 0.5) * 9.0 - 2.25);
        if (facing) {
          float band = 1.0 - smoothstep(6.0, 6.0 + px, edge);
          albedo = mix(albedo, mix(vec3(0.02, 0.02, 0.025), vec3(0.95, 0.5, 0.05), stripes), band);
          lamp += vec3(0.9, 0.4, 0.03) * 0.35 * band * stripes;
        }`
            : ""
        }
        if (uInside > 0.5) {
          ${RING_LIGHT}
          lamp += albedo * hue * (0.2 + 1.25 * power * exp(-dz * dz / 210.0)) * face0${surface === "skin" ? " * (tube ? 1.0 - vCave.y : 1.0)" : ""};
          ${surface === "skin" ? "if (!tube && vWp.y > 2.6) lamp += hue * power * lineAt(abs(dz), 0.32, px) * 2.6;" : ""}
        }
        diffuseColor.rgb = albedo${part ? "" : " * (tube ? 1.0 - 0.94 * vCave.y : 1.0)"};`,
      )
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\n        normal = normalize(normal + (viewMatrix * vec4(lean, 0.0)).xyz * 0.8);")
      .replace("#include <opaque_fragment>", HAZE("1.0").replace("#include <opaque_fragment>", "#include <opaque_fragment>\n        gl_FragColor.rgb += lamp;"));
  };
  return m;
};

/** Ships on their way somewhere, high over the skin: points of light that follow each other along lanes. */
export const laneMaterial = (time: { value: number }): ShaderMaterial =>
  new ShaderMaterial({
    uniforms: { uTime: time },
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec4 way; // x: speed, y: where it is, z: size, w: colour
      varying vec3 vColor;
      void main() {
        vec3 p = position;
        p.z = cameraPosition.z + mod(way.y + uTimeAt(way.x) - cameraPosition.z, 3200.0) - 2600.0;
        p.x += cameraPosition.x;
        vec4 at = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * at;
        gl_PointSize = clamp(way.z * 900.0 / -at.z, 1.5, 9.0);
        vColor = (way.w < 0.5 ? vec3(1.0, 0.72, 0.4) : way.w < 0.8 ? vec3(0.6, 0.9, 1.2) : vec3(1.2, 0.25, 0.12)) * smoothstep(2600.0, 1200.0, -at.z) * 1.8;
      }`.replace("void main", "uniform float uTime;\n      float uTimeAt(float v) { return v * uTime; }\n      void main"),
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      void main() { float a = smoothstep(0.5, 0.1, length(gl_PointCoord - 0.5)); gl_FragColor = vec4(vColor * a, a); }`,
  });

/** Many boxes as one mesh. Every point knows where on its own box it is. */
export const boxesGeometry = (boxes: Box[], z0: number): BufferGeometry => {
  const cube = new BoxGeometry(2, 2, 2);
  const from = cube.getAttribute("position");
  const normals = cube.getAttribute("normal");
  const turn = cube.getIndex()!;
  const n = from.count;
  const pos = new Float32Array(boxes.length * n * 3);
  const normal = new Float32Array(pos.length);
  const local = new Float32Array(pos.length);
  const size = new Float32Array(pos.length);
  const middle = new Float32Array(boxes.length * n * 2);
  const index: number[] = [];
  boxes.forEach((b, i) => {
    const cos = Math.cos(b.yaw);
    const sin = Math.sin(b.yaw);
    for (let v = 0; v < n; v++) {
      const o = (i * n + v) * 3;
      const [x, y, z] = [from.getX(v) * b.hx, from.getY(v) * b.hy, from.getZ(v) * b.hz];
      const [nx, ny, nz] = [normals.getX(v), normals.getY(v), normals.getZ(v)];
      pos.set([b.x + x * cos + z * sin, b.y + y, b.z - x * sin + z * cos - z0], o);
      normal.set([nx * cos + nz * sin, ny, -nx * sin + nz * cos], o);
      local.set([x, y, z], o);
      size.set([b.hx, b.hy, b.hz], o);
      middle.set([b.x * cos - b.z * sin, b.x * sin + b.z * cos], (i * n + v) * 2);
    }
    for (let t = 0; t < turn.count; t++) index.push(i * n + turn.getX(t));
  });
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(pos, 3));
  g.setAttribute("normal", new BufferAttribute(normal, 3));
  g.setAttribute("local", new BufferAttribute(local, 3));
  g.setAttribute("size", new BufferAttribute(size, 3));
  g.setAttribute("middle", new BufferAttribute(middle, 2));
  g.setIndex(index);
  return g;
};

const cube = new BoxGeometry(1, 1, 1);

/** An arrow head, 1 high, that points along +x. */
const arrow = (() => {
  const s = new Shape();
  s.moveTo(0, 0.5);
  s.lineTo(0.28, 0.5);
  s.lineTo(0.62, 0);
  s.lineTo(0.28, -0.5);
  s.lineTo(0, -0.5);
  s.lineTo(0.34, 0);
  return new ShapeGeometry(s);
})();
const SIGNS = 4;

const STEEL = "#7d8792";
const PALE = "#b9c1c9";
const DARK = "#353c46";
const HULLS = ["#8d98a5", "#6f7b88", "#a9b2bb", "#56616d", "#7c838c", "#434c57", "#8a7f72"];
const PIPES = [STEEL, "#9a5a34", "#5d6b78", "#b3873f", PALE];

const WORDS = ["DECK 14", "DECK 27", "BAY 07", "BAY 31", "COOLANT", "NO STEP", "CREW 112", "LIFT 9", "FUEL LINE", "PORT 44", "SECTION C", "SECTION F", "AIR 3", "HOT", "KEEP CLEAR", "DOCK 18", "GRID 502", "PUMP 6", "CAUTION", "SHAFT 21", "MESS HALL", "STORES", "RELAY 88", "VENT", "WARD 5", "SIGNALS", "TOOLS", "NORTH 7", "HATCH 60", "TURBINE 2", "WATCH", "LOCK 12"];
/** The lamps and windows of the giant ship. */
export const shipGlow = (): Glow => ({ line: "#7fdcff", street: "#5fc4ee", accent: "#8f4630", panes: ["#ffb35c", "#ffd9a0", "#a8e4ff"], signs: signs(WORDS, ["#f0a040", "#9fb4c4", "#7fd4f4"]) });

/** Trams in the groove in the middle of the floor: how many trains there are around the player, their cars, and how far apart they go. */
const TRAINS = 14;
const CARS = 4;
const HEADWAY = 230;

interface Leaves {
  door: Door;
  meshes: [Mesh, Mesh];
  lamps: InstancedMesh;
}

/** The trench in the skin of the giant ship. */
export class HullTerrain extends Terrain {
  private doors = new Map<number, Leaves>();
  private traffic: Points;
  private trams: InstancedMesh;
  private next: { k: number; meshes: InstancedMesh[][] } = { k: -1, meshes: [] };
  private signMaterial = new MeshBasicMaterial({ color: new Color(3.4, 1.35, 0.2), side: DoubleSide });
  private lampMaterial = new MeshBasicMaterial();
  private static readonly IDLE = new Color(1.6, 0.8, 0.12);
  private static readonly ALARM = new Color(5.5, 0.35, 0.12);
  private static readonly OFF = new Color(0.12, 0.02, 0.02);

  constructor(
    world: Terrain["world"],
    skin: MeshLambertMaterial,
    private block: MeshLambertMaterial,
    private leaf: MeshLambertMaterial,
    private works: MeshLambertMaterial,
    lanes: ShaderMaterial,
    private fits: MeshLambertMaterial,
  ) {
    super(world, skin);
    // Four lanes, two on each side, one coming and one going.
    const COUNT = 90;
    const rand = rng(hash(world.seed, 97));
    const pos = new Float32Array(COUNT * 3);
    const way = new Float32Array(COUNT * 4);
    for (let i = 0; i < COUNT; i++) {
      const lane = i % 4;
      const side = lane < 2 ? -1 : 1;
      const back = lane % 2;
      pos.set([side * (back ? 330 : 520) + (rand() - 0.5) * 30, DECK + (back ? 150 : 230) + (rand() - 0.5) * 26, 0], i * 3);
      way.set([(back ? 1 : -1) * (70 + rand() * 25), rand() * 3200, 2 + rand() * 3, rand()], i * 4);
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(pos, 3));
    g.setAttribute("way", new BufferAttribute(way, 4));
    this.traffic = new Points(g, lanes);
    this.traffic.frustumCulled = false;
    this.traffic.visible = !world.course.sealed;
    this.group.add(this.traffic);
    const cars: Brick[] = Array.from({ length: TRAINS * CARS * 2 }, (_, i) => {
      const lamp = i >= TRAINS * CARS;
      return { x: 0, y: -1e4, z: 0, hx: lamp ? 0.95 : 1.15, hy: lamp ? 0.12 : 1, hz: lamp ? 0.06 : 5.6, yaw: 0, kind: lamp ? KIND.lamp : KIND.offices, tone: lamp ? (i % CARS ? 2 : 1) : 0.4, taper: 0 };
    });
    // All as large as they are: none is left out, and they stay in the order they came in.
    this.trams = bricksMesh(cars, fits, (b, out) => void out.set(b.kind === KIND.lamp ? "#111111" : "#b8bec4"));
    this.trams.userData = {};
    this.trams.frustumCulled = false;
    this.group.add(this.trams);
  }

  /** Two lines of trams, one coming and one going. */
  private run(time: number, d: number): void {
    const { trench } = this;
    const m = new Matrix4();
    const q = new Quaternion();
    const [p, s, up] = [new Vector3(), new Vector3(), new Vector3(0, 1, 0)];
    for (let t = 0; t < TRAINS; t++) {
      const way = t % 2 ? 1 : -1;
      const span = (TRAINS / 2) * HEADWAY;
      const at = way * time * 38 + Math.floor(t / 2) * HEADWAY + way * 40;
      const head = at - Math.floor((at - d + 260) / span) * span;
      for (let c = 0; c < CARS; c++) {
        const e = head - way * c * 11.8;
        const off = way * 2.3;
        const gone = e < 20 || e > trench.length - 260;
        const x = trench.line(e, off);
        q.setFromAxisAngle(up, -Math.atan((trench.line(e + 5, off) - trench.line(e - 5, off)) / 10));
        const i = t * CARS + c;
        this.trams.setMatrixAt(i, m.compose(p.set(x, gone ? -1e4 : -1.96, -e), q, s.set(1.15, 1, 5.6)));
        // White lights on the front of the first car, red ones on the back of the last.
        const end = c === 0 ? 1 : c === CARS - 1 ? -1 : 0;
        const f = e + way * end * 5.65;
        this.trams.setMatrixAt(TRAINS * CARS + i, m.compose(p.set(trench.line(f, off), gone || !end ? -1e4 : -2.3, -f), q, s.set(0.95, 0.12, 0.06)));
      }
    }
    this.trams.instanceMatrix.needsUpdate = true;
  }

  override dispose(): void {
    super.dispose();
    this.traffic.geometry.dispose();
    this.forgetNext();
    this.trams.geometry.dispose();
    this.trams.dispose();
  }

  protected override trace(k: number, g: BufferGeometry): void {
    const { course } = this.world;
    const { cols } = course;
    const trace = new Float32Array((ROWS + 1) * cols * 2);
    for (let r = 0; r <= ROWS; r++) {
      const { x } = course.row(k * ROWS + r);
      const mid = course.centre((k * ROWS + r) * ROW);
      for (let c = 0; c < cols; c++) trace[(r * cols + c) * 2] = RIVER + x[c]! - mid;
    }
    g.setAttribute("trace", new BufferAttribute(trace, 2));
  }

  private get trench(): Trench {
    return this.world.course as Trench;
  }

  protected stretch(k: number): Object3D {
    const { trench } = this;
    const z0 = -k * SEGMENT;
    const group = new Group();
    group.position.z = z0;
    const { boxes, door } = this.world.partsIn(k);
    const solid = (list: Box[], material: MeshLambertMaterial): Mesh => {
      const mesh = new Mesh(boxesGeometry(list, z0), material);
      mesh.castShadow = mesh.receiveShadow = true;
      group.add(mesh);
      return mesh;
    };
    if (boxes.length && k >= 0) solid(boxes, this.block);
    if (k < 0) {
      const works = new Works();
      this.posts(works, k);
      if (!works.empty) group.add(works.mesh(this.works));
    }
    for (const o of this.tubes(k, z0)) group.add(o);

    // Arrows on the outer wall of every turn.
    const bends = trench.bendsBetween(k * SEGMENT, (k + 1) * SEGMENT);
    if (bends.length) {
      const signs = new InstancedMesh(arrow, this.signMaterial, bends.length * SIGNS);
      const m = new Matrix4();
      const q = new Quaternion();
      const up = new Vector3(0, 1, 0);
      bends.forEach((b, i) => {
        const off = -Math.sign(b.after - b.before) * (trench.halfWidth(b.d) + 5.4);
        const from = trench.turnsAt(b, off);
        q.setFromAxisAngle(up, Math.atan2(1, b.after));
        const step = 15 / Math.hypot(1, b.after);
        for (let n = 0; n < SIGNS; n++) {
          const d = from + step * (n + 0.5);
          signs.setMatrixAt(i * SIGNS + n, m.compose(new Vector3(trench.line(d, off), 40, -d - z0), q, new Vector3(15, 15, 1)));
        }
      });
      group.add(signs);
    }

    if (door) {
      const meshes = door.leaves.map((l) => {
        const mesh = solid([{ ...l, x: 0, y: 0, z: 0 }], this.leaf);
        mesh.geometry.translate(0, 0, z0);
        return mesh;
      }) as [Mesh, Mesh];
      // Lamps all around the opening.
      const spots: Vector3[] = [];
      const w = trench.halfWidth(door.d) - 1;
      const top = DECK - 14;
      for (let i = 0; i < 9; i++) for (const s of [-1, 1]) spots.push(new Vector3(door.x + s * (w + 1.6), 5 + i * 8, -door.d - z0 + 9.2));
      for (let i = -4; i <= 4; i++) spots.push(new Vector3(door.x + i * 7.6, top + 1.8, -door.d - z0 + 9.2));
      // Big ones on top, to be seen from afar.
      for (let i = -3; i <= 3; i++) spots.push(new Vector3(door.x + i * 22, DECK + 27, -door.d - z0 + 9.4));
      const lamps = new InstancedMesh(cube, this.lampMaterial, spots.length);
      const m = new Matrix4();
      spots.forEach((p, i) => {
        const big = i >= spots.length - 7;
        lamps.setMatrixAt(i, m.makeScale(big ? 9 : 1.5, big ? 2.4 : 3, 0.8).setPosition(p));
        lamps.setColorAt(i, HullTerrain.IDLE);
      });
      group.add(lamps);
      this.doors.set(k, { door, meshes, lamps });
    }
    return group;
  }

  override animate(time: number, d: number): void {
    this.run(time, d);
    for (const [k, { door, meshes, lamps }] of this.doors) {
      if (!lamps.parent?.parent) {
        this.doors.delete(k);
        continue;
      }
      door.leaves.forEach((l, i) => meshes[i]!.position.set(l.x, l.y, -door.d + k * SEGMENT));
      const color = !door.closing ? HullTerrain.IDLE : door.shut || time % 0.44 < 0.24 ? HullTerrain.ALARM : HullTerrain.OFF;
      for (let i = 0; i < lamps.count; i++) lamps.setColorAt(i, color);
      lamps.instanceColor!.needsUpdate = true;
    }
  }

  /** What only a closed way has: arches that carry the roof, thick pipes under it, and cables that hang from one arch to the next. */
  private roof(works: Works, k: number, rand: () => number, along: (d: number, off: number, y: number, long: number, step?: number) => [number, number, number][]): void {
    const { trench } = this;
    const from = k * LENGTH;
    const mid = (trench.cols - 1) / 2;
    const narrow = (d: number): boolean => trench.rim(d) < DECK + 1;
    for (let d = Math.ceil((from - RINGS / 2) / RINGS) * RINGS + RINGS / 2; d < from + LENGTH; d += RINGS) {
      const { x, y } = trench.row(Math.round(d / ROW));
      const cx = trench.centre(d);
      // From the upper ledge on one side over to that on the other. In a turn the row lies at a slant: no matter.
      const arch: [number, number, number][] = [];
      for (let c = mid - 9; c >= 0; c--) arch.push([cx + (x[c]! - cx) * 0.985, y[c]! - (c < mid - 11 ? 0.7 : 0), from - d]);
      for (let c = trench.cols - 2; c >= mid + 9; c--) arch.push([cx + (x[c]! - cx) * 0.985, y[c]! - (c > mid + 11 ? 0.7 : 0), from - d]);
      if (arch.some(([px, py]) => this.inTunnel(px, py, -d, 4))) continue;
      const thick = narrow(d) ? 1 : 2.6;
      works.pipe(arch, thick, DARK, 4);
      if (!narrow(d) || !narrow(d + RINGS)) continue;
      for (const off of [-9, 7]) {
        const sag: [number, number, number][] = [];
        for (let i = 0; i <= 6; i++) sag.push([trench.line(d + (i / 6) * RINGS, off), DECK - 0.6 - 3.4 * (1 - (i / 3 - 1) ** 2), from - d - (i / 6) * RINGS]);
        works.pipe(sag, 0.16, "#22272c", 4);
      }
    }
    if (!narrow(from) || !narrow(from + LENGTH)) return;
    for (const [off, r, paint] of [[-0.56, 1.5, "#8b5a34"], [-0.42, 0.7, STEEL], [0.5, 1.1, "#5d6b78"], [0.62, 1.1, "#5d6b78"], [0.28, 0.5, "#b3873f"]] as const) {
      const w = trench.halfWidth(from + LENGTH / 2);
      const line = along(from, off * w, DECK - 3 - r, LENGTH);
      if (line.length < 4) continue;
      works.pipe(line, r, paint, 8);
      for (let n = Math.floor(rand() * 3); n < line.length; n += 5) {
        const [x, y, z] = line[n]!;
        works.pipe([[x, y, z - 0.35], [x, y, z + 0.35]], r * 1.22, STEEL, 8);
        if (r > 1 && rand() < 0.35) works.box(x, y - r - 0.3, z, 0.3, 0.22, 0.3, rand() < 0.5 ? "#7dff9a" : "#ffb35c", 3, rand() < 0.5 ? 0.1 + rand() * 0.9 : 0);
      }
    }
  }

  /** The machines and houses on the walls, the floor and the skin. */
  private fitted(k: number): Object3D[] {
    const known = this.next.k === k ? this.next.meshes : [];
    this.next = { k: -1, meshes: [] };
    return [0, 1].flatMap((i) => known[i] ?? this.blocks(k, i));
  }

  /** The blocks of the next piece, made one step per frame before they are needed. */
  protected override prepare(k: number): void {
    const { next } = this;
    if (next.k !== k) {
      this.forgetNext();
      this.next = { k, meshes: [] };
      this.world.fittings(k);
    } else if (next.meshes.length < 2) next.meshes.push(this.blocks(k, next.meshes.length));
  }

  private forgetNext(): void {
    for (const m of this.next.meshes.flat()) {
      m.dispose();
      m.geometry.dispose();
    }
    this.next = { k: -1, meshes: [] };
  }

  /** What can be hit (0), or what cannot (1). */
  private blocks(k: number, i: number): InstancedMesh[] {
    const f = this.world.fittings(k);
    const list = i ? f.small : f.solid;
    if (!list.length) return [];
    const z0 = -k * LENGTH;
    const ink = (b: Brick, out: Color): void => {
      if (b.kind === KIND.cargo) out.set(PIPES[Math.floor(b.tone * 4.99)]!);
      else if (b.kind === KIND.plain) out.setScalar(0.04 + b.tone * 0.3);
      else out.set(HULLS[Math.floor(b.tone * (HULLS.length - 0.01))]!);
    };
    // Only what is large throws shadows.
    const mesh = bricksMesh(list, this.fits, ink, z0);
    mesh.castShadow = !i;
    mesh.receiveShadow = true;
    return [mesh];
  }

  protected override thin(piece: Group, away: number): void {
    for (const m of piece.children) if (m.userData.all) (m as InstancedMesh).count = Math.ceil(m.userData.all * Math.min(1, 1.6 / (1 + away)));
  }

  protected detail(k: number): Object3D[] {
    // Before the bow there is nothing to fix anything to.
    if (k < 0) return [];
    const { trench } = this;
    const { sealed } = trench;
    const rand = rng(hash(this.world.seed, k, 91));
    const from = k * LENGTH;
    const m = new Matrix4();
    const q = new Quaternion();
    const up = new Vector3(0, 1, 0);
    const p = new Vector3();
    const s = new Vector3();
    const COUNT = 210;
    const small = new InstancedMesh(cube, this.material, COUNT);
    let n = 0;
    /** A box `off` metres to the side of the middle, turned the way the trench runs there. Not in the middle of a turn. */
    const put = (d: number, off: number, y: number, wide: number, high: number, long: number): void => {
      if (n >= COUNT) return;
      const reach = Math.max(6, long / 2 + 2);
      const a = trench.line(d - reach, off);
      const x = trench.line(d, off);
      const b = trench.line(d + reach, off);
      if (Math.abs(a + b - 2 * x) > 0.5 || this.inTunnel(x, y, -d, Math.max(wide, high, long) / 2)) return;
      q.setFromAxisAngle(up, -Math.atan((b - a) / (2 * reach)));
      small.setMatrixAt(n++, m.compose(p.set(x, y, -(d - from)), q, s.set(wide, high, long)));
    };
    const works = new Works();
    /** Points along a line `off` metres from the middle, turns included, while nothing is cut open there. */
    const along = (d: number, off: number, y: number, long: number, step = 6): [number, number, number][] => {
      const line: [number, number, number][] = [];
      for (let e = d; e <= Math.min(d + long, from + LENGTH); e += step) {
        const x = trench.line(e, off);
        if (this.inTunnel(x, y, -e, 3)) break;
        line.push([x, y, -(e - from)]);
      }
      return line;
    };
    const pipes = (d: number, side: number, out: number, y: number, long: number, many: number): void => {
      const w = trench.halfWidth(d);
      for (let i = 0; i < many; i++) {
        const r = 0.28 + rand() * 0.34;
        const line = along(d + i * 3, side * (w + out - r), y + i * 1.35, long - i * 5);
        if (line.length < 3) return;
        const [a, b] = [line[0]!, line.at(-1)!];
        const paint = PIPES[Math.floor(rand() * PIPES.length)]!;
        // Both ends go into the wall.
        works.pipe([[a[0] + side * 2.6, a[1], a[2]], ...line, [b[0] + side * 2.6, b[1], b[2]]], r, paint, 6);
        for (let n = 1; n < line.length; n += 3) {
          const [x, h, z] = line[n]!;
          works.pipe([[x, h, z - 0.2], [x, h, z + 0.2]], r * 1.45, STEEL, 6);
        }
      }
    };
    /** A railing along the edge of a ledge, with a lamp now and then. */
    const railing = (d: number, side: number, tier: 0 | 1): void => {
      const w = trench.halfWidth(d);
      const line = along(d, side * (w + (tier ? 7.6 : 1.7)), LEDGES[tier] + 1.25, 48 + rand() * 60);
      if (line.length < 3) return;
      works.pipe(line, 0.07, STEEL, 3);
      works.pipe(line.map(([x, y, z]) => [x, y - 0.55, z] as const), 0.05, STEEL, 3);
      line.forEach(([x, y, z], i) => {
        works.box(x, y - 0.6, z, 0.08, 0.7, 0.08, STEEL);
        if (i % 4 === 1) works.box(x, y + 0.2, z, 0.17, 0.13, 0.17, "#bfe6ff", 2.4);
      });
    };
    /** What stands on the skin outside, beyond where anybody can fly: masts, bowls, domes, cranes. */
    const outside = (x: number, ground: number, d: number): void => {
      works.at(x, ground, -(d - from), rand() * 6.3, () => {
        const roll = rand();
        if (roll < 0.3) {
          const h = 16 + rand() * 26;
          works.pipe([[0, 0, 0], [0, h * 0.5, 0], [0, h, 0]], [0.9, 0.5, 0.16], STEEL, 5);
          for (let i = 1; i < 5; i++) works.box(0, (h * i) / 5, 0, 2.8 - i * 0.45, 0.13, 0.13, PALE);
          works.box(0, h + 0.3, 0, 0.45, 0.45, 0.45, "#ff3a20", 6, 0.1 + rand() * 0.9);
        } else if (roll < 0.58) {
          const r = 4 + rand() * 7;
          works.pipe([[0, -1, 0], [0, r * 0.7, 0]], [r * 0.36, r * 0.2], DARK, 7);
          works.dish(0, r * 0.95, 0, r, [0.75, 0.8, 0.1], PALE);
        } else if (roll < 0.8) {
          const r = 5 + rand() * 8;
          works.pipe([0, 0.35, 0.66, 0.9, 1].map((t) => [0, r * t * 0.85, 0] as const), [1, 0.96, 0.78, 0.46, 0.08].map((t) => t * r), PALE, 11);
          works.pipe([[0, -1, 0], [0, 1.2, 0]], r * 1.12, DARK, 11);
          for (let i = 0; i < 4; i++) works.box(Math.cos(i * 1.57) * r * 1.13, 0.7, Math.sin(i * 1.57) * r * 1.13, 0.3, 0.22, 0.3, "#ffb35c", 3);
        } else {
          const h = 14 + rand() * 12;
          works.box(0, h / 2, 0, 1.2, h / 2, 1.2, "#a9702c", 0, 0, 0.7);
          works.box(5, h, 0, 13, 0.8, 0.9, "#c98a34");
          works.box(-6.5, h - 0.4, 0, 1.7, 1.5, 1.4, DARK);
          works.pipe([[15, h - 0.8, 0], [15, h * 0.45, 0]], 0.1, STEEL, 3);
          works.box(17.6, h + 0.9, 0, 0.35, 0.35, 0.35, "#ff3a20", 6, 0.1 + rand() * 0.9);
        }
      });
    };
    for (const { x, y, d } of this.world.fittings(k).plots) if (!this.inTunnel(x, y, -d, 20)) outside(x, y, d);
    for (const side of [-1, 1]) {
      for (let i = 0; i < 2; i++) railing(from + rand() * (LENGTH - 60), side, i ? 1 : 0);
      for (let d = from; d < from + LENGTH; d += ROW * 5) {
        const w = trench.halfWidth(d);
        // Ribs between the bays, on all three floors of the wall.
        put(d, side * (w + 0.9), 14, 2.2, 23, 1.8);
        put(d, side * (w + 7), 40, 2, 27, 1.8);
        if (!sealed) put(d, side * (w + 12.2), 69, 1.8, 28, 1.8);
      }
      for (let i = 0; i < 34; i++) {
        const d = from + rand() * LENGTH;
        const roll = rand();
        if (roll < 0.28) {
          // Pipes along the wall, two or three together, held by clamps.
          const tier = rand() < 0.6 ? 0 : 1;
          pipes(d, side, tier ? 7.3 : 0.7, tier ? 30 + rand() * 17 : 6 + rand() * 15, 20 + rand() * 60, 1 + Math.floor(rand() * 3));
        }
      }
    }
    for (let i = 0; i < 9; i++) put(from + rand() * LENGTH, 0, -0.6, 10.5, 0.7, 0.9 + rand() * 1.6);
    small.count = n;
    small.receiveShadow = true;

    if (sealed) {
      this.roof(works, k, rand, along);
      small.computeBoundingSphere();
      return [small, ...this.fitted(k), ...(works.empty ? [] : [works.mesh(this.works)])];
    }

    small.computeBoundingSphere();
    const out: Object3D[] = [small, ...this.fitted(k)];
    if (!works.empty) out.push(works.mesh(this.works));
    return out;
  }
}


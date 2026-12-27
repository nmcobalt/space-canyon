import { BufferAttribute, BufferGeometry, MeshLambertMaterial, Vector3, Vector4 } from "three";
import type { Ground } from "../core/canyon";
import { hash01 } from "../core/noise";
import type { Rock } from "../core/obstacles";
import { BEAM_GLSL, beam } from "./beams";
import { DETAIL_GLSL } from "./detail";
import { MIRROR_GLSL, mirror } from "./mirror";
import { NOISE_GLSL, SKY_GLSL, type LookUniforms } from "./planet";
import { HAZE, WORLD_VERTEX } from "./terrain";

/**
 * What `trace` says about water: this much more than how far beside its middle a point is, with the banks at 1 to either
 * side. 0 is what no mesh has given one.
 */
export const RIVER = 1000;

/** Water that moves: what it lets through, what it mirrors, foam. Reads vWp, writes albedo, shine and glint. */
const WATER_GLSL = /* glsl */ `
${MIRROR_GLSL}float swell(vec2 p, float t) { return vnoise(vec3(p, t)) + 0.5 * vnoise(vec3(p * 2.3 + 7.0, t * 1.7)); }
// 'edge' is 1 at the bank and 0 far from it, 'run' metres a second, 'size' that of its waves, 'low' what lies under it.
void water(float edge, float run, float size, vec3 low, vec3 wall, float px, out vec3 albedo, out vec3 shine, out float glint) {
  vec2 p = (vWp.xz + vec2(0.0, uTime * run)) / size;
  float t = uTime * 0.7, at = swell(p, t), e = 0.14;
  float calm = smoothstep(1.6, 0.15, px / size);
  vec2 g = vec2(swell(p + vec2(e, 0.0), t) - at, swell(p + vec2(0.0, e), t) - at) / e * 0.11 * mix(0.3, 1.0, calm);
  vec3 n = normalize(vec3(-g.x, 1.0, -g.y)), eye = normalize(vWp - cameraPosition), r = reflect(eye, n);
  r.y = abs(r.y) + 0.01;
  float clear = pow(max(1.0 - max(dot(-eye, n), 0.0), 0.0), 3.2) * 0.84 + 0.1;
  // It mirrors the walls, and above them the sky.
  float to = 48.0 / max(abs(r.x), 0.02);
  vec3 sky = skyColor(normalize(r));
  vec3 mirror = mirrored(normalize(r), 0.006 + 0.03 * (1.0 - calm), mix(wall * (0.25 + 0.6 * uHorizon), sky, max(smoothstep(90.0, 170.0, r.y * to), 1.0 - exp(-to / 420.0))));
  float streak = vnoise(vec3(p.x * 2.6, p.y * 0.9, 3.0)) * 0.6 + vnoise(vec3(p * 5.0, t)) * 0.4;
  float foam = 0.75 * smoothstep(0.66, 0.86, streak * 0.9 + 0.36 * smoothstep(0.7, 1.0, edge)) * smoothstep(0.6, 0.97, edge) + 0.4 * smoothstep(0.74, 0.86, streak) * min(run, 1.0);
  foam *= mix(0.4, 1.0, calm);
  albedo = mix(mix(uWater, low * 0.5, smoothstep(0.55, 1.0, edge) * 0.7) * (0.8 + 0.4 * at), vec3(0.62, 0.66, 0.64), foam);
  shine = mirror * clear * (1.0 - foam);
  glint = pow(max(dot(normalize(r), uSun), 0.0), 260.0) * 7.0 * (1.0 - foam);
}
// Clear water that runs over stones. 'side' goes from -1 at one bank to 1 at the other, 'open' is how much of the sky it can mirror.
void stream(float side, float run, vec3 bed, vec3 wall, float open, float px, out vec3 albedo, out vec3 shine, out float glint) {
  float edge = min(abs(side), 1.0);
  vec2 s = vec2(side * 6.2, vWp.z);
  // It lies deep and still here, and runs white over a shallow there.
  float riffle = smoothstep(0.46, 0.68, vnoise(vec3(vWp.z / 34.0, 4.0, 1.0)) * 0.75 + vnoise(vec3(s / vec2(5.0, 13.0), 2.0)) * 0.25);
  float deep = 1.9 * (1.0 - edge * edge) * (0.55 + 0.9 * vnoise(vec3(s / vec2(4.0, 11.0), 9.0))) * (1.0 - 0.72 * riffle);
  // Faster in the middle than at the banks. What it carries would be torn longer and longer, so it is laid out anew again and again, one half while the other is seen.
  float pace = run * (1.1 - 0.7 * edge * edge) * (0.65 + 0.7 * riffle);
  vec2 g = vec2(0.0);
  float lost = 0.0, froth = 0.0, all = 0.0, foot = px / sqrt(max(normalize(cameraPosition - vWp).y, 0.05));
  for (int k = 0; k < 2; k++) {
    float at = fract(uTime / 1.7 + 0.5 * float(k)), part = 1.0 - abs(2.0 * at - 1.0);
    vec2 q = s + vec2(float(k) * 17.3, pace * (at - 0.5) * 1.7);
    float size = 2.3;
    for (int i = 0; i < 3; i++) {
      float there = smoothstep(size * 0.5, size * 0.12, foot);
      if (there > 0.0) g += vslope(vec3(q / vec2(size, size * 1.7), uTime * 0.6 + float(i) * 5.0)).yz * vec2(1.0, 0.6) * there * part;
      size *= 0.38;
    }
    if (riffle > 0.0 || edge > 0.7) froth += part * (vnoise(vec3(q / vec2(0.55, 1.5), 3.0)) * 0.55 + mix(0.5, vnoise(vec3(q / vec2(0.17, 0.4), 6.0)), smoothstep(0.16, 0.05, foot)) * 0.45 + (mix(0.5, vnoise(vec3(q / vec2(0.06, 0.11), 8.0)), smoothstep(0.06, 0.02, foot)) - 0.5) * 0.3);
    all += part * part;
  }
  // Where it is deep it lies nearly smooth, or it would tear apart all that it mirrors.
  float rippled = 0.014 + 0.15 * riffle;
  g *= rippled / sqrt(all);
  lost = rippled * smoothstep(0.03, 1.2, foot);
  vec3 n = normalize(vec3(-g.x, 1.0, -g.y)), eye = normalize(vWp - cameraPosition), r = reflect(eye, n);
  r.y = abs(r.y) + 0.01 + lost;
  float rough = 0.0012 + lost * lost, c = max(dot(-eye, n), 0.02);
  // More than real water does from straight above, so that it can be seen from a cockpit.
  float clear = (0.14 + 0.82 * pow(1.0 - c, 2.6)) / (1.0 + 4.0 * lost);
  // It mirrors the walls, and above them the sky.
  float to = 48.0 / max(abs(r.x), 0.02);
  vec3 mirror = mix(wall * (0.22 + 0.5 * uHorizon), skyColor(normalize(r)), open * max(smoothstep(90.0, 170.0, r.y * to), 1.0 - exp(-to / 420.0)));
  mirror = mirrored(normalize(r), 0.5 * lost + 0.003 + 0.03 * riffle, mirror);
  // Down to the bed, bent on the way in: stones of many sizes, and the light that the ripples gather on them.
  vec3 down = refract(eye, n, 0.75);
  float path = deep / max(-down.y, 0.35);
  vec2 low = vWp.xz + down.xz * path;
  vec2 cell = chips(low / 0.9, 21.0) * smoothstep(0.5, 0.12, foot), small = chips(low / 0.34, 23.0) * smoothstep(0.2, 0.05, foot);
  vec3 stones = bed * (0.62 + 0.3 * vnoise(vec3(low / 1.9, 5.0)) + 0.34 * (cell.x + cell.y) + 0.2 * (small.x - small.y));
  float web = 1.0 - abs(vnoise(vec3(low * 1.5 + g * 3.0, uTime * 0.9)) * 2.0 - 1.0);
  stones *= 1.0 + 0.9 * pow(web, 7.0) * smoothstep(0.05, 0.4, deep) * smoothstep(0.35, 0.1, foot);
  vec3 through = exp(-(path + deep) * vec3(1.05, 0.44, 0.40));
  vec3 body = uWater * vec3(0.62, 0.72, 0.32) + bed * vec3(0.02, 0.06, 0.04);
  float foam = smoothstep(0.60, 0.80, froth + 0.20 * riffle - 0.09) * smoothstep(0.15, 0.8, riffle) * 0.85;
  foam = max(foam, 0.5 * smoothstep(0.6, 0.78, froth) * smoothstep(0.86, 0.95, edge) * smoothstep(1.0, 0.97, edge));
  // Too far away for threads: only how white it is.
  foam = mix(foam, 0.2 * riffle, smoothstep(0.35, 1.1, foot));
  albedo = mix((stones * through + body * (1.0 - through)) * (1.0 - clear), vec3(0.62, 0.65, 0.64), foam);
  // At the very edge there is hardly any water.
  float skin = smoothstep(0.0, 0.12, deep);
  shine = mirror * clear * (1.0 - foam) * skin;
  vec3 mid = normalize(uSun - eye);
  float h = max(dot(mid, n), 0.05), t = (1.0 - h * h) / (h * h);
  glint = min((0.02 + 0.98 * pow(1.0 - max(dot(uSun, mid), 0.0), 5.0)) * exp(-t / (2.0 * rough)) / (6.2832 * rough * h * h * h * h) / (4.0 * max(c, 0.12)), 5.0) * (1.0 - foam) * skin;
}
`;

/** The layers, beds and blocks of red rock, and sand with a river in it. */
const DESERT_GLSL = /* glsl */ `
  float warp = vnoise(vWp * vec3(0.012, 0.02, 0.012)) * 26.0 + vnoise(vWp * vec3(0.06, 0.1, 0.06)) * 5.0;
  float high = vWp.y + warp;
  float layer = high / 17.0;
  float li = floor(layer), lf = layer - li;
  vec3 rockA = uStrata[int(hash31(vec3(li, 3.0, 7.0)) * 4.999)], rockB = uStrata[int(hash31(vec3(li + 1.0, 3.0, 7.0)) * 4.999)];
  rock = mix(rockA, rockB, smoothstep(0.9, 1.0, lf));
  float seam = 0.0;
  if (steep > 0.01) {
    // Beds: four or five to a layer, some thick and some thin.
    float n = 4.0 + floor(hash31(vec3(li, 5.0, 1.0)) * 3.0);
    float bf = lf * n + 0.35 * sin(lf * 6.283 + li);
    float bed = floor(bf);
    bf -= bed;
    float tall = 17.0 / n;
    float id = li * 9.0 + bed;
    float soft = hash31(vec3(id, 2.0, 9.0));
    rock *= mix(1.0, 0.74 + 0.46 * soft, mix(0.45, 1.0, smoothstep(2.2, 0.5, px)));
    // Along the wall, whichever way this face looks. It is the same for the whole face, so nothing breaks within one.
    bool side = abs(gn.x) > abs(gn.z) * 1.0371;
    float along = side ? vWp.z : vWp.x;
    if (fine > 0.0) {
      float wide = mix(2.4, 7.5, hash31(vec3(id, 8.0, 4.0)));
      vec2 q = vec2(along / wide + hash31(vec3(id, 6.0, 6.0)) * 40.0, bf);
      vec2 g = chips(vec2(q.x * 1.6, bf + id * 7.0), 3.0) * vec2(1.0, 0.8);
      g += chips(vec2(along * 0.9 + 0.5 * high, high * 1.1), 5.0) * 0.45 * smoothstep(0.2, 0.05, px);
      // Cracks from top to bottom between some of the blocks, and the seam under every bed.
      float block = floor(q.x + 0.5);
      float gap = abs(q.x + 0.5 - block - 0.5);
      float crack = step(0.45, hash31(vec3(block, id, 12.0))) * (1.0 - smoothstep(0.05, 0.05 + px, abs(fract(q.x + 0.5) - 0.0) * wide + 0.12 * vnoise(vec3(along, high * 1.7, 2.0))));
      float under = min(bf, 1.0 - bf) * tall;
      // A seam is open here and closed there.
      float open = smoothstep(0.3, 0.62, vnoise(vec3(along * 0.13, id * 3.7, 1.0)));
      seam = max(crack, open * (1.0 - smoothstep(0.03 + 0.09 * open, 0.03 + 0.09 * open + px, under)));
      rock *= 1.0 + (hash31(vec3(block, id, 21.0)) - 0.5) * 0.24 * fine;
      // What lies under a harder bed is in its shade.
      rock *= 1.0 - 0.34 * fine * smoothstep(0.62, 1.0, bf) * step(0.4, soft);
      rock *= 1.0 - 0.6 * seam * fine;
      g.y += (0.9 * smoothstep(0.75, 1.0, bf) - 0.7 * smoothstep(0.2, 0.0, bf)) * 0.8;
      lean = (side ? vec3(0.0, g.y, g.x) : vec3(g.x, g.y, 0.0)) * 0.62 * fine * steep;
    }
    // Dark varnish that water left, running down from the edges.
    float run = vnoise(vec3(along * 0.21, vWp.y * 0.016, 3.0)) * 0.65 + vnoise(vec3(along * 0.9, vWp.y * 0.03, 5.0)) * 0.35;
    rock *= 1.0 - 0.42 * smoothstep(0.52, 0.74, run) * smoothstep(0.5, 0.2, abs(gn.y));
  }
  ground = uSand * (0.86 + 0.28 * vnoise(vWp * vec3(0.05, 0.05, 0.2)));
  if (flatness > 0.0 && far < 1400.0) {
    vec2 f2 = vWp.xz;
    float side = vTrace.x - @RIVER@, bank = abs(side);
    // No bank is a clean line.
    if (bank < 3.0) bank += ((vnoise(vec3(f2 * 0.3, 6.0)) - 0.5) * 0.26 + (vnoise(vec3(f2 * 1.3, 7.0)) - 0.5) * 0.09 * fine) * smoothstep(0.0, 0.7, bank);
    vec3 stone = mix(uStrata[1], uStrata[2], 0.5) * 0.8;
    vec2 g = chips(f2 / 2.7 + 0.6 * vec2(f2.y, 0.0) / 2.7, 9.0) * 0.22;
    // Damp and dark beside the river.
    float damp = vTrace.x > 500.0 ? smoothstep(2.6, 1.15, bank + 0.7 * (vnoise(vec3(f2 * 0.16, 2.0)) - 0.5)) : 0.0;
    if (bank < 1.0) {
      vec3 seen;
      stream(sign(side) * bank, 6.5, stone, rock, 1.0, px, seen, shine, glint);
      ground = seen;
      sea = 1.0;
    } else {
      // Gravel that the river has thrown out.
      if (bank < 1.7 && vTrace.x > 500.0) {
        vec2 c1 = chips(f2 / 0.9, 21.0) * smoothstep(0.5, 0.12, px), c2 = chips(f2 / 0.34, 23.0) * smoothstep(0.2, 0.05, px);
        float bare = smoothstep(1.42, 1.08, bank + 0.5 * (vnoise(vec3(f2 * 0.55, 3.0)) - 0.5));
        ground = mix(ground, stone * (0.62 + 0.3 * vnoise(vec3(f2 / 1.9, 5.0)) + 0.34 * (c1.x + c1.y) + 0.2 * (c2.x - c2.y)) * mix(1.7, 1.0, damp), bare);
      }
      // Ripples that the wind left in the sand.
      float wind = vWp.z * 1.5 + vWp.x * 0.5 + 5.0 * vnoise(vec3(f2 * 0.09, 4.0));
      g.y += sin(wind) * 0.3 * smoothstep(0.35, 0.7, vnoise(vec3(f2 * 0.035, 8.0))) * (1.0 - damp) * smoothstep(0.24, 0.06, px);
      ground *= mix(vec3(1.0), vec3(0.5, 0.47, 0.42), damp);
      lean += vec3(g.x, 0.0, g.y) * fine * flatness;
    }
  }`;

/** Ice: blue and clear below, white above, broken into smooth faces. On the flat snow, and at the bottom the sea. */
const ICE_GLSL = /* glsl */ `
  if (steep > 0.01) {
    bool side = abs(gn.x) > abs(gn.z) * 1.0371;
    float along = side ? vWp.z : vWp.x;
    float deep = vWp.y + 26.0 * (vnoise(vWp * vec3(0.02, 0.03, 0.02)) - 0.5);
    rock = mix(mix(uStrata[0], uStrata[1], smoothstep(-6.0, 34.0, deep)), mix(uStrata[2], uStrata[4], smoothstep(70.0, 125.0, deep)), smoothstep(20.0, 92.0, deep));
    // The snow of every year is a line.
    float year = vnoise(vec3(along * 0.012, vWp.y * 0.75 + 3.0 * vnoise(vWp * 0.03), 2.0));
    rock *= 0.84 + 0.3 * year;
    rock = mix(rock, uStrata[3] * 0.7, 0.5 * smoothstep(0.76, 0.86, vnoise(vec3(along * 0.008, vWp.y * 0.16, 6.0))));
    // Faces as it broke, big ones and small ones.
    vec2 q = vec2(along, vWp.y);
    vec2 g = chips(vec2(q.x / 7.0, q.y / 13.0), 3.0) + 0.55 * chips(vec2(q.x / 2.6 + q.y * 0.12, q.y / 4.4), 5.0) * fine;
    g += 0.25 * chips(q / 0.9, 7.0) * smoothstep(0.2, 0.05, px);
    rock *= 1.0 + 0.22 * (g.x + g.y) * mix(0.5, 1.0, fine);
    // Cracks go down into the dark blue.
    float bend = along / 13.0 + 1.6 * vnoise(vec3(vWp.y * 0.05, along * 0.02, 9.0));
    float id = floor(bend);
    float crack = (1.0 - smoothstep(0.05, 0.07 + px, abs(fract(bend) - 0.5) * 13.0)) * step(0.45, hash31(vec3(id, 3.0, 1.0))) * smoothstep(0.35, 0.6, vnoise(vec3(vWp.y * 0.04, id, 4.0)));
    rock = mix(rock, uStrata[0] * 0.35, 0.8 * crack * fine);
    lean = (side ? vec3(0.0, g.y * 0.6, g.x) : vec3(g.x, g.y * 0.6, 0.0)) * 0.7 * steep;
    // Light that got in somewhere else comes out here, and smooth faces mirror the sky a little.
    shine += uStrata[1] * uStrata[2] * (0.05 + 0.13 * smoothstep(55.0, 0.0, deep)) * steep;
    vec3 eye = normalize(vWp - cameraPosition), n = normalize(gn + lean);
    shine += skyColor(normalize(reflect(eye, n) + vec3(0.0, 0.25, 0.0))) * (0.03 + 0.45 * pow(max(1.0 - abs(dot(eye, n)), 0.0), 4.0)) * steep * (1.0 - 0.6 * year);
    // Wet and worn where the sea reaches it.
    rock *= mix(0.45, 1.0, smoothstep(0.4, 3.2, vWp.y + 0.8 * vnoise(vec3(along * 0.4, uTime * 0.5, 1.0))));
  }
  ground = uSand * (0.9 + 0.16 * vnoise(vWp * vec3(0.05, 0.05, 0.12)));
  if (flatness > 0.0 && far < 1400.0) {
    float bank = abs(vTrace.x - @RIVER@);
    if (bank <= 1.002) {
      vec3 seaColor;
      water(smoothstep(0.8, 1.0, bank), 0.6, 5.5, uStrata[1], uStrata[1], px, seaColor, shine, glint);
      ground = seaColor;
      sea = 1.0;
    } else {
      // Drifts, all from one side, and a glitter in the snow.
      float wind = vWp.z * 0.9 + vWp.x * 1.3 + 6.0 * vnoise(vec3(vWp.xz * 0.07, 4.0));
      lean += vec3(0.75, 0.0, 0.55) * sin(wind) * 0.16 * smoothstep(0.3, 0.08, px) * flatness;
      glint = step(0.992, hash31(floor(vWp * 9.0))) * smoothstep(0.08, 0.03, px) * 1.6;
    }
  }`;

/** Bare dust that nothing has ever washed or blown away, with holes in it of every size. */
const MOON_GLSL = /* glsl */ `
  bool side = !(flatness > 0.5) && abs(gn.x) > abs(gn.z) * 1.0371;
  vec2 q = flatness > 0.5 ? vWp.xz : vec2(side ? vWp.z : vWp.x, vWp.y);
  float grain = vnoise(vWp * 0.035) * 0.55 + vnoise(vWp * 0.16) * 0.3 + vnoise(vWp * 0.7) * 0.15;
  rock = mix(uStrata[0], uStrata[2], smoothstep(0.25, 0.7, grain));
  if (steep > 0.01) {
    // Old lava, in thick flows that broke into blocks, showing where the dust has slid off.
    float bare = smoothstep(0.42, 0.62, vnoise(vWp * vec3(0.03, 0.05, 0.03) + 8.0)) * smoothstep(0.75, 0.45, gn.y);
    float flow = vWp.y / 11.0 + 0.7 * vnoise(vWp * vec3(0.02, 0.03, 0.02));
    float bf = fract(flow), id = floor(flow);
    vec2 b = vec2(q.x / (4.0 + 4.0 * hash31(vec3(id, 1.0, 1.0))) + id * 0.37, flow);
    float block = floor(b.x + 0.5);
    float level = 1.0 - smoothstep(0.08, 0.1 + px, min(bf, 1.0 - bf) * 11.0);
    float upright = step(0.4, hash31(vec3(block, id, 2.0))) * (1.0 - smoothstep(0.06, 0.07 + px, abs(b.x + 0.5 - block - 0.5) * 6.0));
    float seamed = bare * max(level, upright);
    rock *= mix(1.0, 0.66 + 0.3 * hash31(vec3(block, id, 5.0)), bare);
    rock *= 1.0 - 0.55 * seamed * fine;
    vec2 g = chips(q / vec2(3.4, 2.6), 3.0) * mix(0.3, 1.0, bare) + chips(q / 1.1, 5.0) * 0.4 * smoothstep(0.2, 0.05, px);
    lean = (side ? vec3(0.0, g.y, g.x) : vec3(g.x, g.y, 0.0)) * 0.55 * fine * steep;
  }
  ground = mix(uSand * 0.72, uSand * 1.12, smoothstep(0.25, 0.75, grain));
  if (flatness > 0.0 && far < 900.0) {
    // Holes too small for the mesh: three sizes, down to what a boot could cover.
    vec3 g = holes(vWp.xz / 11.0, 1.0) * smoothstep(1.4, 0.4, px) + holes(vWp.xz / 3.7, 2.0) * 0.8 * fine + holes(vWp.xz / 1.2, 3.0) * 0.6 * smoothstep(0.16, 0.04, px);
    vec2 c = chips(vWp.xz / 4.1, 9.0) * 0.18 * fine;
    lean += vec3(g.x + c.x, 0.0, g.y + c.y) * flatness * 0.8;
    // Fresh ones threw out brighter dust.
    ground *= 1.0 + 0.3 * g.z;
  }`;
const HOLES_GLSL = /* glsl */ `
// Craters on a grid of one metre: xy how the ground leans, z what is bright around them.
vec3 holes(vec2 p, float salt) {
  vec2 i = floor(p);
  vec3 all = vec3(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 c = i + vec2(x, y);
    float h = hash31(vec3(c, salt));
    if (h < 0.4) continue;
    vec2 off = p - c - 0.25 - 0.5 * vec2(fract(h * 57.0), fract(h * 131.0));
    float d = length(off), t = d / mix(0.1, 0.48, pow(fract(h * 311.0), 2.0));
    if (t > 1.6) continue;
    all.xy += off / (d + 1e-4) * (t < 1.0 ? -0.8 * smoothstep(0.25, 0.92, t) : 0.5 * smoothstep(1.6, 1.0, t));
    all.z += (t < 1.0 ? -0.5 : 0.8) * smoothstep(1.6, 1.0, t) * step(0.8, fract(h * 733.0));
  }
  return all;
}
`;
/** The most crystals that throw light at the same time. */
export const LIGHTS = 14;
/** Where the crystals near the ship are (w: how bright), and their colours. Shared by all that is made of cave rock. */
export const lights = { uLight: { value: Array.from({ length: LIGHTS }, () => new Vector4()) }, uTint: { value: Array.from({ length: LIGHTS }, () => new Vector3()) },
  /** The parts of a canyon that have a roof: from and to, twice. */
  uCover: { value: new Vector4() } };

const LIGHTS_GLSL = /* glsl */ `
${BEAM_GLSL}
uniform vec4 uLight[${LIGHTS}];
uniform vec3 uTint[${LIGHTS}];
// What the crystals and the headlights throw on a face that looks along 'n'.
vec3 lamps(vec3 n) {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < ${LIGHTS}; i++) {
    vec3 to = uLight[i].xyz - vWp;
    float q = dot(to, to);
    // A big bunch reaches farther.
    float w = uLight[i].w, reach = 60.0 + 10.0 * w;
    if (q > reach * reach || w <= 0.0) continue;
    float l = sqrt(q);
    sum += uTint[i] * w * (0.22 + 0.78 * max(dot(n, to / l), 0.0)) * smoothstep(reach, reach * 0.25, l) / (1.0 + q / 260.0);
  }
  return sum + headlight(n);
}
`;

/** Limestone that dripped and ran for a million years: curtains and ripples of it, wet, over older beds. */
const CAVE_GLSL = /* glsl */ `
  bool side = abs(gn.x) > abs(gn.z) * 1.0371;
  float along = side ? vWp.z : vWp.x;
  float bed = vWp.y / 7.5 + 1.6 * vnoise(vWp * vec3(0.02, 0.03, 0.02));
  float id = floor(bed), bf = fract(bed);
  vec3 old = mix(uStrata[0], uStrata[1], hash31(vec3(id, 4.0, 2.0)));
  old *= 1.0 - 0.45 * fine * (1.0 - smoothstep(0.02, 0.05 + px * 0.2, bf));
  // Where water ran, it left a pale skin, in folds from top to bottom.
  float ran = smoothstep(0.4, 0.62, vnoise(vec3(along * 0.035, vWp.y * 0.012, 7.0)) * 0.7 + vnoise(vWp * vec3(0.09, 0.03, 0.09)) * 0.3);
  if (gn.y < -0.25) ran = max(ran, 0.6);
  // Broad ones and narrow ones, none like the next.
  float broad = vnoise(vec3(along * 0.19 + 0.02 * vWp.y, vWp.y * 0.016, 3.0)), narrow = vnoise(vec3(along * 0.62, vWp.y * 0.03, 4.0));
  float fold = mix(abs(broad * 2.0 - 1.0), narrow, 0.4);
  vec3 skin = mix(uStrata[2], uStrata[4], vnoise(vec3(along * 0.25, vWp.y * 0.05, 5.0)));
  skin = mix(skin, uStrata[3], 0.55 * smoothstep(0.55, 0.8, narrow));
  skin *= 0.62 + 0.62 * smoothstep(0.0, 0.75, fold);
  // The rims that drops leave where they run over an edge.
  skin *= 1.0 - 0.28 * smoothstep(0.8, 0.95, fract(vWp.y / 3.6 + 2.2 * broad + narrow)) * smoothstep(0.5, 0.12, px);
  rock = mix(old, skin, ran);
  vec2 g = chips(vec2(along / 3.2, vWp.y / 2.4), 3.0) * mix(1.0, 0.55, ran) + vec2(narrow - 0.5, 0.0) * 1.3 * ran;
  lean = (side ? vec3(0.0, g.y, g.x) : vec3(g.x, g.y, 0.0)) * 0.7 * fine * steep;
  ground = mix(uSand, uStrata[2], 0.6 * smoothstep(0.45, 0.7, vnoise(vWp * 0.07))) * (0.8 + 0.3 * vnoise(vWp * 0.4));
  float wet = smoothstep(0.35, 0.7, vnoise(vWp * vec3(0.05, 0.02, 0.05) + 3.0));
  if (flatness > 0.0) {
    float side = vTrace.x - @RIVER@, bank = abs(side);
    if (bank < 3.0) bank += (vnoise(vec3(vWp.xz * 0.3, 6.0)) - 0.5) * 0.26 * smoothstep(0.0, 0.7, bank);
    vec2 f = chips(vWp.xz / 2.3, 9.0) * 0.3;
    if (bank < 1.0) {
      vec3 seen;
      stream(sign(side) * bank, 4.0, uSand, rock * 0.1, 0.0, px, seen, shine, glint);
      ground = seen;
      glint = 0.0;
      sea = 1.0;
      // Something lives in it that glows, most where the water is still.
      shine += vec3(0.03, 0.5, 0.42) * (0.1 + 0.6 * pow(vnoise(vec3(vWp.xz * 0.16 + vec2(0.0, uTime * 0.5), uTime * 0.2)), 2.0)) * smoothstep(1.0, 0.3, bank);
    } else {
      ground *= mix(1.0, 0.62, vTrace.x > 500.0 ? smoothstep(2.4, 1.1, bank) : 0.0);
      lean += vec3(f.x, 0.0, f.y) * fine * flatness;
    }
  }
  @CLOSE@
  vec3 face = normalize(gn + lean * (1.0 - 0.7 * sea));
  vec3 lit = lamps(face);
  // Outside there is a moon.
  if (vWp.z > 0.0) lit += vec3(0.42, 0.55, 0.85) * (0.12 + max(dot(face, vec3(-0.46, 0.62, 0.63)), 0.0)) * smoothstep(0.0, 70.0, vWp.z);
  #ifndef USE_INSTANCING
    shine += dazzle(mix(rock, ground, flatness) * lit);
  #else
    shine += rock * lit;
  #endif
  // Wet stone gives a hard little light back.
  vec3 eye = normalize(vWp - cameraPosition);
  shine += lit * wet * 0.16 * pow(max(1.0 - abs(dot(eye, face)), 0.0), 3.0);`;

/** How rough each kind of ground is from close by, how it is drawn out, and how much its colour changes with that. */
const GRAIN: Record<Ground, [rough: number, flat: number, stretch: string, tone: number]> = {
  desert: [0.52, 0.4, "0.75, 1.7, 0.75", 0.36],
  moon: [0.75, 0.6, "1.0, 1.0, 1.0", 0.36],
  ice: [0.34, 0.26, "0.9, 0.5, 0.9", 0.2],
  cave: [0.6, 0.5, "1.1, 0.6, 1.1", 0.36],
};

/** Texture from close by. There the edges between the triangles go as well: the light runs round them. */
const CLOSE = (ground: Ground): string => {
  const [rough, flat, stretch, tone] = GRAIN[ground];
  return /* glsl */ `
        if (px < 1.0) {
          float dry = 1.0 - sea;
          vec4 feel = touch(vWp, gn, mix(vec3(${stretch}), vec3(1.0), flatness), px);
          lean += feel.xyz * mix(${rough.toFixed(2)}, ${flat.toFixed(2)}, flatness) * dry;
          if (dot(vSoft, vSoft) > 0.1) lean += (normalize(vSoft) - gn) * 0.85 * near * dry;
          // In the shade there is no light that would show the bumps: there they have a light side and a dark one of their own.
          float relief = dot(feel.xyz, vec3(uSun.x, uSun.y * 1.4, uSun.z)) * ${(rough * 0.55).toFixed(2)};
          rock *= clamp(1.0 + ${tone.toFixed(2)} * feel.w + relief, 0.3, 1.8);
          ground *= clamp(1.0 + (${(tone * 0.8).toFixed(2)} * feel.w + relief) * dry, 0.3, 1.8);
        }`;
};

/** Under a roof: no sun, no sky, only what the crystals, the lamp on the nose and the ice itself give. */
const COVERED = (ground: Ground): string => /* glsl */ `
        if (vTrace.z > 0.003) {
          float dark = vTrace.z;
          vec3 bare = mix(rock, ground, flatness), face = normalize(gn + lean * (1.0 - 0.7 * sea));
          vec3 lit = lamps(face)${ground === "ice" ? " + vec3(0.1, 0.34, 0.52) * (0.35 + 1.1 * pow(vnoise(vWp * 0.028), 2.0)) * (0.55 + 0.45 * abs(face.y))" : ""};
          // In a tunnel it says a little more than 1: there not even the last bit of daylight is left.
          shade = max(1.0 - 0.86 * dark, 0.0);
          // What water mirrors is as dark as it should be already.
          shine = shine * mix(shade, 1.0, sea * uMirrorOn) + dazzle(bare * lit) * dark;
          glint *= max(1.0 - dark, 0.0);
        }`;

const GROUNDS: Record<Ground, [string, string]> = { cave: [WATER_GLSL, CAVE_GLSL.replace("@RIVER@", RIVER.toFixed(1)).replace("@CLOSE@", CLOSE("cave"))], desert: [WATER_GLSL, DESERT_GLSL.replace("@RIVER@", RIVER.toFixed(1))], ice: [WATER_GLSL, ICE_GLSL.replace("@RIVER@", RIVER.toFixed(1))], moon: [HOLES_GLSL, MOON_GLSL] };

/** What a canyon is made of, all from the shader, measured in metres in the world. */
export const rockMaterial = (look: LookUniforms, time: { value: number }, ground: Ground): MeshLambertMaterial => {
  const [tools, surface] = GROUNDS[ground];
  const m = new MeshLambertMaterial({ flatShading: true });
  m.customProgramCacheKey = () => `rock-${ground}`;
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, look, { uTime: time }, lights, beam, mirror);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float cave;\nattribute vec3 trace;\nuniform vec4 uCover;\nvarying float vCave;\nvarying vec3 vTrace;\nvarying vec3 vWp, vSoft;\nflat varying vec3 vFace;")
      .replace(
        "#include <project_vertex>",
        `${WORLD_VERTEX}
        vFace = vWp;
        vSoft = normal;
        #ifdef USE_INSTANCING
          vSoft = mat3(instanceMatrix) * vSoft;
        #endif
        vSoft = mat3(modelMatrix) * vSoft;
        vCave = cave;
        vTrace = trace;
        #ifdef USE_INSTANCING
          float to = max(min(-vWp.z - uCover.x, uCover.y + vWp.z), min(-vWp.z - uCover.z, uCover.w + vWp.z));
          vTrace.z = smoothstep(0.0, 110.0, to);
        #endif`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        // Where the rock is cut open for a tunnel (above 0).
        varying float vCave;
        // Where the water is (see RIVER), how deep in a corner of the ground this is, and how far under a roof.
        varying vec3 vTrace;
        // Which way the rock looks here if it had no edges.
        varying vec3 vWp, vSoft;
        flat varying vec3 vFace;
        uniform vec3 uStrata[5];
        uniform vec3 uSand;
        uniform vec3 uWater;
        uniform float uHaze, uTime, uMirrorPixel, uMirrorOn;
        ${SKY_GLSL}
        ${NOISE_GLSL}
        ${LIGHTS_GLSL}
        ${DETAIL_GLSL}
        // The ground between random heights on a grid, every square cut into two flat triangles: how it leans here.
        vec2 chips(vec2 p, float salt) {
          vec2 i = floor(p), f = p - i;
          float a = hash31(vec3(i, salt)), b = hash31(vec3(i + vec2(1, 0), salt)), c = hash31(vec3(i + vec2(0, 1), salt)), d = hash31(vec3(i + 1.0, salt));
          if (fract(a * 57.0 + d * 31.0) < 0.5) return f.x > f.y ? vec2(b - a, d - b) : vec2(d - c, c - a);
          return f.x + f.y < 1.0 ? vec2(b - a, c - a) : vec2(d - c, d - b);
        }
        ${tools}`,
      )
      .replace(
        "#include <color_fragment>",
        `
        if (vCave > 0.0) discard;
        vec3 gn = inverseTransformDirection(normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))), viewMatrix);
        float far = length(vWp - cameraPosition);
        // Metres that one pixel covers, and how much of the fine work can still be seen.
        float px = far * 0.0016 * uMirrorPixel;
        float fine = smoothstep(0.62, 0.12, px);
        float near = smoothstep(0.34, 0.08, px);
        float flatness = smoothstep(0.62, 0.84, gn.y);
        vec3 lean = vec3(0.0);
        vec3 albedo;
        float steep = 1.0 - flatness;
        vec3 rock, ground;
        // What it mirrors or lets through, how much of the sun it throws back, and whether it is water.
        vec3 shine = vec3(0.0);
        float glint = 0.0, sea = 0.0;
        float shade = 1.0;
        ${surface}
        ${ground === "cave" ? "" : CLOSE(ground) + COVERED(ground)}
        albedo = mix(rock, ground, flatness) * shade;
        // Up on the plain the faces are long and thin: there they all get the same shade.
        float facet = hash31(floor(vFace * 3.0) + 11.0);
        albedo *= 1.0 + 0.24 * (1.0 - sea) * (facet - 0.5) * (1.0 - 0.8 * near) * (1.0 - 0.85 * flatness * smoothstep(80.0, 130.0, vWp.y));
        // Little light finds its way into a corner.
        albedo *= 1.0 - 0.45 * vTrace.y * (1.0 - sea);
        diffuseColor.rgb = albedo;`,
      )
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\n        normal = normalize(normal + (viewMatrix * vec4(lean, 0.0)).xyz);")
      .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance += shine;")
      // The sun glitters only where it shines.
      .replace("#include <opaque_fragment>", "outgoingLight += uStar * glint * min(1.0, dot(reflectedLight.directDiffuse, vec3(1.0)) / max(dot(diffuseColor.rgb, vec3(1.0)), 0.01));\n#include <opaque_fragment>")
      // Thicker near the floor of the canyon.
      .replace("#include <opaque_fragment>", HAZE("1.0 + 0.5 * exp(-max(vWp.y + 20.0, 0.0) / 60.0)").replace("float far = length(ray);", "far = length(ray);").replace("float t = far", "haze *= max(1.0 - 0.9 * vTrace.z, 0.0);\n        float t = far"));
  };
  return m;
};

/** How far the rock stands out at this height: hard beds more, soft ones less. */
const bedAt = (y: number, seed: number): number => {
  const t = y / 5.2 + 0.4 * Math.sin(y * 0.11 + seed);
  return 0.93 + 0.17 * hash01(seed, Math.floor(t)) + (t - Math.floor(t) > 0.72 ? 0.04 : 0);
};

/** Tubes with uneven sides around the bars that the collisions use. Ice has few sides, and no beds. */
export const rockGeometry = (rocks: Rock[], seed: number, z0: number, sides = 11, cut = 3.4, beds = true): BufferGeometry => {
  const pos: number[] = [];
  const index: number[] = [];
  const dir = new Vector3();
  const u = new Vector3();
  const v = new Vector3();
  let salt = 0;
  for (const rock of rocks) {
    const rings: [Vector3, number][] = [];
    for (const [i, b] of rock.entries()) {
      const len = Math.hypot(b.bx - b.ax, b.by - b.ay, b.bz - b.az);
      const cuts = Math.max(1, Math.round(len / cut));
      for (let s = i === 0 ? 0 : 1; s <= cuts; s++) {
        const t = s / cuts;
        rings.push([
          new Vector3(b.ax + (b.bx - b.ax) * t, b.ay + (b.by - b.ay) * t, b.az + (b.bz - b.az) * t - z0),
          b.ar + (b.br - b.ar) * t,
        ]);
      }
    }
    const first = pos.length / 3;
    const odd = Math.floor(rock[0]!.ax);
    rings.forEach(([p, r], i) => {
      dir.copy(rings[Math.min(i + 1, rings.length - 1)]![0]).sub(rings[Math.max(i - 1, 0)]![0]).normalize();
      u.set(0, 0, 1).addScaledVector(dir, -dir.z).normalize();
      v.crossVectors(dir, u);
      for (let s = 0; s < sides; s++) {
        const a = ((s + 0.6 * hash01(seed, odd, s + 40)) / sides) * Math.PI * 2;
        const [c, d] = [Math.cos(a), Math.sin(a)];
        // A shape of its own all the way along, and small chips on it.
        const k = r * (beds ? bedAt(p.y + (u.y * c + v.y * d) * r, seed) : 1.02) * (0.93 + 0.12 * hash01(seed, odd, s) + 0.07 * hash01(seed, salt++));
        pos.push(p.x + (u.x * c + v.x * d) * k, p.y + (u.y * c + v.y * d) * k, p.z + (u.z * c + v.z * d) * k);
        if (i === 0) continue;
        const a0 = first + (i - 1) * sides + s;
        const a1 = first + (i - 1) * sides + ((s + 1) % sides);
        if ((i + s) % 2) index.push(a0, a1, a0 + sides, a1, a1 + sides, a0 + sides);
        else index.push(a0, a1, a1 + sides, a0, a1 + sides, a0 + sides);
      }
    });
    // Tip.
    const [tip, r] = rings.at(-1)!;
    const top = pos.length / 3;
    pos.push(tip.x + dir.x * r * 0.7, tip.y + dir.y * r * 0.7, tip.z + dir.z * r * 0.7);
    const last = first + (rings.length - 1) * sides;
    for (let s = 0; s < sides; s++) index.push(last + s, last + ((s + 1) % sides), top);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
};

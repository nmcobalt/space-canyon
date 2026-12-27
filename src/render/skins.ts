import { TextureLoader, type Texture } from "three";
import type { GroundKind } from "../core/worlds";

/** What each kind of ground looks like from far away: sets 'c' from 'n', the way out from the middle, and may bend 'bump'. */
export const SKINS: Record<GroundKind, string> = {
  canyon: `
    float broad = vnoise(n * 3.0 + uSeed) * 0.6 + vnoise(n * 8.0 + uSeed) * 0.4;
    c = mix(uSand, uStrata[4], smoothstep(0.5, 0.75, vnoise(n * 6.0 + uSeed + 9.0)) * 0.5);
    c = mix(c, uStrata[0] * 1.1, smoothstep(0.50, 0.66, broad) * 0.8);
    float rough = vnoise(n * 21.0 + uSeed);
    c = mix(c, uStrata[1], smoothstep(0.55, 0.8, rough) * 0.6);
    bump = (rough - 0.5) * 0.5 + (vnoise(n * 47.0) - 0.5) * 0.35;
    c = mix(c, vec3(0.93, 0.9, 0.88), smoothstep(0.90, 0.95, abs(n.y) + (broad - 0.5) * 0.08));`,
  moon: `
    float sea = smoothstep(0.46, 0.62, vnoise(n * 2.2 + uSeed) * 0.75 + vnoise(n * 9.0 + uSeed) * 0.25);
    c = mix(uStrata[4], uStrata[0] * 1.3, sea * 0.75) * (0.8 + 0.35 * vnoise(n * 17.0));
    lean = craters(n + uSeed, 5.0) * 0.5 + craters(n + uSeed, 13.0) * 0.35;`,
  ice: `
    float land = vnoise(n * 3.0 + uSeed) * 0.6 + vnoise(n * 8.0 + uSeed) * 0.4;
    c = mix(uStrata[4], uStrata[2], smoothstep(0.4, 0.7, land)) * 0.92;
    float crack = min(abs(vnoise(n * 5.0 + uSeed + 3.0) - 0.5), abs(vnoise(n * 9.0 + uSeed + 8.0) - 0.5) * 1.4);
    c = mix(uStrata[0], c, smoothstep(0.0, 0.035, crack) * 0.75 + 0.25);
    c = mix(c, uWater, smoothstep(0.60, 0.66, land) * 0.7);
    bump = (vnoise(n * 26.0) - 0.5) * 0.4;`,
  green: `
    float land = vnoise(n * 2.3 + uSeed) * 0.55 + vnoise(n * 6.0 + uSeed) * 0.28 + vnoise(n * 15.0 + uSeed) * 0.17;
    float dry = vnoise(n * 4.0 + uSeed + 20.0);
    c = mix(uSand * vec3(0.5, 0.62, 0.5), mix(uSand, uStrata[4], 0.6), smoothstep(0.4, 0.62, dry));
    c = mix(c, uStrata[1], smoothstep(0.60, 0.70, land));
    shine = smoothstep(0.515, 0.5, land);
    c = mix(c, mix(uWater * 1.9, uWater, smoothstep(0.5, 0.42, land)), shine);
    float pole = smoothstep(0.82, 0.87, abs(n.y) + (dry - 0.5) * 0.12);
    c = mix(c, vec3(0.9, 0.94, 0.98), pole);
    bump = (1.0 - shine) * (vnoise(n * 30.0) - 0.5) * 0.4;`,
  gas: `
    float curl = (vnoise(n * vec3(8.0, 34.0, 8.0) + uSeed) - 0.5) * 0.050 + (vnoise(n * vec3(24.0, 95.0, 24.0)) - 0.5) * 0.020;
    vec3 whirl = n - normalize(vec3(0.62, -0.34, 0.60));
    float storm = length(whirl * vec3(1.0, 2.1, 1.0)) / 0.17;
    float y = n.y + curl + 0.05 * exp(-storm * storm) * sin(storm * 9.0);
    float band = vnoise(vec3(y * 9.0, 1.0, 3.0)) * 0.6 + vnoise(vec3(y * 25.0, 5.0, 1.0)) * 0.4;
    c = mix(uStrata[0], uStrata[1], smoothstep(0.22, 0.42, band));
    c = mix(c, uStrata[2], smoothstep(0.44, 0.58, band));
    c = mix(c, uStrata[4], smoothstep(0.64, 0.8, band));
    c = mix(c, uStrata[3], smoothstep(1.0, 0.55, storm) * 0.85);`,
};

/** The Earth as it is: what it looks like is known. */
export const KNOWN = `
    if (uKnown > 0.0) {
      float px = max(length(dFdx(n)), length(dFdy(n)));
      vec3 real = textureLod(uMap, vec2(atan(-n.z, n.x) / 6.2831853 + 0.5, asin(clamp(n.y, -1.0, 1.0)) / 3.1415927 + 0.5), max(log2(px * 163.0), 0.0)).rgb;
      shine = smoothstep(1.25, 1.6, (real.b + 0.01) / (real.r + 0.01)) * smoothstep(0.35, 0.2, real.r);
      c = mix(pow(real, vec3(1.8)) * 0.95 + vec3(0.012, 0.02, 0.012), uWater * 0.8, shine);
      bump = 0.0;
    }`;
const maps = new Map<string, Texture>();
export const mapOf = (name: string): Texture => {
  let m = maps.get(name);
  if (!m) maps.set(name, (m = new TextureLoader().load(`${import.meta.env.BASE_URL}worlds/${name}.png`)));
  return m;
};

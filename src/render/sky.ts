import { BackSide, Mesh, ShaderMaterial, SphereGeometry } from "three";
import { NOISE_GLSL, SKY_GLSL, type LookUniforms } from "./planet";

export const VERTEX = /* glsl */ `
      varying vec3 vDir;
      void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = gl_Position.w; }`;

export const dome = (material: ShaderMaterial): Mesh => {
  const sky = new Mesh(new SphereGeometry(4000, 32, 20), material);
  // Behind everything and after everything solid: only where nothing else is.
  sky.renderOrder = 10;
  sky.frustumCulled = false;
  return sky;
};

export const STARS_GLSL = /* glsl */ `
      float stars(vec3 dir, float scale, float few) {
        vec3 p = dir * scale, cell = floor(p);
        float h = hash31(cell);
        return step(few, h) * smoothstep(0.3, 0.04, length(p - cell - 0.5)) * (0.35 + 1.6 * fract(h * 977.0));
      }`;

/** A moon: a lit ball seen as a disc, with seas and craters. Its dark side is the sky itself. */
export const MOON_GLSL = /* glsl */ `
// Which way the ground leans in and around craters, 's' of them along the radius.
vec3 craters(vec3 n, float s) {
  vec3 p = n * s, cell = floor(p), lean = vec3(0.0);
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
    vec3 at = cell + vec3(x, y, z);
    float h = hash31(at);
    vec3 off = p - at - 0.25 - 0.5 * vec3(h, fract(h * 57.0), fract(h * 131.0));
    float far = length(off) / (0.14 + 0.42 * fract(h * 311.0));
    // Down into the bowl, up again on its far side, and a little apron round it.
    lean += off / (length(off) + 1e-4) * (far < 1.0 ? -smoothstep(0.35, 0.95, far) : 0.6 * smoothstep(1.35, 1.0, far));
  }
  return lean;
}
vec3 moon(vec3 col, vec3 dir, vec3 at, float size, vec3 tint, float seed, float power) {
  vec3 r = normalize(cross(at, vec3(0.0, 1.0, 0.0))), u = cross(r, at);
  vec2 p = vec2(dot(dir, r), dot(dir, u)) / size;
  float d2 = dot(p, p);
  if (d2 > 1.0 || dot(dir, at) < 0.0) return col;
  vec3 n = r * p.x + u * p.y - at * sqrt(1.0 - d2);
  float land = vnoise(n * 3.0 + seed) * 0.6 + vnoise(n * 9.0 + seed) * 0.4;
  float sea = smoothstep(0.42, 0.6, vnoise(n * 1.9 + seed * 2.0) * 0.75 + land * 0.25);
  vec3 lean = craters(n + seed, 4.0) * 0.5 + craters(n + seed, 10.0) * 0.32;
  vec3 light = normalize(uSun + vec3(0.0, 0.35, 0.0));
  float lit = smoothstep(-0.08, 0.5, dot(normalize(n + lean * mix(0.7, 0.3, sea)), light)) * smoothstep(-0.2, 0.15, dot(n, light));
  return col + tint * (0.55 + 0.5 * land) * mix(1.0, 0.62, sea) * lit * smoothstep(1.0, 0.97, d2) * power;
}
`;

/** The sky over the red canyons and over the ice. */
export const makeSky = (uniforms: LookUniforms, time: { value: number }): Mesh => {
  const material = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    uniforms: { ...uniforms, uTime: time },
    vertexShader: VERTEX,
    fragmentShader: /* glsl */ `
      varying vec3 vDir;
      ${SKY_GLSL}
      ${NOISE_GLSL}
      ${MOON_GLSL}
      uniform vec3 uStrata[5];
      uniform float uAurora, uTime;
      // Tables of rock on the horizon: how high they stand to this side.
      float tables(float a, float s, float salt) {
        float n = vnoise(vec3(a * s, salt, 0.0));
        float top = floor(n * 5.0) / 5.0 + smoothstep(0.72, 1.0, fract(n * 5.0)) / 5.0;
        return top * 0.075 - 0.022 + vnoise(vec3(a * s * 9.0, salt, 3.0)) * 0.005;
      }
      void main() {
        vec3 dir = normalize(vDir);
        vec3 c = skyColor(dir);
        // Stars first, so that the moons stand in front of them.
        vec3 sp = dir * 170.0, cell = floor(sp);
        float star = step(0.994, hash31(cell)) * smoothstep(0.16, 0.02, length(sp - cell - 0.5)) * smoothstep(0.3, 0.8, dir.y);
        c += star * 0.9;
        c = moon(c, dir, normalize(vec3(-0.42, 0.40, -0.86)), 0.17, vec3(0.95, 0.80, 0.72), 3.0, 0.95);
        c = moon(c, dir, normalize(vec3(-0.12, 0.60, -0.78)), 0.034, vec3(0.75, 0.85, 1.0), 9.0, 0.8);
        if (uAurora > 0.0 && dir.y > 0.02) {
          // Curtains of light, high up: thin folds seen from below, drawn out upwards.
          vec3 light = vec3(0.0);
          // Every pixel starts a little elsewhere, or the steps would show as stripes.
          float from = fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(0.0671, 0.00584))));
          for (int i = 0; i < 12; i++) {
            float high = (float(i) + from) / 12.0;
            float up = 1.0 + high * 0.6;
            vec2 p = dir.xz / (dir.y + 0.16) * up;
            p += 0.5 * vec2(vnoise(vec3(p * 0.9, uTime * 0.03)), vnoise(vec3(p * 0.9 + 9.0, uTime * 0.03)));
            float fold = abs(vnoise(vec3(p.x * 0.75, p.y * 0.42, 3.0 + uTime * 0.012)) - 0.5);
            float ray2 = 0.45 + 0.75 * vnoise(vec3(p * 7.0, uTime * 0.25));
            light += mix(vec3(0.12, 0.95, 0.55), vec3(0.25, 0.4, 0.95), high) * smoothstep(0.07, 0.0, fold) * ray2 * (1.0 - high) * smoothstep(0.0, 0.12, high);
          }
          c += (1.0 - exp(-light * 0.75)) * uAurora * 0.55 * smoothstep(0.03, 0.3, dir.y) * (1.0 - 0.5 * pow(max(dot(dir, uSun), 0.0), 3.0));
        }
        float a = atan(dir.x, -dir.z);
        for (int i = 0; i < 2; i++) {
          float h = i == 0 ? tables(a, 5.0, 4.0) : tables(a, 3.2, 9.0) * 0.8;
          float in2 = smoothstep(h, h - 0.0018, dir.y) * smoothstep(-0.03, 0.025, dir.y);
          c = mix(c, mix(c, uStrata[1] * 0.62 + uZenith * 0.12, i == 0 ? 0.24 : 0.4), in2);
        }
        c += uStar * uStar * sunDisc(dir, 0.0003, 0.00065) * mix(7.0, 3.2, smoothstep(1.0, 3.0, uDisc)) + secondSun(dir);
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  return dome(material);
};

/** Space above the giant ship: stars, a thin veil of gas, and the planet it goes round. */
export const makeSpace = (uniforms: LookUniforms): Mesh => {
  const material = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    uniforms,
    vertexShader: VERTEX,
    fragmentShader: /* glsl */ `
      varying vec3 vDir;
      ${SKY_GLSL}
      ${NOISE_GLSL}
      ${MOON_GLSL}
      // How much stone there is in the ring, this many radii of the planet out.
      float ringAt(float far) {
        float gap = 1.0 - 0.85 * smoothstep(0.022, 0.012, abs(far - 1.82));
        return smoothstep(1.35, 1.4, far) * smoothstep(2.2, 2.05, far) * gap * (0.3 + 0.45 * vnoise(vec3(far * 22.0, 0.0, 0.0)) + 0.3 * vnoise(vec3(far * 85.0, 3.0, 0.0)));
      }
      ${STARS_GLSL}
      void main() {
        vec3 dir = normalize(vDir);
        vec3 c = skyColor(dir);
        float up = smoothstep(0.02, 0.2, dir.y);
        // A band of gas across the sky, curled up, with lanes of dust in front of it.
        float across = abs(dot(dir, normalize(vec3(0.55, 0.62, 0.35))));
        vec3 curl = vec3(vnoise(dir * 3.0 + 5.0), vnoise(dir * 3.0 + 17.0), vnoise(dir * 3.0 + 29.0)) - 0.5;
        vec3 at2 = dir + curl * 0.42;
        float gas = vnoise(at2 * 4.0) * 0.5 + vnoise(at2 * 9.0) * 0.28 + vnoise(at2 * 21.0) * 0.14 + vnoise(at2 * 47.0) * 0.08;
        float lane = smoothstep(0.52, 0.72, vnoise(at2 * 6.0 + 40.0) * 0.7 + vnoise(at2 * 17.0 + 40.0) * 0.3);
        float veil = smoothstep(0.52, 0.0, across) * smoothstep(0.32, 0.78, gas) * (1.0 - 0.75 * lane);
        vec3 hue = mix(vec3(0.15, 0.06, 0.17), vec3(0.05, 0.14, 0.18), smoothstep(0.35, 0.65, vnoise(at2 * 2.4 + 7.0)));
        c += (hue + uGlow * 0.16 * smoothstep(0.6, 0.85, gas)) * veil * 1.25 * up;
        c += (stars(dir, 190.0, 0.9965 - 0.005 * veil) + stars(dir, 90.0, 0.9985) * 1.6) * mix(vec3(0.75, 0.85, 1.0), vec3(1.0, 0.86, 0.7), hash31(floor(dir * 90.0) + 3.0)) * (1.0 - 0.6 * lane * veil) * up;
        c = moon(c, dir, normalize(vec3(0.30, 0.50, -0.82)), 0.05, vec3(0.80, 0.84, 0.92), 5.0, 0.95 * up);

        // The planet: ochre bands, an ocean of cloud, storms, and a bright rim of air on the side of the sun.
        vec3 at = normalize(vec3(-0.62, 0.36, -0.70));
        const float SIZE = 0.40;
        vec3 r = normalize(cross(at, vec3(0.25, 1.0, 0.0))), u = cross(r, at);
        vec2 p = vec2(dot(dir, r), dot(dir, u)) / SIZE;
        float d = length(p), front = step(0.0, dot(dir, at));
        // The plane of its ring: along it, towards us, and straight up from it.
        vec3 m1 = r * 0.96 + u * 0.28, m2 = u * 0.96 - r * 0.28;
        vec3 near = -at * 0.98 - m2 * 0.2, pole = m2 * 0.98 - at * 0.2;
        if (d < 1.0 && front > 0.5) {
          vec3 n = r * p.x + u * p.y - at * sqrt(1.0 - d * d);
          float sunny = dot(n, uSun);
          // Two storms: the bands run round them.
          vec3 q = n;
          float eye = 0.0;
          for (int i = 0; i < 2; i++) {
            vec3 o = i == 0 ? normalize(r * 0.42 - u * 0.22 - at) : normalize(r * 0.62 + u * 0.44 - at * 0.8);
            vec3 off = (n - o) * (i == 0 ? 5.0 : 9.0);
            float along = dot(off, m1) * 0.55, up2 = dot(off, m2);
            float in2 = exp(-(along * along + up2 * up2) * 1.6);
            q += m2 * in2 * 0.22 * sin(atan(up2, along) * 2.0 + length(vec2(along, up2)) * 5.0);
            eye = max(eye, in2);
          }
          float warp = vnoise(q * 5.0) * 0.5 + vnoise(q * 14.0) * 0.22 + vnoise(q * vec3(38.0)) * 0.1;
          float lat = dot(q, m2) * 7.0 + warp;
          vec3 land = mix(vec3(0.62, 0.36, 0.20), vec3(0.88, 0.68, 0.46), smoothstep(0.25, 0.75, vnoise(vec3(lat, 1.0, 4.0))));
          land = mix(land, vec3(0.30, 0.42, 0.46), smoothstep(0.55, 0.8, vnoise(vec3(lat * 0.6, 9.0, 2.0))));
          land *= 0.86 + 0.28 * vnoise(vec3(lat * 5.0, dot(q, m1) * 3.0, 6.0));
          land = mix(land, vec3(0.86, 0.50, 0.34), 0.7 * smoothstep(0.35, 0.8, eye));
          // The shadow of the ring lies across it.
          float t2 = -dot(n, pole) / dot(uSun, pole);
          float dim = t2 > 0.0 ? 1.0 - 0.6 * ringAt(length(n + uSun * t2)) : 1.0;
          vec3 ball = land * smoothstep(-0.12, 0.7, sunny) * 1.1 * dim + vec3(0.25, 0.55, 0.7) * pow(d, 7.0) * smoothstep(-0.25, 0.4, sunny) * 0.8;
          c = mix(c, ball, smoothstep(1.0, 0.992, d) * mix(0.25, 1.0, up));
        } else if (front > 0.5) {
          vec3 n = normalize(r * p.x + u * p.y);
          c += vec3(0.2, 0.5, 0.65) * exp(-(d - 1.0) * 26.0) * smoothstep(-0.3, 0.6, dot(n, uSun)) * 0.55;
        }
        // Its ring, thin and broken, passing in front and behind, and dark where the planet stands before the sun.
        vec2 e = vec2(p.x * 0.96 + p.y * 0.28, (p.y * 0.96 - p.x * 0.28) / 0.2);
        float hidden = step(d, 1.0) * step(0.0, e.y);
        vec3 stone = m1 * e.x - near * e.y;
        float toSun = dot(stone, uSun);
        float night = toSun < 0.0 ? smoothstep(1.03, 0.97, length(stone - uSun * toSun)) : 0.0;
        c += vec3(0.75, 0.62, 0.48) * ringAt(length(e)) * (1.0 - hidden) * (1.0 - 0.94 * night) * front * 0.5 * up;

        float s = dot(dir, uSun);
        c += uStar * (sunDisc(dir, 0.0003, 0.0006) * mix(9.0, 3.6, smoothstep(1.0, 3.0, uDisc)) + pow(max(s, 0.0), 900.0) * 1.2) + secondSun(dir);
        gl_FragColor = vec4(max(c, 0.0), 1.0);
      }`,
  });
  return dome(material);
};

/** A world with seas, land, ice at both ends, weather, and towns on its night side. Needs SKY_GLSL and NOISE_GLSL. */
export const WORLD_GLSL = /* glsl */ `
vec3 blueWorld(vec3 c, vec3 dir, vec3 at, vec3 pole, float size) {
    vec3 r = normalize(cross(at, pole)), u = cross(r, at);
    vec2 p = vec2(dot(dir, r), dot(dir, u)) / size;
    float d = length(p);
    if (dot(dir, at) > 0.0 && d < 1.6) {
      vec3 edge = normalize(r * p.x + u * p.y);
      c += vec3(0.14, 0.4, 0.95) * exp(-max(d - 1.0, 0.0) * 34.0) * smoothstep(-0.3, 0.5, dot(edge, uSun)) * 0.8;
      if (d < 1.0) {
        vec3 n = r * p.x + u * p.y - at * sqrt(1.0 - d * d);
        vec3 q = vec3(dot(n, r), dot(n, u), dot(n, at)) + 3.7;
        float land = vnoise(q * 1.9) * 0.55 + vnoise(q * 4.3) * 0.27 + vnoise(q * 9.0) * 0.12 + vnoise(q * 21.0) * 0.06;
        float dry = smoothstep(0.505, 0.525, land);
        float pole = smoothstep(0.80, 0.86, abs(dot(n, u)) + 0.08 * (land - 0.5));
        vec3 ground = mix(mix(vec3(0.16, 0.24, 0.09), vec3(0.45, 0.34, 0.18), smoothstep(0.35, 0.65, vnoise(q * 3.0 + 8.0))), vec3(0.72, 0.62, 0.46), smoothstep(0.6, 0.7, land));
        vec3 ball = mix(mix(vec3(0.012, 0.055, 0.16), vec3(0.03, 0.2, 0.28), smoothstep(0.44, 0.51, land)), ground, dry);
        ball = mix(ball, vec3(0.85, 0.9, 0.95), pole);
        vec3 w = q + 0.35 * vec3(vnoise(q * 2.6 + 20.0), vnoise(q * 2.6 + 30.0), vnoise(q * 2.6 + 40.0));
        float weather = smoothstep(0.5, 0.72, vnoise(w * vec3(3.2, 5.5, 3.2)) * 0.6 + vnoise(w * 11.0) * 0.27 + vnoise(w * 27.0) * 0.13);
        ball = mix(ball, vec3(0.95), weather * 0.92);
        float sunny = dot(n, uSun);
        float day = smoothstep(-0.08, 0.35, sunny);
        float towns = step(0.72, vnoise(q * 46.0)) * smoothstep(0.52, 0.66, vnoise(q * 7.0 + 5.0)) * dry * (1.0 - weather);
        vec3 seen = ball * uStar * day * 1.35 + vec3(1.0, 0.62, 0.25) * towns * (1.0 - smoothstep(-0.18, 0.0, sunny)) * 0.8;
        // The air at its edge.
        seen += vec3(0.16, 0.42, 0.95) * pow(d, 5.0) * smoothstep(-0.2, 0.4, sunny) * 0.9;
        c = mix(c, seen, smoothstep(1.0, 0.988, d));
      }
    }
  return c;
}
`;

/** The sky of a moon: black, full of stars, and the blue world that it goes round. */
export const makeVoid = (uniforms: LookUniforms): Mesh => {
  const material = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    uniforms,
    vertexShader: VERTEX,
    fragmentShader: /* glsl */ `
      varying vec3 vDir;
      ${SKY_GLSL}
      ${NOISE_GLSL}
      ${STARS_GLSL}
      ${WORLD_GLSL}
      void main() {
        vec3 dir = normalize(vDir);
        vec3 c = skyColor(dir);
        float up = smoothstep(0.0, 0.05, dir.y);
        // The band of the galaxy, with dark dust in it.
        float across = abs(dot(dir, normalize(vec3(0.72, 0.42, -0.55))));
        float cloud = vnoise(dir * 5.0) * 0.55 + vnoise(dir * 12.0) * 0.3 + vnoise(dir * 31.0) * 0.15;
        float milk = smoothstep(0.34, 0.0, across) * smoothstep(0.28, 0.7, cloud) * (1.0 - 0.8 * smoothstep(0.09, 0.0, across + 0.12 * (vnoise(dir * 9.0 + 4.0) - 0.5)));
        c += vec3(0.115, 0.11, 0.13) * milk * up;
        c += (stars(dir, 230.0, 0.993 - 0.012 * milk) * 0.8 + stars(dir, 110.0, 0.9975) * 1.7) * mix(vec3(0.75, 0.85, 1.0), vec3(1.0, 0.86, 0.7), hash31(floor(dir * 110.0) + 3.0)) * up;

        c = blueWorld(c, dir, normalize(vec3(-0.36, 0.42, -0.83)), vec3(0.3, 1.0, 0.0), 0.235);
        // Without air the sun is a hard white disc with a short flare.
        float s = max(dot(dir, uSun), 0.0);
        c += uStar * (sunDisc(dir, 0.0003, 0.0005) * 13.0 + pow(s, 1400.0) * 1.6 + pow(s, 90.0) * 0.09) + secondSun(dir);
        gl_FragColor = vec4(max(c, 0.0), 1.0);
      }`,
  });
  return dome(material);
};

/** What is behind everything in a closed place: the colour that its haze ends in. */
export const makeMurk = (uniforms: LookUniforms): Mesh =>
  dome(new ShaderMaterial({ side: BackSide, depthWrite: false, uniforms, vertexShader: VERTEX, fragmentShader: `varying vec3 vDir; ${SKY_GLSL} void main() { vec3 d = normalize(vDir); gl_FragColor = vec4(skyColor(normalize(vec3(d.x, max(d.y, 0.03), d.z))), 1.0); }` }));

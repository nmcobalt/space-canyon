import { CanvasTexture, LinearMipmapLinearFilter, SRGBColorSpace } from "three";

/** 32 signs on one picture: 4 beside each other, 8 rows. The inks go round. */
export const signs = (names: readonly string[], inks: readonly string[]): CanvasTexture => {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 2048;
  const g = canvas.getContext("2d")!;
  const [W, H] = [512, 256];
  g.fillStyle = "#000";
  g.fillRect(0, 0, 2048, 2048);
  g.textAlign = "center";
  g.textBaseline = "middle";
  names.forEach((name, i) => {
    const [x, y] = [(i % 4) * W, Math.floor(i / 4) * H];
    const ink = inks[(i * 5) % inks.length]!;
    g.save();
    g.beginPath();
    g.rect(x + 6, y + 6, W - 12, H - 12);
    g.clip();
    const full = i % 3 === 0;
    if (full) {
      const sky = g.createLinearGradient(x, y, x + W * 0.4, y + H);
      sky.addColorStop(0, ink);
      sky.addColorStop(1, inks[(i * 3 + 2) % inks.length]!);
      g.globalAlpha = 0.55;
      g.fillStyle = sky;
      g.fillRect(x, y, W, H);
      g.globalAlpha = 1;
    } else {
      g.fillStyle = "#0a0f16";
      g.fillRect(x, y, W, H);
      g.strokeStyle = ink;
      g.lineWidth = 7;
      g.strokeRect(x + 18, y + 18, W - 36, H - 36);
    }
    // A mark, each a different one, and the name.
    g.fillStyle = g.strokeStyle = full ? "#ffffff" : ink;
    g.lineWidth = 9;
    const [mx, my] = [x + W / 2, y + 84];
    g.beginPath();
    if (i % 5 === 0) g.arc(mx, my, 34, 0.5, 5.6);
    else if (i % 5 === 1) for (let k = 0; k < 4; k++) g.rect(mx - 50 + k * 27, my + 26 - k * 15, 15, 14 + k * 15);
    else if (i % 5 === 2) [0, 1, 2, 0].forEach((k, n) => (n ? g.lineTo : g.moveTo).call(g, mx + Math.sin((k * Math.PI * 2) / 3) * 42, my - Math.cos((k * Math.PI * 2) / 3) * 42));
    else if (i % 5 === 3) for (let k = -1; k < 2; k++) (g.moveTo(mx - 52, my + k * 22), g.bezierCurveTo(mx - 20, my + k * 22 - 26, mx + 20, my + k * 22 + 26, mx + 52, my + k * 22));
    else (g.arc(mx, my, 36, 0, 7), g.moveTo(mx + 58, my - 10), g.lineTo(mx - 58, my + 12));
    if (i % 5 === 1) g.fill();
    else g.stroke();
    let size = 74;
    do g.font = `700 ${(size -= 4)}px "Segoe UI", Arial, sans-serif`;
    while (g.measureText(name).width > W - 70);
    g.fillText(name, x + W / 2, y + 180);
    g.restore();
  });
  const t = new CanvasTexture(canvas);
  t.colorSpace = SRGBColorSpace;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  return t;
};

/**
 * What a side of a block looks like, for every kind there is in `KIND`: houses with rooms behind their windows, plates,
 * signs, lamps, cargo, vents.
 * Goes after NOISE_GLSL and needs the uniforms in FACE_UNIFORMS.
 */
export const FACE_UNIFORMS = /* glsl */ `
uniform vec3 uLine, uStreet, uAccent, uPane0, uPane1, uPane2;
uniform sampler2D uSigns;`;
/** Edges, points of light and joints that never swim, however far away. */
export const MARKS_GLSL = /* glsl */ `
float h21(vec2 p) { vec3 q = fract(p.xyx * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
// How much of a pixel 'w' wide is on the near side of an edge that is 'd' away.
float cover(float d, float w) { return clamp(d / max(w, 1e-4) + 0.5, 0.0, 1.0); }
// Joints between plates, when it is known how wide a pixel is: 1 on the plate, less in the joint.
float plates(vec2 uv, vec2 cell, float wide, vec2 w) {
  vec2 d = (0.5 - abs(fract(uv / cell) - 0.5)) * cell;
  vec2 c = vec2(cover(wide - d.x, w.x), cover(wide - d.y, w.y)) * min(vec2(1.0), wide * 4.0 / max(w, 1e-4));
  return 1.0 - max(c.x, c.y) * 0.55;
}`;
export const FACE_GLSL = /* glsl */ `${MARKS_GLSL}

// Windows of one size: rgb their light, a how much of it is glass. 'gap' is the wall between them. 'even': one is like the
// other, as when there are many in it.
vec4 panes(vec2 uv, vec2 cell, vec2 gap, vec2 w, float lit, float seed, float group, float even) {
  vec2 g = uv / cell, id = floor(g), q = g - id, e = max(w / cell, 1e-3);
  vec2 c = clamp((0.5 - abs(q - 0.5) - gap) / e + 0.5, 0.0, 1.0);
  float glass = c.x * c.y;
  float a = h21(vec2(floor(id.x / group) + seed * 91.7, id.y + seed * 37.1));
  float b = h21(id + seed * 53.3 + 7.0);
  float on = step(mix(b, a, step(1.5, group)), lit) * step(0.12, b);
  vec3 tint = b < 0.62 ? uPane0 : b < 0.88 ? uPane1 : uPane2;
  float bright = 0.25 + 1.3 * h21(id.yx + seed * 11.0);
  // Close by there is a room behind it: a lamp under the ceiling, a frame, and a blind in some.
  float near = smoothstep(0.12, 0.03, max(e.x, e.y));
  if (near > 0.0) {
    vec2 r = (q - gap) / max(1.0 - 2.0 * gap, 1e-3);
    float c2 = h21(id + seed * 5.0 + 31.0);
    float room = 0.45 + 0.75 * r.y * r.y + 0.8 * exp(-18.0 * dot(r - vec2(c2, 0.88), r - vec2(c2, 0.88)));
    room *= c2 > 0.55 && r.y > c2 * 1.1 - 0.25 ? 0.55 : 1.0;
    room *= 1.0 - 0.6 * smoothstep(0.35, 0.1, r.y) * step(0.4, h21(vec2(floor(r.x * 4.0), c2)));
    room *= step(0.03, abs(r.x - 0.5)) * step(0.03, min(min(r.x, 1.0 - r.x), min(r.y, 1.0 - r.y)));
    bright *= mix(1.0, room, near);
  }
  return vec4(mix(tint * on * bright, uPane0 * lit * 0.62, even), 1.0) * glass;
}
// The same, but far off several windows are one: the lights stay points and never swim.
vec4 windows(vec2 uv, vec2 cell, vec2 gap, float lit, float seed, float group) {
  vec2 w = fwidth(uv);
  float l = max(0.0, log2(max(w.x / cell.x, w.y / cell.y) * 1.8));
  float k = exp2(floor(l));
  float even = 1.0 - exp2(-0.55 * floor(l));
  vec4 one = panes(uv, cell * k, gap, w, lit, seed, k > 1.0 ? 1.0 : group, even);
  if (l <= 0.0) return one;
  return mix(one, panes(uv, cell * k * 2.0, gap, w, lit, seed, 1.0, 1.0 - exp2(-0.55 * (floor(l) + 1.0))), fract(l));
}
// Joints between plates: 1 on the plate, less in the joint.
float joints(vec2 uv, vec2 cell, float wide) { return plates(uv, cell, wide, fwidth(uv)); }

// 'uv' in metres from the middle of the side and from its foot, 'dim' half its width and its whole height. 'ink' comes in as its colour.
void face(float kind, float seed, float tone, bool roof, vec2 uv, vec2 dim, float grain, inout vec3 ink, inout vec3 lamp, inout float shine) {
  vec2 w = fwidth(uv);
  float px = max(w.x, w.y);
  if (kind < 0.5) {
    ink *= joints(uv, vec2(4.0, 3.0), 0.05);
  } else if (kind < 3.5) {
    if (roof) ink *= 0.62 * joints(uv, vec2(5.0), 0.12);
    else {
      vec4 g;
      vec2 at = uv + vec2(fract(seed * 7.0) * 3.0, 0.0);
      float late = fract(seed * 29.0);
      late = 0.07 + 0.5 * late * late;
      if (kind < 1.5) g = windows(at, seed < 0.5 ? vec2(3.1, 3.2) : vec2(2.5, 3.0), seed < 0.5 ? vec2(0.27, 0.27) : vec2(0.2, 0.3), late, seed, 1.0);
      else if (kind < 2.5) g = windows(at, seed < 0.4 ? vec2(1.9, 3.8) : seed < 0.7 ? vec2(3.4, 4.0) : vec2(1.5, 7.6), seed < 0.4 ? vec2(0.05, 0.2) : seed < 0.7 ? vec2(0.03, 0.32) : vec2(0.18, 0.06), late, seed, 5.0);
      else {
        g = windows(at, vec2(5.2, 5.6), vec2(0.2, 0.36), late * 0.7, seed, 1.0);
        ink *= 0.85 + 0.15 * cover(0.28 - abs(fract(at.x / 1.1) - 0.5), w.x / 1.1);
      }
      // Balconies and floors as thin lines, and a brighter ground floor with shops.
      ink *= joints(uv, vec2(1e4, kind < 2.5 ? 3.4 : 5.6), 0.12);
      ink = mix(ink, vec3(0.025, 0.035, 0.05), g.a * 0.9);
      lamp = g.rgb * 1.3;
      shine = g.a * 0.5;
      // Shops along the street.
      if (uv.y < 4.2 && kind < 2.5 && dim.y > 9.0) {
        float shop = h21(vec2(floor(uv.x / 6.0), seed * 40.0)), open = cover(1.4 - abs(uv.y - 1.9), w.y) * cover(2.7 - abs(mod(uv.x, 6.0) - 3.0), w.x);
        lamp = mix(lamp, mix(uStreet, shop < 0.5 ? uPane1 : uPane2, 0.6) * (0.5 + shop) * mix(0.35 + 0.65 * smoothstep(0.0, 0.5, abs(fract(uv.x / 1.35 + shop) - 0.5) + 0.25 * vnoise(vec3(uv * 1.3, shop * 9.0))), 0.7, smoothstep(0.15, 0.6, px)), open * step(0.3, shop));
      }
      // Two lit edges on some of the tall ones.
      if (kind > 1.5 && kind < 2.5 && seed > 0.86 && dim.y > 26.0) lamp += uAccent * 2.4 * cover(0.4 - (dim.x - abs(uv.x)), w.x) * min(1.0, 0.4 / max(w.x, 1e-3) + 0.15);
    }
  } else if (kind < 4.5) {
    if (roof || dim.x < 2.0) ink *= 0.3;
    else {
      float i = floor(tone * 31.99);
      vec2 q = vec2(uv.x / dim.x * 0.5 + 0.5, uv.y / dim.y);
      vec2 t = (vec2(mod(i, 4.0), 7.0 - floor(i / 4.0)) + clamp(q, 0.01, 0.99)) / vec2(4.0, 8.0);
      vec3 s = textureGrad(uSigns, t, dFdx(q) / vec2(4.0, 8.0), dFdy(q) / vec2(4.0, 8.0)).rgb;
      float tick = fract(uTime * 0.11 + seed);
      lamp = s * 2.1 * (0.8 + 0.2 * smoothstep(0.0, 0.05, abs(q.x - tick * 1.4 + 0.2))) * (seed > 0.93 ? step(0.08, fract(uTime * 1.7)) : 1.0);
      ink *= 0.05;
    }
  } else if (kind < 5.5) {
    ink = vec3(0.1);
    if (tone < 0.25) lamp = uStreet * 5.0;
    else if (tone < 0.75) lamp = uLine * 2.4;
    else if (tone < 1.5) lamp = vec3(0.75, 0.93, 1.0) * 4.2;
    else if (tone < 2.5) lamp = vec3(1.0, 0.12, 0.05) * (0.3 + 7.0 * step(0.72, fract(uTime * 0.55 + seed)));
    else if (tone < 3.5) lamp = vec3(0.1, 1.0, 0.62) * 3.0;
    else lamp = vec3(1.0, 0.2, 0.05) * (0.9 * exp(-uv.y / 120.0) + 0.06) * (0.75 + 0.25 * joints(uv, vec2(9.0, 1e4), 0.6));
  } else if (kind < 6.5) {
    // Plates of all sizes, stripes on some, and small windows where people work.
    vec2 big = floor(uv / vec2(26.0, 19.0) + seed * 7.0);
    float b = h21(big + seed * 31.0), c = h21(floor(uv / vec2(6.5, 4.75)) + 3.0);
    ink *= (0.72 + 0.42 * b) * mix(0.93 + 0.14 * c, 1.0, smoothstep(2.0, 8.0, px)) * joints(uv, vec2(26.0, 19.0), 0.35) * mix(joints(uv, vec2(6.5, 4.75), 0.07), 1.0, smoothstep(0.6, 2.5, px));
    if (b > 0.965) ink = mix(ink, uAccent * uAccent * 0.6, 0.75);
    ink *= 0.75 + 0.5 * vnoise(vec3(uv * vec2(0.02, 0.05), seed * 9.0));
    if (!roof) {
      vec4 g = windows(uv, vec2(3.6, 4.75), vec2(0.3, 0.36), 0.5, seed + 0.3, 1.0);
      float rows = step(0.86, h21(vec2(floor(uv.y / 9.5), floor(uv.x / 58.0)) + seed * 17.0));
      ink = mix(ink, vec3(0.03), g.a * rows * 0.8);
      lamp = g.rgb * rows * 1.5;
    }
  } else if (kind < 7.5) {
    // A garden under glass.
    float bars = joints(uv, vec2(2.4, 2.2), 0.09);
    vec3 green = mix(vec3(0.12, 0.42, 0.1), vec3(0.5, 0.62, 0.16), h21(floor(uv / vec2(2.4, 5.0)) + seed));
    ink = mix(vec3(0.5), green * 0.6, step(0.8, bars));
    lamp = green * mix(vec3(0.8, 1.0, 0.8), uPane1, 0.5) * 0.55 * bars;
    shine = 0.5;
  } else if (kind < 8.5) {
    float rib = roof ? 1.0 : 0.82 + 0.18 * cover(0.25 - abs(fract(uv.x / 0.6) - 0.5), w.x / 0.6);
    ink *= mix(rib, 0.9, smoothstep(0.2, 0.6, px)) * joints(uv, vec2(1e4, 2.7), 0.14) * (0.75 + 0.45 * h21(vec2(floor(uv.y / 2.7), seed * 77.0)));
  } else if (kind < 9.5) {
    ink *= 0.75 + 0.5 * grain;
  } else if (kind < 10.5) {
    // Cells that make current: dark blue, and they mirror the sky.
    ink = vec3(0.012, 0.03, 0.095) * (0.8 + 0.5 * h21(floor(uv / vec2(24.0, 16.0)))) + vec3(0.16, 0.18, 0.2) * (1.0 - joints(uv, vec2(24.0, 16.0), 0.5));
    ink *= mix(joints(uv, vec2(3.0, 2.0), 0.06), 0.95, smoothstep(0.4, 1.5, px));
    shine = 1.0;
  } else if (kind < 30.5) {
    // Louvres in a frame, and it is warm behind some of them.
    vec2 d = vec2(dim.x - abs(uv.x), min(uv.y, dim.y - uv.y));
    float in2 = cover(min(d.x, d.y) - 0.35, px);
    float slat = fract((roof ? uv.x : uv.y) / 0.8);
    ink *= mix(1.0, mix(0.25 + 0.75 * smoothstep(0.1, 0.9, slat), 0.6, smoothstep(0.15, 0.5, px)), in2);
    lamp = vec3(1.0, 0.33, 0.08) * in2 * step(0.8, seed) * mix(smoothstep(0.35, 0.0, slat), 0.3, smoothstep(0.15, 0.5, px)) * 1.1;
  } else {
    // Ribs, pipes and boxes, packed close.
    float col = floor(uv.x / 1.7 + seed * 9.0), way = h21(vec2(col, seed * 60.0));
    float x = fract(uv.x / 1.7 + seed * 9.0) - 0.5;
    float round2 = sqrt(max(0.0, 1.0 - 4.0 * x * x));
    float part = h21(vec2(col, floor(uv.y / (1.5 + 4.0 * way)) + seed * 20.0));
    ink *= mix(0.35 + 0.8 * round2, 0.8, smoothstep(0.3, 1.0, px)) * (0.7 + 0.5 * part) * mix(joints(uv, vec2(1.7, 1.5 + 4.0 * way), 0.08), 1.0, smoothstep(0.3, 1.0, px));
    lamp = (part > 0.5 ? uPane0 : uLine) * step(0.93, part) * cover(0.16 - length(vec2(x * 1.7, (fract(uv.y / (1.5 + 4.0 * way)) - 0.5) * (1.5 + 4.0 * way))), px) * 2.5;
  }
}
`;

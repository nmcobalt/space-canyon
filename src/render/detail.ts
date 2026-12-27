/**
 * What a surface shows from close by: bumps and grain in four sizes, from as wide as a door to as small as a coin. It is
 * noise in space and not a picture on a wall, so it has no seams and is never drawn out. What is smaller than a pixel is
 * left out, and costs nothing. Needs NOISE_GLSL.
 */
export const DETAIL_GLSL = /* glsl */ `
// Noise and the way it rises: x how high, yzw how steep.
vec4 vslope(vec3 p) {
  vec3 i = floor(p), f = p - i, u = f * f * (3.0 - 2.0 * f), du = 6.0 * f * (1.0 - f);
  float a = hash31(i), b = hash31(i + vec3(1, 0, 0)), c = hash31(i + vec3(0, 1, 0)), d = hash31(i + vec3(1, 1, 0));
  float e = hash31(i + vec3(0, 0, 1)), g = hash31(i + vec3(1, 0, 1)), h = hash31(i + vec3(0, 1, 1)), k = hash31(i + vec3(1, 1, 1));
  float kx = b - a, ky = c - a, kz = e - a, xy = a - b - c + d, yz = a - c - e + h, zx = a - b - e + g, all = b + c + e + k - a - d - g - h;
  return vec4(
    a + kx * u.x + ky * u.y + kz * u.z + xy * u.x * u.y + yz * u.y * u.z + zx * u.z * u.x + all * u.x * u.y * u.z,
    du * vec3(kx + xy * u.y + zx * u.z + all * u.y * u.z, ky + yz * u.z + xy * u.x + all * u.z * u.x, kz + zx * u.x + yz * u.y + all * u.x * u.y));
}
// What a hand would feel on a face that looks along 'n'. xyz: how it leans, w: lighter or darker, about -1 .. 1.
vec4 touch(vec3 p, vec3 n, vec3 stretch, float px) {
  vec4 sum = vec4(0.0);
  float size = 2.6, part = 1.0;
  for (int i = 0; i < 4; i++) {
    float seen = smoothstep(size * 0.4, size * 0.12, px) * part;
    if (seen > 0.0) {
      vec4 h = vslope(p * stretch / size + float(i) * 17.3);
      sum.xyz -= h.yzw * stretch * seen;
      // The small grain has the most colour, and there are pits in it.
      sum.w += (h.x - 0.5 - 0.3 * smoothstep(0.3, 0.14, h.x) * float(i > 1)) * seen * (0.4 + 0.3 * float(i));
    }
    size *= 0.36;
    part *= 0.85;
  }
  sum.xyz -= n * dot(sum.xyz, n);
  return sum;
}
`;

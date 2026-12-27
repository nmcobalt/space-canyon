import { Data3DTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGFormat, UnsignedByteType } from "three";
import { block, DRIFT, LOW, N } from "../core/puffs";

let made: Data3DTexture | undefined;

/** The block of noise all clouds are cut from: red says where there are any, green gives them their round heads. */
export const puffs = (): Data3DTexture => {
  if (made) return made;
  made = new Data3DTexture(block() as Uint8Array<ArrayBuffer>, N, N, N);
  made.format = RGFormat;
  made.type = UnsignedByteType;
  made.minFilter = LinearMipmapLinearFilter;
  made.magFilter = LinearFilter;
  made.wrapS = made.wrapT = made.wrapR = RepeatWrapping;
  made.generateMipmaps = true;
  made.unpackAlignment = 1;
  made.needsUpdate = true;
  return made;
};

/** Where there is cloud, and how much. Needs uPuffs, uCover and uTime. Everything is in metres of the planet, from its middle. */
export const PUFFS_GLSL = /* glsl */ `
uniform highp sampler3D uPuffs;
// 'px': how wide one pixel is there, in metres.
float puffs(vec3 at, float size, float px, int channel) {
  vec2 v = textureLod(uPuffs, at / size, max(log2(max(px, 0.01) * 64.0 / size), 0.0)).rg;
  return channel == 0 ? v.r : v.g;
}
const mat3 BENT = mat3(0.36, 0.48, -0.8, -0.8, 0.6, 0.0, 0.48, 0.64, 0.6);
vec3 drifted(vec3 at) { return at + vec3(uTime * ${DRIFT.toFixed(1)}, 0.0, 0.0); }
// 0: single clouds with a body. 1: so far away that only how much of it there is can be seen, from thin veils to white.
float afarAt(float px) { return smoothstep(60.0, 900.0, px); }
// How much more cloud than it takes for one to begin.
float weatherAt(vec3 at, float px) {
  at = drifted(at);
  return puffs(at, 83000.0, px, 0) * 0.52 + puffs(BENT * at, 27000.0, px, 0) * 0.48 - mix(0.66, 0.34, uCover);
}
// 0 .. 1: how much of that place is under cloud.
float coverOf(float w) { return smoothstep(0.0, 0.2, w); }
// How far up through the layer it goes there.
float topOf(float cover) { return ${LOW.toFixed(3)} * mix(0.3, 1.0, cover); }
`;

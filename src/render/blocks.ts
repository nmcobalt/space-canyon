import { BoxGeometry, Color, IcosahedronGeometry, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshLambertMaterial, Quaternion, Vector3, type BufferGeometry, type IUniform, type Texture } from "three";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import type { Brick } from "../core/boxes";
import { KIND } from "../core/houses";
import { hash01 } from "../core/noise";
import { FACE_GLSL, FACE_UNIFORMS } from "./faces";
import { NOISE_GLSL, SKY_GLSL, type LookUniforms } from "./planet";
import { HAZE, WORLD_VERTEX } from "./terrain";

/** What the lamps, windows and signs of a place look like. */
export interface Glow {
  line: string;
  street: string;
  accent: string;
  panes: readonly [string, string, string];
  signs: Texture;
}

const linear = (hex: string): Vector3 => {
  const c = new Color(hex);
  return new Vector3(c.r, c.g, c.b);
};

/** What is different about the blocks of one place, in GLSL. */
export interface Place {
  /** Declarations. They have to bring `uTime` along if there are any. */
  head?: string;
  /** Comes after the surface is known, and may change `ink` and `lamp`. It knows vWp, vOwn (where it is among the other blocks), `gn` (the way out) and `far0` (metres). */
  more?: string;
  /** Comes after the light is summed up. */
  light?: string;
  /** Mixes the air into gl_FragColor. */
  air?: string;
}

/** Thousands of blocks under the open sky or in the giant ship, in its light, haze and shadows. */
export const bricksMaterial = (look: LookUniforms, time: { value: number }, glow: Glow, name: string, { head = "uniform float uTime;", more = "", light = "", air = HAZE("1.0") }: Place = {}, extra: Record<string, IUniform> = {}): MeshLambertMaterial => {
  const m = new MeshLambertMaterial({ flatShading: true });
  const own: Record<string, IUniform> = {
    uTime: time,
    uLine: { value: linear(glow.line) },
    uStreet: { value: linear(glow.street) },
    uAccent: { value: linear(glow.accent) },
    uPane0: { value: linear(glow.panes[0]) },
    uPane1: { value: linear(glow.panes[1]) },
    uPane2: { value: linear(glow.panes[2]) },
    uSigns: { value: glow.signs },
    ...extra,
  };
  m.customProgramCacheKey = () => `bricks-${name}`;
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, look, own);
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        // What it is, a number of its own, its shade, how much its top is pulled in; and its colour.
        attribute vec4 info;
        attribute vec3 paint;
        varying vec3 vWp, vInk, vOwn;
        varying vec2 vAt, vDim;
        flat varying vec4 vInfo;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vec3 h = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        transformed.xz *= 1.0 - info.w * step(0.0, position.y);
        float top = step(0.5, abs(normal.y));
        vec3 R = vec3(normal.z, 0.0, -normal.x), q = transformed * h;
        vAt = top > 0.5 ? q.xz : vec2(dot(q, R), q.y + h.y);
        vDim = top > 0.5 ? h.xz : vec2(dot(h, abs(R)), h.y * 2.0);
        vInfo = vec4(info.xyz, top);
        vInk = paint;`,
      )
      .replace("#include <project_vertex>", `${WORLD_VERTEX}\nvOwn = (instanceMatrix * vec4(transformed, 1.0)).xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vWp, vInk, vOwn;
        varying vec2 vAt, vDim;
        flat varying vec4 vInfo;
        uniform float uHaze, uInside;
        ${SKY_GLSL}
        ${NOISE_GLSL}
        ${head}
        ${FACE_UNIFORMS}
        ${FACE_GLSL}`,
      )
      .replace(
        "#include <color_fragment>",
        `
        vec3 ink = vInk, lamp = vec3(0.0);
        float shine = 0.0, far0 = length(vWp - cameraPosition);
        float grain = far0 < 320.0 ? mix(vnoise(vOwn * 1.7) * 0.6 + vnoise(vOwn * 5.3) * 0.4, 0.5, smoothstep(80.0, 320.0, far0)) : 0.5;
        vec3 gn = inverseTransformDirection(normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))), viewMatrix);
        face(vInfo.x, vInfo.y, vInfo.z, vInfo.w > 0.5, vAt, vDim, grain, ink, lamp, shine);
        ink *= 0.8 + 0.4 * grain;
        ${more}
        diffuseColor.rgb = ink;`,
      )
      .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>\n${light}`)
      .replace(
        "#include <opaque_fragment>",
        air.replace(
          "#include <opaque_fragment>",
          `#include <opaque_fragment>
        if (shine > 0.0) {
          vec3 look2 = normalize(vWp - cameraPosition), b = reflect(look2, gn);
          b.y = abs(b.y);
          gl_FragColor.rgb += shine * skyColor(b) * (0.06 + 0.5 * pow(1.0 - abs(dot(look2, gn)), 4.0)) * (1.0 - uInside);
        }
        gl_FragColor.rgb += lamp;`,
        ),
      );
  };
  return m;
};

const cube = new BoxGeometry(2, 2, 2);
/** Its corners are shared: there are thousands of trees, and flat faces find their own way out. */
const leaf = mergeVertices(new IcosahedronGeometry(1.12, 0).deleteAttribute("uv").deleteAttribute("normal"));
leaf.setAttribute("normal", leaf.getAttribute("position").clone());
const M = new Matrix4();
const Q = new Quaternion();
const P = new Vector3();
const S = new Vector3();
const UP = new Vector3(0, 1, 0);
const INK = new Color();

/**
 * These blocks as one thing to draw, the largest first, so that far away the rest can be left out: `count` is how many
 * are drawn. Trees need a mesh of their own. `ink` gives the colour of each. `z0` is where the group of it stands. `shape` is drawn instead of a block.
 */
export const bricksMesh = (list: readonly Brick[], material: MeshLambertMaterial, ink: (b: Brick, out: Color) => void, z0 = 0, shape?: BufferGeometry): InstancedMesh => {
  const big = (b: Brick): number => b.hx * b.hy + b.hy * b.hz + b.hx * b.hz;
  const all = [...list].sort((a, b) => big(b) - big(a));
  // Its own copy: what is drawn is let go of together with its corners.
  const g = (shape ?? (all[0]?.kind === KIND.tree ? leaf : cube)).clone();
  const [info, paint] = [new Float32Array(all.length * 4), new Float32Array(all.length * 3)];
  const mesh = new InstancedMesh(g, material, all.length);
  all.forEach((b, i) => {
    mesh.setMatrixAt(i, M.compose(P.set(b.x, b.y, b.z - z0), Q.setFromAxisAngle(UP, b.yaw), S.set(b.hx, b.hy, b.hz)));
    const own = hash01(17, Math.floor(b.x * 8), Math.floor(b.y * 8), Math.floor(b.z * 8));
    info.set([b.kind, own, b.tone, b.taper], i * 4);
    ink(b, INK);
    INK.multiplyScalar(0.85 + 0.3 * own).toArray(paint, i * 3);
  });
  g.setAttribute("info", new InstancedBufferAttribute(info, 4));
  g.setAttribute("paint", new InstancedBufferAttribute(paint, 3));
  mesh.computeBoundingSphere();
  mesh.userData = { all: all.length, own: true };
  return mesh;
};

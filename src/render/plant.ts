import { Color, CustomBlending, CylinderGeometry, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, ShaderMaterial, Vector3, type InstancedMesh, type MeshLambertMaterial } from "three";
import type { Brick } from "../core/boxes";
import { KIND } from "../core/houses";
import type { CourseKind } from "../core/course";
import type { Vent } from "../core/plant";
import type { World } from "../core/world";
import { bricksMaterial, bricksMesh } from "./blocks";
import { shipGlow } from "./hull";
import { NOISE_GLSL, type Look, type LookUniforms } from "./planet";

/** What the works around the core are painted with in each place: walls, and steel from dark to light. */
const COATS: Record<CourseKind, { walls: readonly string[]; steel: readonly string[] }> = {
  canyon: { walls: ["#8a4a30", "#a8765a", "#6f5a50", "#b39a80", "#5d4a48", "#9a5f3a"], steel: ["#3c3634", "#5a4c46", "#7d6a5e", "#a08a78", "#c2ad98", "#b5532c"] },
  moon: { walls: ["#8d939b", "#6c737d", "#b4b8bc", "#565d68", "#9c8f80", "#7c858f"], steel: ["#33373e", "#50565f", "#7a818a", "#a4a9ae", "#c9cccd", "#c4722c"] },
  ice: { walls: ["#54697c", "#7d4a3c", "#8798a6", "#3f5163", "#a4b0b8", "#6a7f8f"], steel: ["#2c3944", "#465866", "#6d808e", "#93a4b0", "#c0ccd3", "#c25a2e"] },
  cave: { walls: ["#6a5a48", "#4c5a55", "#7e6a4e", "#3e4644", "#8a7a62", "#5a4538"], steel: ["#2a2c2b", "#45473f", "#66655a", "#87826f", "#a59c82", "#b06a2c"] },
  trench: { walls: ["#6d7480", "#575e6a", "#838a95", "#454b57", "#7a6f6a", "#626c7a"], steel: ["#2c313a", "#454c57", "#666e7a", "#878f9a", "#aab0b8", "#8f4630"] },
  shaft: { walls: ["#6d7480", "#575e6a", "#838a95", "#454b57", "#7a6f6a", "#626c7a"], steel: ["#2c313a", "#454c57", "#666e7a", "#878f9a", "#aab0b8", "#8f4630"] },
};
const FREIGHT = ["#7d3f2c", "#94713a", "#3f5f6b", "#59694f", "#74787c", "#a49e90", "#3b4a5a"];
/** Where there is no air nothing drifts, and no flame burns. */
const AIRLESS: readonly CourseKind[] = ["moon", "trench"];

/** How wide a piece is that is drawn or left out as one, and what part of its distance something is that is too small to see. */
const PIECE = 170;
const SMALL = 0.0021;

/** So many clouds of smoke hang over one chimney. */
const PUFFS = 20;
/** Round things have so many sides. */
const SIDES = 18;

const drum = ((): CylinderGeometry => {
  const g = new CylinderGeometry(1, 1, 2, SIDES, 1).toNonIndexed() as CylinderGeometry;
  g.computeVertexNormals();
  return g;
})();

/** The lamps of the works light the ground floors, and in a closed place all of it a little. */
const MORE = /* glsl */ `
        float foot = max(vWp.y - uFoot, 0.0);
        lamp *= mix(0.7, 1.0, uInside);
        lamp += ink * uStreet * (0.35 * exp(-foot / 9.0) + 0.3 * uInside);
        vec3 toCore = uHeart - vWp;
        float near = length(toCore);
        lamp += ink * vec3(0.3, 0.62, 1.4) * uAlive * max(dot(gn, toCore / near), 0.0) * 2.6 * exp(-near / 130.0);`;

/** The works around the core, as src/core/plant.ts has built them, with their smoke. */
export class PlantView {
  readonly group = new Group();
  private heart = { value: new Vector3() };
  private foot = { value: 0 };
  private alive = { value: 1 };
  private lit = { value: new Color() };
  private dark = { value: new Color() };
  private material: MeshLambertMaterial;
  private smoke: ShaderMaterial;
  private pieces: { mesh: InstancedMesh; sizes: Float32Array }[] = [];
  private at = new Vector3();
  private from = 0;
  private world?: World;

  constructor(look: LookUniforms, private time: { value: number }) {
    this.material = bricksMaterial(look, time, { ...shipGlow(), street: "#ffb060", line: "#ffd9a0", accent: "#d0702c" }, "plant", { head: "uniform float uTime, uFoot, uAlive; uniform vec3 uHeart;", more: MORE }, { uFoot: this.foot, uAlive: this.alive, uHeart: this.heart });
    this.smoke = new ShaderMaterial({
      uniforms: { uTime: time, uLit: this.lit, uDark: this.dark, uHaze: look.uHaze, uHorizon: look.uHorizon },
      transparent: true,
      depthWrite: false,
      // Smoke covers, flames only shine.
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
      vertexShader: /* glsl */ `
        uniform float uTime;
        attribute vec4 spot, how;
        varying vec2 vAt;
        varying vec3 vSay;
        varying float vFar;
        void main() {
          // how: what it is (0 smoke, 1 steam, 2 a flame), which one of them, and two numbers of its own.
          bool fire = how.x > 1.5;
          float age = fract(uTime * (fire ? 0.9 : how.x > 0.5 ? 0.055 : 0.04) + how.y);
          float up = fire ? 8.0 * age : (how.x > 0.5 ? 75.0 : 95.0) * (1.0 - (1.0 - age) * (1.0 - age));
          vec3 at = spot.xyz + vec3(0.0, up, 0.0);
          float drift = fire ? 0.0 : 85.0 * age * age;
          at.xz += vec2(0.82, 0.57) * drift + (how.zw - 0.5) * (fire ? 0.8 : 9.0 * age);
          float size = fire ? spot.w * (2.1 - 1.5 * age) : spot.w * (1.5 + 1.2 * age) + 27.0 * age;
          vec4 e = viewMatrix * vec4(at, 1.0);
          float turn = how.z * 6.28 + (how.w - 0.5) * age * 1.6;
          vec2 q = fire ? position.xy * vec2(1.0, 1.7) : position.xy;
          e.xy += q * size;
          vAt = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * position.xy;
          vSay = vec3(how.x, age, how.z + how.w * 7.0);
          vFar = -e.z;
          gl_Position = projectionMatrix * e;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uLit, uDark, uHorizon;
        uniform float uTime, uHaze;
        varying vec2 vAt;
        varying vec3 vSay;
        varying float vFar;
        ${NOISE_GLSL}
        void main() {
          float r = length(vAt);
          if (r > 1.0) discard;
          float age = vSay.y, t = vFar / uHaze;
          float seen = exp(-t * t * 0.85 - t * 0.28);
          if (vSay.x > 1.5) {
            float a = (1.0 - r) * (1.0 - r) * (1.0 - age) * smoothstep(0.0, 0.15, age);
            gl_FragColor = vec4(mix(vec3(6.0, 2.6, 0.7), vec3(4.0, 0.9, 0.12), age) * a * seen, 0.0);
          } else {
            // Cotton: soft lumps, no grain.
            float lump = vnoise(vec3(vAt * 1.5 + vSay.z * 3.0, age * 2.0)) * 0.65 + vnoise(vec3(vAt * 3.1 + vSay.z * 5.0, age * 3.0)) * 0.35;
            float body = smoothstep(1.0, 0.1, r + (lump - 0.5) * 0.75) * smoothstep(1.0, 0.7, r);
            float a = body * smoothstep(0.0, 0.06, age) * pow(1.0 - age, 1.7) * (vSay.x > 0.5 ? 0.55 : 0.48);
            vec3 c = mix(uDark, uLit, clamp(0.45 + 0.4 * vAt.y + 0.5 * (lump - 0.5), 0.0, 1.0)) * (vSay.x > 0.5 ? 1.0 : 0.62);
            gl_FragColor = vec4(mix(uHorizon, c, seen) * a, a);
          }
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
  }

  setWorld(world: World, look: Look): void {
    this.clear();
    this.world = world;
    const { plant, core, course } = world;
    this.from = course.length - 2600;
    this.heart.value.copy(core.pos);
    this.foot.value = core.foot;
    const { walls, steel } = COATS[world.kind];
    const ink = (b: Brick, out: Color): void => {
      const list = b.kind === KIND.cargo ? FREIGHT : b.kind === KIND.plain ? steel : walls;
      out.set(list[Math.min(list.length - 1, Math.floor(b.tone * list.length))]!);
    };
    const z0 = core.pos.z;
    for (const [all, shape] of [[plant.bricks, undefined], [plant.drums, drum]] as const) {
      const parts = new Map<string, Brick[]>();
      for (const b of all) {
        const key = `${Math.floor((b.x - core.pos.x) / PIECE + 0.5)} ${Math.floor((b.z - z0) / PIECE + 0.5)}`;
        const part = parts.get(key);
        if (part) part.push(b);
        else parts.set(key, [b]);
      }
      for (const list of parts.values()) {
        const mesh = bricksMesh(list, this.material, ink, z0, shape);
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.position.z = z0;
        this.group.add(mesh);
        // The largest come first, just as in `bricksMesh`.
        const big = (b: Brick): number => b.hx * b.hy + b.hy * b.hz + b.hx * b.hz;
        this.pieces.push({ mesh, sizes: Float32Array.from(list, (b) => Math.sqrt(big(b))).sort().reverse() });
      }
    }
    // In a closed place the smoke is lit by lamps, elsewhere by the sky and the sun.
    this.lit.value.set(look.inside ? "#8a7c6c" : look.horizon).lerp(new Color(look.inside ? "#8a7c6c" : "#ffffff"), 0.45);
    this.dark.value.set(look.inside ? "#2c2a28" : look.zenith).lerp(new Color(look.horizon), look.inside ? 0 : 0.45).multiplyScalar(0.7);
    if (!AIRLESS.includes(world.kind) && plant.vents.length) this.group.add(this.clouds(plant.vents));
  }

  private clouds(vents: readonly Vent[]): Mesh {
    const n = vents.length * PUFFS;
    const g = new InstancedBufferGeometry();
    const flat = new PlaneGeometry(2, 2);
    g.setIndex(flat.index);
    g.setAttribute("position", flat.getAttribute("position"));
    const [spot, how] = [new Float32Array(n * 4), new Float32Array(n * 4)];
    vents.forEach((v, i) => {
      for (let k = 0; k < PUFFS; k++) {
        const at = (i * PUFFS + k) * 4;
        const own = (s: number): number => Math.abs(Math.sin((i * 37.1 + k * 12.9 + s) * 43.7)) % 1;
        spot.set([v.x, v.y, v.z, v.r], at);
        how.set([["smoke", "steam", "flame"].indexOf(v.what), (k + 0.5 * own(1)) / PUFFS + own(i), own(2), own(3)], at);
      }
    });
    g.setAttribute("spot", new InstancedBufferAttribute(spot, 4));
    g.setAttribute("how", new InstancedBufferAttribute(how, 4));
    g.instanceCount = n;
    const mesh = new Mesh(g, this.smoke);
    mesh.frustumCulled = false;
    mesh.renderOrder = 3;
    return mesh;
  }

  /** `eye`: where the ship is. */
  update(eye: Vector3): void {
    this.group.visible = -eye.z > this.from;
    if (!this.group.visible) return;
    for (const { mesh, sizes } of this.pieces) {
      const { center, radius } = mesh.boundingSphere!;
      const least = Math.max(0, this.at.copy(center).add(mesh.position).distanceTo(eye) - radius) * SMALL;
      let [a, b] = [0, sizes.length];
      while (a < b) {
        const mid = (a + b) >> 1;
        if (sizes[mid]! > least) a = mid + 1;
        else b = mid;
      }
      mesh.count = a;
    }
    this.alive.value = this.world?.core.alive ? 0.9 + 0.1 * Math.sin(this.time.value * 3) : 0;
  }

  private clear(): void {
    for (const mesh of this.group.children as (Mesh | InstancedMesh)[]) {
      mesh.geometry.dispose();
      if ("isInstancedMesh" in mesh) (mesh as InstancedMesh).dispose();
    }
    this.group.clear();
    this.pieces = [];
  }
}

import { BufferAttribute, BufferGeometry, Color, Matrix4, Mesh, MeshLambertMaterial, Quaternion, Vector3, type Material } from "three";
import { DETAIL_GLSL } from "./detail";
import { NOISE_GLSL, SKY_GLSL, type LookUniforms } from "./planet";
import { HAZE, WORLD_VERTEX } from "./terrain";

/**
 * Painted and rusty things that people built, out in the haze like everything else. Each point has its own colour and
 * light. `own`: the dirt belongs to the thing and not to the place, for things that are drawn from a ship that moves.
 */
export const worksMaterial = (look: LookUniforms, time: { value: number }, own = false): MeshLambertMaterial => {
  const m = new MeshLambertMaterial({ flatShading: true, vertexColors: true });
  m.customProgramCacheKey = () => `works-${own}`;
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, look, { uTime: time });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec2 glow;\nvarying vec2 vGlow;\nvarying vec3 vWp, vAt;")
      .replace("#include <project_vertex>", `${WORLD_VERTEX}\nvGlow = glow;\nvAt = ${own ? "position" : "vWp"};`);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        // How bright it shines by itself, and when it blinks (0: always on).
        varying vec2 vGlow;
        varying vec3 vWp, vAt;
        uniform float uHaze, uTime;
        ${SKY_GLSL}
        ${NOISE_GLSL}
        ${DETAIL_GLSL}`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        vec3 lamp = diffuseColor.rgb * vGlow.x * (vGlow.y > 0.0 ? 0.04 + step(0.8, fract(uTime * 0.6 + vGlow.y)) : 1.0);
        float dirt = vnoise(vAt * vec3(1.1, 0.5, 1.1)) * 0.6 + vnoise(vAt * vec3(3.1, 1.3, 3.1)) * 0.4;
        diffuseColor.rgb *= 0.68 + 0.5 * dirt;
        vec3 gn = inverseTransformDirection(normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))), viewMatrix);
        vec4 feel = touch(vAt, gn, vec3(1.6), length(vWp - cameraPosition) * 0.0016);
        diffuseColor.rgb *= max(1.0 + 0.4 * feel.w, 0.3);`,
      )
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\n        normal = normalize(normal + (viewMatrix * vec4(feel.xyz * 0.22, 0.0)).xyz);")
      .replace("#include <opaque_fragment>", HAZE("1.0").replace("#include <opaque_fragment>", "#include <opaque_fragment>\n        gl_FragColor.rgb += lamp;"));
  };
  return m;
};

type P = readonly [number, number, number];
const v = new Vector3();
const one = new Vector3(1, 1, 1);
const UP = new Vector3(0, 1, 0);

/** Puts many small pieces together into one mesh. */
export class Works {
  private pos: number[] = [];
  private color: number[] = [];
  private glow: number[] = [];
  private m = new Matrix4();
  private ink = new Color();

  /** What `make` adds stands at this place, turned about the vertical. */
  at(x: number, y: number, z: number, yaw: number, make: () => void): void {
    this.turned(new Vector3(x, y, z), new Quaternion().setFromAxisAngle(UP, yaw), make);
  }

  turned(at: Vector3, turn: Quaternion, make: () => void): void {
    const was = this.m;
    this.m = was.clone().multiply(new Matrix4().compose(at, turn, one));
    make();
    this.m = was;
  }

  private face(points: P[], color: string, glow: number, blink: number): void {
    this.ink.set(color);
    for (let i = 1; i + 1 < points.length; i++)
      for (const p of [points[0]!, points[i]!, points[i + 1]!]) {
        v.set(...p).applyMatrix4(this.m);
        this.pos.push(v.x, v.y, v.z);
        this.color.push(this.ink.r, this.ink.g, this.ink.b);
        this.glow.push(glow, blink);
      }
  }

  /** A block by its middle and half its sizes. `taper` pulls the top in. */
  box(x: number, y: number, z: number, hx: number, hy: number, hz: number, color: string, glow = 0, blink = 0, taper = 1): void {
    const c = (sx: number, sy: number, sz: number): P => [x + sx * hx * (sy > 0 ? taper : 1), y + sy * hy, z + sz * hz * (sy > 0 ? taper : 1)];
    const quads: [number, number, number][][] = [
      [[1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]],
      [[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]],
      [[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]],
      [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]],
      [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]],
      [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]],
    ];
    for (const q of quads) this.face(q.map((s) => c(...s)), color, glow, blink);
  }

  /** The corners of a tube round each of these points. Seen from its end they go round to the left. */
  private rings(points: readonly P[], r: number | readonly number[], sides: number): P[][] {
    const all = points.map((p) => new Vector3(...p));
    const [ahead, u, w] = [new Vector3(), new Vector3(), new Vector3()];
    return all.map((p, i): P[] => {
      ahead.copy(all[Math.min(i + 1, all.length - 1)]!).sub(all[Math.max(i - 1, 0)]!).normalize();
      u.crossVectors(ahead, Math.abs(ahead.y) > 0.9 ? w.set(1, 0, 0) : UP).normalize();
      w.crossVectors(u, ahead);
      const k = typeof r === "number" ? r : r[i]!;
      return Array.from({ length: sides }, (_, s) => {
        const a = ((s + 0.5) / sides) * Math.PI * 2;
        const [c, d] = [Math.cos(a) * k, Math.sin(a) * k];
        return [p.x + u.x * c - w.x * d, p.y + u.y * c - w.y * d, p.z + u.z * c - w.z * d];
      });
    });
  }

  /** A tube through these points, closed at both ends. A radius for all, or one for each. */
  pipe(points: readonly P[], r: number | readonly number[], color: string, sides = 6, glow = 0, blink = 0): void {
    const rings = this.rings(points, r, sides);
    for (let i = 1; i < rings.length; i++)
      for (let s = 0; s < sides; s++) {
        const n = (s + 1) % sides;
        this.face([rings[i - 1]![s]!, rings[i - 1]![n]!, rings[i]![n]!, rings[i]![s]!], color, glow, blink);
      }
    this.face([...rings[0]!].reverse(), color, glow, blink);
    this.face(rings.at(-1)!, color, glow, blink);
  }

  /** A bowl that looks along `to`, with a rod to its focus. */
  dish(x: number, y: number, z: number, r: number, to: P, color: string): void {
    const t = new Vector3(...to).normalize();
    const at = (f: number): P => [x + t.x * f, y + t.y * f, z + t.z * f];
    const rings = this.rings([at(-r * 0.35), at(-r * 0.25), at(r * 0.12)], [r * 0.2, r * 0.55, r], 9);
    // Open in front, so both sides of it are seen.
    for (let i = 1; i < rings.length; i++)
      for (let s = 0; s < 9; s++) {
        const q = [rings[i - 1]![s]!, rings[i - 1]![(s + 1) % 9]!, rings[i]![(s + 1) % 9]!, rings[i]![s]!];
        this.face(q, color, 0, 0);
        this.face(q.reverse(), color, 0, 0);
      }
    this.face(rings[0]!, color, 0, 0);
    this.face([...rings[0]!].reverse(), color, 0, 0);
    this.pipe([at(r * 0.12), at(r * 0.8)], r * 0.05, color, 3);
  }

  get empty(): boolean {
    return !this.pos.length;
  }

  mesh(material: Material): Mesh {
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute("color", new BufferAttribute(new Float32Array(this.color), 3));
    g.setAttribute("glow", new BufferAttribute(new Float32Array(this.glow), 2));
    // Flat faces find their own way out; this is only what the program asks for.
    g.setAttribute("normal", new BufferAttribute(new Float32Array(this.pos.length), 3));
    const mesh = new Mesh(g, material);
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  }
}

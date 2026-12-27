import {
  AdditiveBlending,
  AmbientLight,
  BackSide,
  BoxGeometry,
  BufferGeometry,
  Color,
  DoubleSide,
  Group,
  LineBasicMaterial,
  LineLoop,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PerspectiveCamera,
  PointLight,
  RingGeometry,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  type Material,
  type Object3D,
} from "three";
import { sunsOf, type System } from "../core/galaxy";
import { clamp, ease, hash01 } from "../core/noise";
import { worldsOf, type Body } from "../core/worlds";
import { lookAt, NOISE_GLSL } from "./planet";
import { KNOWN, mapOf, SKINS } from "./skins";
import { MOON_GLSL } from "./sky";
import { makeBack, TINT } from "./starmap";

const FOV = 40;
/** How far from the light one stands to look at a place, in radians round it. */
const SIDE = 1.05;

const VERTEX = "varying vec3 vN, vG, vW; void main() { vN = normalize(position); vG = mat3(modelMatrix) * vN; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }";

interface Ball {
  world: Body;
  at: Vector3;
  r: number;
}

/** One star with all its worlds, as a model on a table: near enough to each other to be seen, and all of them big enough. */
export class Orrery {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(FOV, 1, 0.05, 2000);
  private model = new Group();
  private balls: Ball[] = [];
  private spins: { what: Object3D; by: number }[] = [];
  private middle = new Vector3();
  private goal = new Vector3();
  private away = 90;
  private wantAway = 12;
  private yaw = 0;
  private wantYaw = 0;
  private pitch = 0.32;
  private near = 2;
  private v = new Vector3();

  constructor() {
    const lamp = new PointLight("#ffffff", 3.2, 0, 0);
    this.scene.add(makeBack(), this.model, lamp, new AmbientLight("#8fa2d8", 0.5));
  }

  /** Lays out another system. */
  show(s: System): void {
    this.model.traverse((o) => {
      const m = o as Mesh;
      m.geometry?.dispose();
      (m.material as Material | undefined)?.dispose();
    });
    this.model.clear();
    this.balls = [];
    this.spins = [];
    const suns = sunsOf(s);
    suns.forEach((k, i) => {
      const hue = new Color(TINT[k]);
      const r = (k === "D" ? 0.6 : 1.7) * (i ? 0.6 : 1);
      const at = new Vector3(i ? 3.4 : 0, 0, i ? -2.2 : 0);
      const star = new Mesh(new SphereGeometry(r, 40, 24), new MeshBasicMaterial({ color: hue.clone().lerp(new Color("#ffffff"), 0.35).multiplyScalar(2.6) }));
      const halo = new Mesh(new SphereGeometry(r * 3.4, 32, 20), this.glow(hue, 3.4, 0.9));
      star.position.copy(at);
      halo.position.copy(at);
      this.model.add(star, halo);
    });

    let orbit = 6.5;
    const all = worldsOf(s);
    all.forEach((w, i) => {
      const r = w.ground ? clamp(0.75 * Math.sqrt(w.size || 2.8), 0.36, 2.4) : 0.9;
      const parent = w.around ? this.balls.find((b) => b.world.name === w.around) : undefined;
      const at = new Vector3();
      const angle = hash01(6200 + i, s.name.length + Math.round(s.far * 100)) * 0.9 + i * 2.1;
      if (parent) {
        const far = parent.r * 1.15 + r + 0.45;
        // Beside it and a little behind, as `focus` looks at it: in front it would hide the planet.
        const a = Math.atan2(-parent.at.x, -parent.at.z) + SIDE + Math.PI / 2 + 0.5;
        at.set(Math.sin(a) * far, 0.22 * far, Math.cos(a) * far).add(parent.at);
      } else {
        orbit += r + 1.8;
        at.set(Math.cos(angle) * orbit, 0, Math.sin(angle) * orbit);
        this.ring(orbit);
        orbit += r + 1.4;
      }
      this.balls.push({ world: w, at, r });
      const group = new Group();
      group.position.copy(at);
      this.model.add(group);
      if (!w.ground) this.hulk(group);
      else this.ball(group, w, r, s, i);
    });
    this.away = 90;
    this.middle.set(0, 0, 0);
  }

  private ring(r: number): void {
    const points = Array.from({ length: 160 }, (_, i) => new Vector3(Math.cos((i / 80) * Math.PI) * r, 0, Math.sin((i / 80) * Math.PI) * r));
    this.model.add(new LineLoop(new BufferGeometry().setFromPoints(points), new LineBasicMaterial({ color: "#6f86b8", transparent: true, opacity: 0.38, depthWrite: false })));
  }

  /** Light that thins out from the edge of a ball to that of the shell round it, `wide` times as big. */
  private glow(hue: Color, wide: number, power: number, lit = false): ShaderMaterial {
    return new ShaderMaterial({
      side: BackSide,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: { uHue: { value: hue } },
      vertexShader: "varying vec3 vW, vMid; varying float vR; void main() { vMid = modelMatrix[3].xyz; vW = (modelMatrix * vec4(position, 1.0)).xyz; vR = length(position); gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }",
      fragmentShader: `
        varying vec3 vW, vMid; varying float vR; uniform vec3 uHue;
        void main() {
          vec3 ray = normalize(vW - cameraPosition), to = vMid - cameraPosition;
          vec3 closest = ray * dot(to, ray) - to;
          float out2 = (length(closest) / vR * ${wide.toFixed(3)} - 1.0) / ${(wide - 1).toFixed(3)};
          float a = pow(clamp(1.0 - max(out2, 0.0), 0.0, 1.0), 3.0) * ${power.toFixed(2)};
          ${lit ? "a *= smoothstep(-0.45, 0.6, dot(normalize(closest), normalize(-vMid)));" : ""}
          gl_FragColor = vec4(uHue * a, 1.0);
        }`,
    });
  }

  private ball(group: Group, w: Body, r: number, s: System, i: number): void {
    const kind = w.ground!;
    const look = lookAt(kind, sunsOf(s), w.tone);
    const air = kind !== "moon";
    const tilt = new Group();
    tilt.rotation.z = 0.12 + 0.35 * hash01(6300 + i, s.name.length);
    const cover = kind === "moon" || kind === "gas" ? 0 : (w.cover ?? (kind === "canyon" ? 0.2 : 0.36));
    const mesh = new Mesh(
      new SphereGeometry(r, 72, 48),
      new ShaderMaterial({
        uniforms: {
          uStrata: { value: look.strata.map((c) => new Color(c)) },
          uSand: { value: new Color(look.sand) },
          uWater: { value: new Color(look.water) },
          uAir: { value: new Color(look.horizon) },
          uStar: { value: new Color(look.sun) },
          uSeed: { value: 3 + 40 * hash01(6400 + i, Math.round(s.far * 100)) },
          uCover: { value: cover },
          uMap: { value: w.map ? mapOf(w.map) : null },
          uKnown: { value: w.map ? 1 : 0 },
        },
        vertexShader: VERTEX,
        fragmentShader: `
          varying vec3 vN, vG, vW;
          uniform vec3 uStrata[5], uSand, uWater, uAir, uStar; uniform float uSeed, uCover, uKnown; uniform sampler2D uMap;
          vec3 uSun = vec3(0.0, 1.0, 0.0);
          ${NOISE_GLSL}
          ${MOON_GLSL}
          void main() {
            vec3 n = normalize(vN), c = vec3(0.5), lean = vec3(0.0);
            float bump = 0.0, shine = 0.0;
            ${SKINS[kind]}
            ${w.map ? KNOWN : ""}
            vec3 g = normalize(vG);
            vec3 toSun = normalize(-vW), eye = normalize(cameraPosition - vW);
            float up = dot(g, toSun);
            float cloud = 0.0;
            if (uCover > 0.0) {
              vec3 q = n * vec3(3.0, 4.6, 3.0) + uSeed;
              float puff = vnoise(q + vnoise(q * 2.0) * 0.9) * 0.55 + vnoise(q * 3.1) * 0.28 + vnoise(q * 8.0) * 0.17;
              cloud = smoothstep(1.0 - uCover * 1.02, 1.12 - uCover * 0.75, puff + 0.16);
              c = mix(c, vec3(0.95), cloud * 0.92);
              shine *= 1.0 - cloud;
            }
            float day = smoothstep(-0.06, 0.55, up + (bump + dot(lean, toSun) * 0.5) * (1.0 - cloud) * smoothstep(-0.05, 0.3, up));
            vec3 o = c * uStar * (day * 1.55) + c * vec3(0.012, 0.016, 0.03);
            o += uStar * pow(max(dot(reflect(-toSun, g), eye), 0.0), 40.0) * shine * 0.9 * step(0.0, up);
            ${air ? "o += uAir * pow(1.0 - max(dot(g, eye), 0.0), 3.0) * smoothstep(-0.2, 0.4, up) * 0.85;" : ""}
            gl_FragColor = vec4(o, 1.0);
          }`,
      }),
    );
    tilt.add(mesh);
    group.add(tilt);
    this.spins.push({ what: mesh, by: kind === "gas" ? 0.07 : 0.04 });
    if (air) group.add(new Mesh(new SphereGeometry(r * 1.16, 48, 32), this.glow(new Color(look.horizon).lerp(new Color(look.zenith), 0.35), 1.16, 0.75, true)));
    if (!w.rings) return;
    const rings = new Mesh(
      new RingGeometry(r * 1.32, r * 2.3, 128, 1).rotateX(-Math.PI / 2),
      new ShaderMaterial({
        side: DoubleSide,
        transparent: true,
        depthWrite: false,
        uniforms: { uA: { value: new Color(look.strata[1]) }, uB: { value: new Color(look.strata[4]) }, uStar: { value: new Color(look.sun) }, uR: { value: r } },
        vertexShader: "varying vec3 vP, vW, vMid; void main() { vP = position; vMid = modelMatrix[3].xyz; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }",
        fragmentShader: `
          varying vec3 vP, vW, vMid; uniform vec3 uA, uB, uStar; uniform float uR;
          ${NOISE_GLSL}
          void main() {
            float far = length(vP) / uR;
            float grain = 0.35 + 0.45 * vnoise(vec3(far * 24.0, 0.0, 0.0)) + 0.3 * vnoise(vec3(far * 90.0, 3.0, 0.0));
            float a = smoothstep(1.32, 1.42, far) * smoothstep(2.3, 2.2, far) * grain * (1.0 - 0.92 * smoothstep(0.034, 0.02, abs(far - 1.93)));
            vec3 p = vW - vMid, to = normalize(-vMid);
            float along = dot(p, to);
            float lit = along > 0.0 ? 1.0 : smoothstep(0.96, 1.04, length(p - to * along) / uR);
            gl_FragColor = vec4(mix(uA, uB, clamp(grain, 0.0, 1.0)) * uStar * (0.04 + 1.1 * lit), a);
          }`,
      }),
    );
    tilt.add(rings);
  }

  /** The giant ship: a long dark hull with a trench along its back, as small as a toy. */
  private hulk(group: Group): void {
    const paint = (color: string, emissive = "#000000"): MeshLambertMaterial => new MeshLambertMaterial({ color, emissive, flatShading: true });
    const add = (x: number, y: number, z: number, a: number, b: number, c: number, color: string, glow?: string): void => {
      const m = new Mesh(new BoxGeometry(a, b, c), paint(color, glow));
      m.position.set(x, y, z);
      group.add(m);
    };
    for (const s of [-1, 1]) {
      add(s * 0.27, 0, 0, 0.44, 0.34, 3.2, "#8d97a4");
      add(s * 0.42, -0.02, -0.5, 0.5, 0.2, 1.9, "#5c6672");
      add(s * 0.3, 0.05, 1.68, 0.3, 0.24, 0.22, "#39424e", "#7a4a18");
    }
    add(0, -0.1, 0, 0.9, 0.14, 3.0, "#5c6672");
    add(0, 0.02, 0, 0.05, 0.02, 3.1, "#ffb35c", "#c87a30");
    add(0.26, 0.26, 0.9, 0.2, 0.24, 0.5, "#aab4bf", "#1c1408");
    group.rotation.set(0.12, 0.7, 0);
    group.scale.setScalar(0.8);
  }

  /** Looks at one world: lit from the side, with the star not far out of sight. */
  focus(w: Body, now = false): void {
    const b = this.balls.find((x) => x.world === w);
    if (!b) return;
    this.goal.copy(b.at);
    this.near = Math.max(b.r, 0.55);
    this.wantAway = this.near * (w.rings ? 9 : 6.6);
    const toStar = Math.atan2(-b.at.x, -b.at.z) + SIDE;
    // The short way round.
    this.wantYaw = this.yaw + Math.atan2(Math.sin(toStar - this.yaw), Math.cos(toStar - this.yaw));
    if (!now) return;
    this.yaw = this.wantYaw;
  }

  turn(yaw: number, pitch: number): void {
    this.wantYaw += yaw;
    this.pitch = clamp(this.pitch + pitch, -1.3, 1.45);
  }

  zoom(by: number): void {
    this.wantAway = clamp(this.wantAway * by, this.near * 2.4, 120);
  }

  update(dt: number, width: number, height: number, [left, right, below]: [number, number, number]): void {
    for (const s of this.spins) s.what.rotation.y += s.by * dt;
    this.middle.lerp(this.goal, ease(dt, 0.2));
    this.away += (this.wantAway - this.away) * ease(dt, 0.26);
    this.yaw += (this.wantYaw - this.yaw) * ease(dt, 0.2);
    const cam = this.camera;
    cam.aspect = width / height;
    const free = cam.aspect * Math.max(0.3, 1 - left - right);
    const away = this.away * Math.max(1, 1.05 / free);
    const flat = Math.cos(this.pitch) * away;
    cam.position.set(Math.sin(this.yaw) * flat, Math.sin(this.pitch) * away, Math.cos(this.yaw) * flat).add(this.middle);
    cam.lookAt(this.middle);
    cam.setViewOffset(width, height, ((right - left) / 2) * width, (below / 2) * height, width, height);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
  }

  /** Where on the screen the name of a world goes: just under it. */
  project(w: Body): { x: number; y: number; far: number; r: number } {
    const b = this.balls.find((x) => x.world === w)!;
    this.v.copy(b.at).applyMatrix4(this.camera.matrixWorldInverse);
    const far = -this.v.z;
    const r = far > 0.1 ? ((b.r / far) * window.innerHeight) / (2 * Math.tan((FOV * Math.PI) / 360)) : 0;
    this.v.applyMatrix4(this.camera.projectionMatrix);
    return { x: ((this.v.x + 1) / 2) * window.innerWidth, y: ((1 - this.v.y) / 2) * window.innerHeight, far, r };
  }

  /** Every place on show, from the inside out. */
  get worlds(): Body[] {
    return this.balls.map((b) => b.world);
  }

  /** The world under a point of the screen. */
  under(x: number, y: number, reach = 16): Body | undefined {
    let best: Body | undefined;
    let least = Infinity;
    for (const { world } of this.balls) {
      const p = this.project(world);
      if (p.far < 0.1 || Math.hypot(p.x - x, p.y - y) > Math.max(reach, p.r * 1.1) || p.far > least) continue;
      [best, least] = [world, p.far];
    }
    return best;
  }
}

/** The colours of a world for a small round mark beside its name. */
export const swatch = (w: Body, s: System): string => {
  if (!w.ground) return "linear-gradient(#aab4bf, #39424e)";
  const { strata, sand, water } = lookAt(w.ground, sunsOf(s), w.tone);
  const [a, b] = w.ground === "green" ? [sand, water] : w.ground === "canyon" ? [sand, strata[0]] : w.ground === "gas" ? [strata[2], strata[0]] : [strata[4], strata[0]];
  return `radial-gradient(circle at 32% 30%, ${a} 20%, ${b} 90%)`;
};

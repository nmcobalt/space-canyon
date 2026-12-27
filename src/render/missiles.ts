import {
  AdditiveBlending,
  BoxGeometry,
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DynamicDrawUsage,
  Group,
  IcosahedronGeometry,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  Vector3,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Flare } from "../core/flares";
import type { Flight } from "../core/flight";
import type { Missile, MissileEvent, Missiles } from "../core/missiles";
import { FOE_GLOW, mark, placeMark, smokeMaterial } from "./foe";

const MISSILES = 8;
const FLARES = 48;
const LUMPS = 160;
const PUFFS = 900;
/** Metres between two puffs behind a missile, and seconds between two behind a flare. */
const EVERY = 2.6;
const DRIP = 0.07;

interface Puff {
  at: Vector3;
  vel: Vector3;
  age: number;
  life: number;
  size: number;
  /** Above 1 it glows white, at 0 it is smoke. */
  heat: number;
}

const pool = (n: number): Puff[] => Array.from({ length: n }, () => ({ at: new Vector3(), vel: new Vector3(), age: 9, life: 1, size: 1, heat: 0 }));

/** A dart with four fins. Nose along -z. */
const dart = (): BufferGeometry => {
  const parts: BufferGeometry[] = [
    new CylinderGeometry(0.24, 0.24, 2.5, 7).rotateX(Math.PI / 2),
    new ConeGeometry(0.24, 0.8, 7).rotateX(-Math.PI / 2).translate(0, 0, -1.65),
  ];
  for (let i = 0; i < 4; i++) {
    const turn = (i / 4) * Math.PI * 2 + Math.PI / 4;
    parts.push(new BoxGeometry(0.62, 0.05, 0.6).translate(0.45, 0, 0.95).rotateZ(turn));
    parts.push(new BoxGeometry(0.34, 0.05, 0.34).translate(0.32, 0, -0.85).rotateZ(turn));
  }
  return mergeGeometries(parts.map((g) => g.toNonIndexed()));
};

/** Look at this: a triangle that points down at a missile on its way. */
const warning = (): ReturnType<typeof mark> =>
  mark(/* glsl */ `
    float r = max(abs(p.x) * 0.87 + p.y * 0.5, -p.y);
    a = step(abs(r - 0.42), uPx * 2.6);
    ink = step(abs(r - 0.42), uPx * 4.4);`);

/** Draws missiles with their smoke, the flares, and what is left when one goes off. */
export class MissileView {
  readonly group = new Group();
  private bodies: InstancedMesh;
  private fires: InstancedMesh;
  private hearts: InstancedMesh;
  private halos: InstancedMesh;
  /** The fire of a blast, in lumps like that of a ship, and the thin smoke of trails. */
  private fire: InstancedMesh;
  private heat = new InstancedBufferAttribute(new Float32Array(LUMPS), 1).setUsage(DynamicDrawUsage);
  private haze: InstancedMesh;
  /** How thick each puff is, and how much it still glows. */
  private thick = new InstancedBufferAttribute(new Float32Array(PUFFS * 2), 2).setUsage(DynamicDrawUsage);
  private day = { value: 1 };
  private marks = Array.from({ length: 3 }, warning);
  private lumps = pool(LUMPS);
  private puffs = pool(PUFFS);
  private nextLump = 0;
  private nextPuff = 0;
  /** Where the last puff of each was left. */
  private trails = new WeakMap<Missile, Vector3>();
  private drips = new WeakMap<Flare, number>();
  private m = new Matrix4();
  private q = new Quaternion();
  private s = new Vector3();
  private p = new Vector3();
  private n = new Vector3();
  private back = new Vector3();
  private color = new Color();
  private glow = new Color();

  constructor() {
    this.bodies = new InstancedMesh(dart(), new MeshLambertMaterial({ color: "#d8ccd6", emissive: "#4a3346", flatShading: true }), MISSILES);
    this.fires = new InstancedMesh(new IcosahedronGeometry(1, 0), new MeshBasicMaterial({ color: FOE_GLOW }), MISSILES);
    this.hearts = new InstancedMesh(new IcosahedronGeometry(1, 0), new MeshBasicMaterial(), FLARES);
    this.halos = new InstancedMesh(
      new PlaneGeometry(2, 2),
      new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        vertexShader: "varying vec2 p; varying vec3 vC; void main() { p = uv * 2.0 - 1.0; vC = instanceColor; gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0); }",
        fragmentShader: "varying vec2 p; varying vec3 vC; void main() { float r = max(0.0, 1.0 - length(p)); gl_FragColor = vec4(vC * (r * r * 0.3 + pow(r, 6.0) * 0.8), 1.0); }",
      }),
      FLARES,
    );
    const lump = new IcosahedronGeometry(1, 0);
    lump.setAttribute("heat", this.heat);
    this.fire = new InstancedMesh(lump, smokeMaterial(), LUMPS);
    const card = new PlaneGeometry(2, 2);
    card.setAttribute("thick", this.thick);
    this.haze = new InstancedMesh(
      card,
      new ShaderMaterial({
        uniforms: { uDay: this.day },
        transparent: true,
        depthWrite: false,
        vertexShader: "attribute vec2 thick; varying vec2 p, vT; void main() { p = uv * 2.0 - 1.0; vT = thick; gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0); }",
        fragmentShader: /* glsl */ `
          uniform float uDay; varying vec2 p, vT;
          void main() {
            float r = max(0.0, 1.0 - dot(p, p));
            // Lighter at the top, like everything the sky shines on.
            vec3 col = mix(vec3(0.34, 0.30, 0.32), vec3(0.78, 0.72, 0.70), p.y * 0.5 + 0.5) * uDay + vec3(3.0, 0.7, 0.9) * vT.y;
            gl_FragColor = vec4(col, r * vT.x);
          }`,
      }),
      PUFFS,
    );
    for (const mesh of [this.bodies, this.fires, this.hearts, this.fire, this.haze, this.halos]) {
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.count = 0;
      this.group.add(mesh);
    }
    this.hearts.setColorAt(0, this.color);
    this.halos.setColorAt(0, this.color);
    this.group.add(...this.marks);
  }

  clear(): void {
    for (const p of [...this.puffs, ...this.lumps]) p.age = 9;
  }

  private puff(at: Vector3, life: number, size: number, heat: number): Puff {
    const p = this.puffs[this.nextPuff]!;
    this.nextPuff = (this.nextPuff + 1) % PUFFS;
    return this.start(p, at, life, size, heat);
  }

  private lump(at: Vector3, life: number, size: number, heat: number): Puff {
    const p = this.lumps[this.nextLump]!;
    this.nextLump = (this.nextLump + 1) % LUMPS;
    return this.start(p, at, life, size, heat);
  }

  private start(p: Puff, at: Vector3, life: number, size: number, heat: number): Puff {
    p.at.copy(at);
    p.vel.set(0, 2, 0);
    p.age = 0;
    p.life = life;
    p.size = size;
    p.heat = heat;
    return p;
  }

  private burst(at: Vector3, n: number, size: number, speed: number): void {
    this.lump(at, 0.18, size * 1.5, 1.6);
    for (let i = 0; i < n; i++) {
      const far = i / n;
      const p = this.lump(at, 0.4 + Math.random() * 0.6, size * (1 - far * 0.65), 1.25 - Math.random() * 0.3);
      p.vel.set(Math.random() - 0.5, Math.random() - 0.4, Math.random() - 0.5).normalize().multiplyScalar(speed * (0.3 + far));
    }
  }

  event(e: MissileEvent): void {
    if (e.type === "launch") {
      for (let i = 0; i < 8; i++) this.puff(e.from, 0.7 + Math.random() * 0.8, 2 + Math.random() * 1.5, 0.3).vel.set(Math.random() - 0.5, Math.random() * 0.5, Math.random() - 0.5).multiplyScalar(14);
    } else if (e.type === "blast") {
      // One that hits goes off right before the pilot's eyes: there it is the shield that shows it.
      if (e.how === "spent") this.burst(e.at, 6, 1.2, 14);
      else this.burst(e.at, e.how === "hit" ? 12 : 20, e.how === "hit" ? 1.8 : 3, 30);
    }
  }

  update(dt: number, missiles: Missiles, player: Flight, eye: Vector3, view: Quaternion, pixel: number, t01: number, time: number, dark: boolean): void {
    this.day.value += ((dark ? 0.18 : 1) - this.day.value) * Math.min(1, dt * 4);
    const list = missiles.list.slice(0, MISSILES);
    this.bodies.count = this.fires.count = list.length;
    for (const o of this.marks) o.visible = false;
    let shown = 0;
    list.forEach((m, i) => {
      this.p.lerpVectors(m.wasPos, m.pos, t01);
      this.bodies.setMatrixAt(i, this.m.compose(this.p, m.quat, this.s.setScalar(1.25)));
      this.back.set(0, 0, 1).applyQuaternion(m.quat);
      const far = this.p.distanceTo(eye);
      this.n.copy(this.p).addScaledVector(this.back, 1.9);
      const flick = 0.85 + 0.3 * Math.sin(time * 71 + m.nth * 2);
      const wide = 0.32 + far / 260;
      this.fires.setMatrixAt(i, this.m.compose(this.n, m.quat, this.s.set(wide, wide, (1.1 + far / 200) * flick)));
      // Smoke at even steps along its way, however fast it is.
      let last = this.trails.get(m);
      if (!last) this.trails.set(m, (last = this.n.clone()));
      for (let gap = last.distanceTo(this.n), k = 0; gap > EVERY && k < 24; gap -= EVERY, k++) {
        last.lerp(this.n, EVERY / gap);
        this.puff(last, 1.1 + Math.random() * 0.5, 1.5 + Math.random() * 0.7, 0.7);
      }
      if (!m.homing || !player.alive || shown >= this.marks.length) return;
      this.s.copy(this.p).sub(eye);
      if (this.s.dot(this.back.set(0, 0, -1).applyQuaternion(view)) < 0) return;
      placeMark(this.marks[shown]!, this.p, view, Math.max(3, far * pixel * 24), far, pixel);
      this.marks[shown++]!.material.uniforms.uColor!.value = MissileView.RED;
    });

    const flares = player.flares.burning.slice(-FLARES);
    const [r, g, b] = player.loadout.decoy.glow;
    this.glow.setRGB(r, g, b);
    this.hearts.count = this.halos.count = flares.length;
    flares.forEach((f, i) => {
      const far = f.pos.distanceTo(eye);
      // They catch, burn unsteadily, and die down at the end.
      const power = Math.min(1, f.age * 12) * Math.min(1, (f.life - f.age) * 2.5) * (0.82 + 0.18 * Math.sin(time * 47 + f.nth * 1.9));
      this.hearts.setMatrixAt(i, this.m.compose(f.pos, this.q.identity(), this.s.setScalar((0.16 + far / 420) * (0.4 + 0.6 * power))));
      this.hearts.setColorAt(i, this.color.copy(this.glow).multiplyScalar(0.4 + 1.1 * power));
      // Small while it is still beside the ship: its light must not fill the window.
      this.halos.setMatrixAt(i, this.m.compose(f.pos, view, this.s.setScalar((2.6 + far / 30) * Math.min(1, far / 16))));
      this.halos.setColorAt(i, this.color.copy(this.glow).multiplyScalar(0.55 * power));
      const wait = (this.drips.get(f) ?? 0.12) - dt;
      this.drips.set(f, wait < 0 ? DRIP : wait);
      if (wait < 0 && f.life - f.age > 0.3) this.puff(f.pos, 0.7 + (f.nth % 4) * 0.12, 0.75 + (f.nth % 3) * 0.15, 0.15);
    });

    // It moves on, slows down, and says how much of its life is over.
    const go = (p: Puff): number => {
      p.age += dt;
      p.at.addScaledVector(p.vel, dt);
      p.vel.multiplyScalar(Math.exp(-dt * 3));
      return p.age / p.life;
    };
    let c = 0;
    for (const p of this.puffs) {
      if (p.age >= p.life) continue;
      const t = go(p);
      // Flying through it, it must not blind the pilot.
      const thick = 0.42 * (1 - t) * Math.min(1, Math.max(0, p.at.distanceTo(eye) - 3) / 22);
      if (t >= 1 || thick < 0.01) continue;
      this.thick.setXY(c, thick, p.heat * (1 - t) ** 9);
      this.haze.setMatrixAt(c++, this.m.compose(p.at, view, this.s.setScalar(p.size * (0.45 + 0.75 * Math.sqrt(t)))));
    }
    this.haze.count = c;
    let n = 0;
    this.lumps.forEach((p, i) => {
      if (p.age >= p.life) return;
      const t = go(p);
      if (t >= 1) return;
      const size = p.size * Math.min(1, 0.35 + p.age * 9) * Math.sqrt(1 - t * t) * Math.min(1, Math.max(0, p.at.distanceTo(eye) - 4) / 8);
      if (size < 0.01) return;
      this.heat.setX(n, p.heat * (1 - t) ** 1.2);
      this.fire.setMatrixAt(n++, this.m.compose(p.at, this.q.setFromAxisAngle(this.n.set(0.6, 0.8, 0), i * 1.7 + p.age), this.s.set(size, size * (0.7 + (i % 5) * 0.08), size * (0.8 + (i % 3) * 0.15))));
    });
    this.fire.count = n;
    for (const mesh of [this.bodies, this.fires, this.hearts, this.fire, this.haze, this.halos]) mesh.instanceMatrix.needsUpdate = true;
    this.hearts.instanceColor!.needsUpdate = this.halos.instanceColor!.needsUpdate = this.heat.needsUpdate = this.thick.needsUpdate = true;
  }

  private static readonly RED = new Color("#ff5b45");
}

import {
  AdditiveBlending,
  BoxGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Quaternion,
  RingGeometry,
  ShaderMaterial,
  TetrahedronGeometry,
  Vector3,
} from "three";
import { hash01 } from "../core/noise";
import { Core } from "../core/reactor";
import { boxesGeometry } from "./hull";
import { NOISE_GLSL } from "./planet";
import { Works } from "./works";

const SHARDS = 90;
/** Seconds its end takes. */
const BLAST = 4.5;

/** The end of the way: the wall across it, the core on its mast, the light above it, and what is left after the blast. */
export class CoreView {
  readonly group = new Group();
  private solid = new Group();
  private live = new Group();
  private cage = new Group();
  private orb: Mesh<IcosahedronGeometry, ShaderMaterial>;
  private beam: Mesh<CylinderGeometry, ShaderMaterial>;
  private flash: Mesh<IcosahedronGeometry, MeshBasicMaterial>;
  private rings: Mesh<RingGeometry, MeshBasicMaterial>[] = [];
  private shards: InstancedMesh;
  private core?: Core;
  private age = 99;
  private hit = 0;
  private m = new Matrix4();
  private q = new Quaternion();
  private p = new Vector3();
  private s = new Vector3();
  private axis = new Vector3();
  private static readonly WHOLE = new Color(0.55, 1.5, 4.2);
  private static readonly BROKEN = new Color(5, 1.5, 0.35);

  constructor(
    private block: MeshLambertMaterial,
    private works: MeshLambertMaterial,
  ) {
    // Something hot behind a skin that boils: bright veins, dark scales, a glowing rim.
    this.orb = new Mesh(
      new IcosahedronGeometry(8.4, 5),
      new ShaderMaterial({
        uniforms: { uColor: { value: new Color() }, uTime: { value: 0 }, uWild: { value: 0 } },
        vertexShader: "varying vec3 vP, vN, vE; void main() { vP = position / 8.4; vec4 e = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normalize(position); vE = -e.xyz; gl_Position = projectionMatrix * e; }",
        fragmentShader: /* glsl */ `
          uniform vec3 uColor; uniform float uTime, uWild;
          varying vec3 vP, vN, vE;
          ${NOISE_GLSL}
          void main() {
            vec3 p = vP * 3.2 + vec3(0.0, uTime * 0.35, 0.0);
            p += (vnoise(p * 1.4 + uTime * 0.3) - 0.5) * 1.6;
            float vein = 1.0 - abs(vnoise(p) * 2.0 - 1.0);
            vein = pow(max(vein, 0.0), 5.0) + 0.6 * pow(max(1.0 - abs(vnoise(p * 2.7 + 9.0) * 2.0 - 1.0), 0.0), 9.0);
            float rim = pow(max(1.0 - max(dot(normalize(vN), normalize(vE)), 0.0), 0.0), 2.2);
            gl_FragColor = vec4(uColor * (0.24 + vein * (0.9 + uWild * 0.7) + rim * 0.8) + vec3(0.5) * vein * vein, 1.0);
          }`,
      }),
    );
    const plate = new MeshLambertMaterial({ color: "#8d93a3", emissive: "#1b2436", flatShading: true });
    const dark = new MeshLambertMaterial({ color: "#3d414c", emissive: "#10141f", flatShading: true });
    // Claws that hold it from above and below, and a belt that turns.
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      for (const up of [-1, 1]) {
        const claw = new Mesh(new BoxGeometry(2.2, 11, 2.6), plate);
        claw.position.set(Math.cos(a) * 9.6, up * 8.2, Math.sin(a) * 9.6);
        claw.rotation.set(0, -a, up * 0.62, "YXZ");
        claw.castShadow = true;
        this.live.add(claw);
      }
      const link = new Mesh(new BoxGeometry(3, 2.4, 7.4), dark);
      link.position.set(Math.cos(a) * 12, 0, Math.sin(a) * 12);
      link.rotation.y = -a;
      this.cage.add(link);
    }
    for (const up of [-1, 1]) {
      const cap = new Mesh(new CylinderGeometry(up > 0 ? 1.6 : 6, up > 0 ? 6 : 4, 4, 6), dark);
      cap.position.y = up * 13;
      this.live.add(cap);
    }
    // Struts from cap to cap outside the claws, coils round both caps, and a second belt at a slant.
    const w = new Works();
    for (let i = 0; i < 6; i++) {
      const a = ((i + 0.5) / 6) * Math.PI * 2;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      w.pipe([[5, 13.5], [10.5, 9], [12.6, 4.5]].map(([r, y]) => [c * r!, y!, s * r!] as const), 0.42, "#8d93a3", 5);
      w.pipe([[4, -13.5], [10.5, -9], [12.6, -4.5]].map(([r, y]) => [c * r!, y!, s * r!] as const), 0.42, "#8d93a3", 5);
      for (const y of [4.5, -4.5]) w.box(c * 12.6, y, s * 12.6, 0.75, 0.75, 0.75, "#5fb4ff", 1.6, 0.05 + ((i + (y > 0 ? 0 : 3)) % 6) / 6);
    }
    const hoop = (y: number, r: number, thick: number, color: string): void => {
      for (let i = 0; i < 12; i++) w.at(0, y, 0, (i / 12) * Math.PI * 2, () => w.box(r, 0, 0, thick, thick, r * 0.268, color));
    };
    for (const y of [11.6, 12.8, 14]) hoop(y, 6.2 - (y - 11.6) * 0.7, 0.42, "#b07a3c");
    for (const y of [-11.8, -13, -14.2]) hoop(y, 6.1 + (y + 11.8) * 0.5, 0.42, "#b07a3c");
    this.live.add(w.mesh(works));
    this.beam = new Mesh(
      new CylinderGeometry(1.4, 1.4, 900, 10, 1, true).translate(0, 465, 0),
      new ShaderMaterial({
        uniforms: { uColor: { value: new Color() } },
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        blending: AdditiveBlending,
        vertexShader: "varying float vY; void main() { vY = uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
        fragmentShader: "uniform vec3 uColor; varying float vY; void main() { float a = (1.0 - vY) * (1.0 - vY); gl_FragColor = vec4(uColor * a * 0.35, a); }",
      }),
    );
    this.beam.frustumCulled = false;
    this.live.add(this.orb, this.cage, this.beam);

    const glare = (): MeshBasicMaterial => new MeshBasicMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide });
    this.flash = new Mesh(new IcosahedronGeometry(1, 2), glare());
    for (let i = 0; i < 2; i++) this.rings.push(new Mesh(new RingGeometry(0.955, 1, 72), glare()));
    this.shards = new InstancedMesh(new TetrahedronGeometry(1), dark, SHARDS);
    this.shards.instanceMatrix.setUsage(DynamicDrawUsage);
    this.shards.frustumCulled = false;
    this.group.add(this.solid, this.live, this.flash, ...this.rings, this.shards);
  }

  setCore(core: Core): void {
    this.core = core;
    this.age = 99;
    this.hit = 0;
    for (const mesh of this.solid.children as Mesh[]) mesh.geometry.dispose();
    this.solid.clear();
    // The very boxes that can be hit.
    const mesh = new Mesh(boxesGeometry([...core.wall, ...core.ring, ...core.mast], core.pos.z), this.block);
    mesh.castShadow = mesh.receiveShadow = true;
    this.solid.add(mesh, this.place(core));
    this.solid.position.z = core.pos.z;
    for (const o of [this.live, this.flash, ...this.rings]) o.position.copy(core.pos);
    this.update(0, 0, new Quaternion());
  }

  /** Cables over the ground with pulses that run to the core, and lamps that show where the openings are. */
  private place(core: Core): Mesh {
    const { course, pos } = core;
    const w = new Works();
    core.piers.forEach((b, i) => {
      const a = Math.atan2(b.x - pos.x, b.z - pos.z);
      const far = Math.hypot(b.x - pos.x, b.z - pos.z) - b.hz;
      for (const side of [-1, 1]) {
        const line: [number, number, number][] = [];
        for (let r = 8; r <= far; r += 11.9) {
          const [x, z] = [pos.x + Math.sin(a) * r + Math.cos(a) * side * 1.3, Math.cos(a) * r - Math.sin(a) * side * 1.3];
          line.push([x, course.ground(x, 1e4, pos.z + z) + 0.35, z]);
        }
        w.pipe(line, 0.5, "#4a525e", 6);
        line.forEach(([x, y, z], n) => {
          if (side > 0 || n === 0) return;
          const [mx, mz] = [x + Math.cos(a) * 1.3, z - Math.sin(a) * 1.3];
          w.at(mx, y, mz, a, () => {
            w.box(0, 0, 0, 2.3, 0.75, 0.8, "#6b7480", 0, 0, 0.8);
            w.box(0, 0.8, 0, 1.3, 0.12, 0.35, "#5fb4ff", 3.2, 0.01 + ((n * 0.09 + i * 0.37) % 1));
          });
        });
      }
      w.at(b.x, b.y, b.z - pos.z, b.yaw, () => {
        for (const x of [-1, 1])
          for (const z of [-1, 1]) {
            // A post up each corner with a chain of lamps.
            w.box(x * (b.hx - 0.7), 0, z * (b.hz + 0.25), 0.8, b.hy, 0.3, "#39414c");
            for (let y = -0.55; y < 0.95; y += 0.21) w.box(x * (b.hx - 0.7), y * b.hy, z * (b.hz + 0.6), 0.42, 1.3, 0.12, "#bfe2ff", 1.7);
          }
        // Ducts and coolers on the inner and the outer face, and a low wall along the top.
        for (const z of [-1, 1]) {
          for (const x of [-0.45, 0, 0.45]) w.pipe([[x * b.hx, -b.hy, z * (b.hz + 0.4)], [x * b.hx, b.hy * 0.62, z * (b.hz + 0.4)], [x * b.hx, b.hy * 0.7, z * (b.hz - 0.8)]], 0.55, "#7d8792", 6);
          w.box(0, b.hy * 0.16, z * (b.hz + 0.6), b.hx * 0.62, 1.1, 0.5, "#9a5a34");
          w.box(0, b.hy + 0.5, z * (b.hz - 0.4), b.hx, 0.5, 0.35, "#58616d");
        }
      });
    });
    return w.mesh(this.works);
  }

  struck(): void {
    this.hit = 1;
  }

  blow(): void {
    this.age = 0;
  }

  update(dt: number, time: number, view: Quaternion): void {
    const { core } = this;
    if (!core) return;
    this.age += dt;
    this.hit = Math.max(0, this.hit - dt * 7);
    this.live.visible = core.alive;
    const part = core.health / Core.HEALTH;
    if (core.alive) {
      const c = (this.orb.material.uniforms.uColor!.value as Color).lerpColors(CoreView.BROKEN, CoreView.WHOLE, part);
      this.beam.material.uniforms.uColor!.value.copy(c);
      c.multiplyScalar(0.75 + 0.25 * Math.sin(time * (3 + 9 * (1 - part))) + this.hit * 1.6);
      this.orb.material.uniforms.uTime!.value = time;
      this.orb.material.uniforms.uWild!.value = 1 - part + this.hit;
      this.orb.scale.setScalar(1 + this.hit * 0.06);
      this.orb.rotation.y = time * 0.4;
      this.cage.rotation.y = -time * (0.5 + 1.5 * (1 - part));
    }
    const on = this.age < BLAST;
    this.flash.visible = this.shards.visible = on;
    for (const r of this.rings) r.visible = on;
    if (!on) return;
    const t = this.age;
    this.flash.scale.setScalar(10 + 44 * (1 - Math.exp(-t * 6)));
    this.flash.material.color.setRGB(5, 2.6, 1.1).multiplyScalar(Math.exp(-t * 4.2));
    this.rings.forEach((r, i) => {
      r.scale.setScalar(12 + (i ? 150 : 230) * (1 - Math.exp(-t * (i ? 1.6 : 2.4))));
      r.material.color.setRGB(1.2, 1.7, 3.4).multiplyScalar(Math.exp(-t * 2.2) * 1.4);
      if (i) r.quaternion.copy(view);
      else r.rotation.set(-Math.PI / 2, 0, 0);
    });
    for (let i = 0; i < SHARDS; i++) {
      const a = hash01(1, i) * Math.PI * 2;
      const up = hash01(2, i) * 1.5 - 0.35;
      const v = 30 + hash01(3, i) ** 2 * 120;
      const go = (1 - Math.exp(-t * 0.9)) / 0.9;
      this.p.set(Math.cos(a) * v * go, up * v * go - 11 * t * t, Math.sin(a) * v * go).add(core.pos);
      const size = this.p.y < core.foot ? 0 : (0.8 + hash01(4, i) * 3) * Math.min(1, (BLAST - t) * 1.5);
      this.q.setFromAxisAngle(this.axis.set(Math.cos(a), 0.4, Math.sin(a)).normalize(), t * (2 + 7 * hash01(5, i)));
      this.shards.setMatrixAt(i, this.m.compose(this.p, this.q, this.s.setScalar(size)));
    }
    this.shards.instanceMatrix.needsUpdate = true;
  }
}

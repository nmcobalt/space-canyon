import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  IcosahedronGeometry,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  Vector3,
} from "three";
import { ASSIST, type Flight } from "../core/flight";
import { smoothstep } from "../core/noise";
import type { World } from "../core/world";
import { BLACK, METAL, skin } from "./kit";
import type { LookUniforms } from "./planet";
import { meshOf, plating, Yard } from "./yard";

/** Everything that shoots at you glows in this colour, and nothing else does. */
export const FOE = "#ff4fd8";
export const FOE_GLOW = new Color(4.2, 0.55, 3.1);

/**
 * The Shrike: a hooked beak between two wings that reach forward. Nose along -z. Each part is a piece of its own, around
 * its own middle, because every part can come off.
 */
const buildShip = (look: LookUniforms): Group => {
  const ship = new Group();
  const hull = skin("#c6cad6", 0.42, 0.25, 0.5);
  const dark = skin("#4c5063", 0.5, 0.4, 0.4);
  const paint = skin("#a83392", 0.45, 0.15, 0.6);
  const body = plating(0.14, look);
  const glow = new MeshBasicMaterial({ vertexColors: true, side: DoubleSide });
  const light = FOE_GLOW.clone().multiplyScalar(0.75);
  const part = (seed: number, only: 1 | -1 | 0, make: (y: Yard) => void): void => {
    const y = new Yard(seed, undefined, false, only);
    make(y);
    const mesh = meshOf(y.finish(), body, glow);
    mesh.receiveShadow = false;
    mesh.geometry.computeBoundingBox();
    const at = mesh.geometry.boundingBox!.getCenter(new Vector3());
    for (const m of [mesh, ...mesh.children] as Mesh[]) m.geometry.translate(-at.x, -at.y, -at.z);
    mesh.position.copy(at);
    ship.add(mesh);
  };

  part(3, 0, (y) => {
    y.block([[0, -0.55, -5.4], [-0.5, -0.35, -2.6], [0.5, -0.35, -2.6], [0, 0.55, -2.2], [-0.95, 0, -0.4], [0.95, 0, -0.4], [0, 0.85, -0.4], [0, -0.7, -0.6]], hull, { size: 1, tone: (p) => (p.z < -3.9 ? dark : undefined) });
    // Two slits it looks through.
    for (const s of [1, -1])
      y.on([s * 0.2, 3, -3.3], [0, -1, 0], [0, 0, -1], () => {
        y.box(0, 0, 0.12, 0.62, 0.05, BLACK, 0.015, 0.03, -0.02);
        y.at(0, 0.12, 0.035, 0, 0, 0, () => y.shine([[0, 0, 1], [0.04, 0, 0.8]], light, 6));
      });
  });
  part(4, 0, (y) => {
    y.block([[-0.95, 0, -0.4], [0.95, 0, -0.4], [0, 0.85, -0.4], [0, -0.7, -0.6], [-0.7, 0.4, 2.6], [0.7, 0.4, 2.6], [-0.6, -0.4, 2.4], [0.6, -0.4, 2.4]], dark, { size: 0.8, busy: 0.5 });
    y.block([[-0.07, 0.6, 0.7], [0.07, 0.6, 0.7], [-0.07, 0.4, 2.6], [0.07, 0.4, 2.6], [0, 2.1, 3.1], [0, 2, 2.5]], paint, { size: 0.8, bevel: 0.02 });
    y.sides(() => y.pipe([[0.42, 0.66, -0.3], [0.5, 0.72, 0.6], [0.55, 0.5, 2.5]], 0.05, METAL, 5));
    y.at(0, 0, 2.5, 0, 0, 0, () => y.box(0, 0, 0.7, 0.45, 0.12, BLACK, 0.03));
  });
  part(5, 0, (y) => {
    y.block([[0, 0.5, -2.5], [-0.32, 0.45, -1.5], [0.32, 0.45, -1.5], [0, 0.98, -1], [0, 0.95, 0], [-0.3, 0.6, 0], [0.3, 0.6, 0]], paint, { size: 0.7 });
    y.bar([[0, 0.55, -2.45], [0, 1, -1], [0, 0.97, 0.05]], 0.09, 0.07, dark, 0.02, [0, 1, 0]);
  });
  for (const s of [1, -1] as const) {
    part(6, s, (y) => {
      y.plate([[0.7, 0, -0.3], [0.7, 0, 2.2], [2.6, 0.75, -0.1], [2.6, 0.75, 1.6]], 0.09, hull, { size: 0.9, busy: 0.3, tone: (p) => (p.z > 1.35 ? dark : undefined) });
      y.pair([[2.6, 0.84, -0.1], [2.6, 0.66, -0.1], [2.6, 0.84, 1.6], [2.6, 0.66, 1.6], [4.2, -0.75, -3.1], [4.05, -0.7, -2.2], [4.25, -0.7, -2.2]], paint, { size: 0.9, tone: (p) => (p.z < -1.7 ? dark : undefined) });
      y.bar([[2.6, 0.78, -0.15], [2.6, 0.78, 1.65]], 0.24, 0.2, dark, 0.05, [0.3, 1, 0]);
      y.gun(1.95, 0.12, 0.1, 2.3, 0.075, 0.32);
      y.at(1.95, 0.12, -2.21, 0, 180, 0, () => y.shine([[0, 0, 1], [0.055, 0, 0.7]], light, 8));
    });
    part(7, s, (y) => y.engine(1.25, -0.2, 3.02, 0.56, 2.4, dark, hull, light, 10));
  }
  return ship;
};

/** Two ribbons of light behind the engines: they show from far away where it is and where it came from. */
class Trail {
  readonly mesh: Mesh;
  private static readonly N = 30;
  private points: Vector3[][] = [[], []];
  private pos = new Float32Array(Trail.N * 4 * 3);
  private fade = new Float32Array(Trail.N * 4);
  private geo = new BufferGeometry();
  private along = new Vector3();
  private side = new Vector3();
  private head = new Vector3();

  constructor() {
    const { N } = Trail;
    const index: number[] = [];
    for (let k = 0; k < 2; k++)
      for (let i = 0; i < N - 1; i++) {
        const a = (k * N + i) * 2;
        index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    this.geo.setIndex(index);
    this.geo.setAttribute("position", new BufferAttribute(this.pos, 3).setUsage(DynamicDrawUsage));
    this.geo.setAttribute("fade", new BufferAttribute(this.fade, 1).setUsage(DynamicDrawUsage));
    this.mesh = new Mesh(
      this.geo,
      new ShaderMaterial({
        uniforms: { uColor: { value: FOE_GLOW } },
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        side: DoubleSide,
        vertexShader: "attribute float fade; varying float vF; void main() { vF = fade; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
        fragmentShader: "uniform vec3 uColor; varying float vF; void main() { float a = vF * vF; gl_FragColor = vec4(uColor * a * 0.55, a); }",
      }),
    );
    this.mesh.frustumCulled = false;
  }

  reset(): void {
    this.points = [[], []];
  }

  update(at: Vector3, quat: Quaternion, eye: Vector3, power: number): void {
    const { N } = Trail;
    this.points.forEach((line, k) => {
      this.head.set(k ? 1.25 : -1.25, -0.2, 3.1).applyQuaternion(quat).add(at);
      if (!line.length) for (let i = 0; i < N; i++) line.push(this.head.clone());
      if (line[1]!.distanceToSquared(this.head) > 9) line.unshift(line.pop()!.copy(this.head));
      line[0]!.copy(this.head);
      for (let i = 0; i < N; i++) {
        const p = line[i]!;
        this.along.copy(line[Math.max(0, i - 1)]!).sub(line[Math.min(N - 1, i + 1)]!);
        this.side.copy(p).sub(eye);
        const far = this.side.length();
        const t = 1 - i / (N - 1);
        this.side.cross(this.along).addScalar(1e-5).normalize().multiplyScalar((0.16 + far * 0.0011) * t);
        const v = (k * N + i) * 2;
        p.toArray(this.pos, v * 3);
        p.toArray(this.pos, v * 3 + 3);
        for (let c = 0; c < 3; c++) {
          this.pos[v * 3 + c]! += this.side.getComponent(c);
          this.pos[v * 3 + 3 + c]! -= this.side.getComponent(c);
        }
        // Flying through it, it would fill the view.
        this.fade[v] = this.fade[v + 1] = t * power * smoothstep(8, 40, far);
      }
    });
    this.geo.attributes.position!.needsUpdate = true;
    this.geo.attributes.fade!.needsUpdate = true;
  }
}

interface Puff {
  at: Vector3;
  vel: Vector3;
  age: number;
  /** Seconds it lasts, how big it gets, and how hot it starts: above 1 it glows white, at 0 it is smoke. */
  life: number;
  size: number;
  heat: number;
}

/** Lumps of fire that cool down to smoke: `heat` above 1 is white, at 0 it is dark. */
export const smokeMaterial = (): ShaderMaterial =>
  new ShaderMaterial({
    vertexShader: /* glsl */ `
      attribute float heat; varying float vH; varying vec3 vW;
      void main() {
        vH = heat;
        vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vW = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      varying float vH; varying vec3 vW;
      void main() {
        vec3 n = normalize(cross(dFdx(vW), dFdy(vW)) + 1e-6);
        float up = n.y * 0.5 + 0.5;
        float h = vH + (up - 0.5) * -0.22 + n.x * 0.08;
        vec3 smoke = mix(vec3(0.04, 0.022, 0.028), vec3(0.17, 0.10, 0.09), up);
        vec3 col = mix(smoke, vec3(0.75, 0.05, 0.015), smoothstep(0.08, 0.35, h));
        col = mix(col, vec3(2.2, 0.42, 0.03), smoothstep(0.35, 0.65, h));
        col = mix(col, vec3(5.0, 3.2, 1.4), smoothstep(0.75, 1.15, h));
        gl_FragColor = vec4(col, 1.0);
      }`,
  });

/** What is left of it: a burst of fire, its own parts tumbling into the canyon, and the smoke they leave. */
export class Wreck {
  readonly group = new Group();
  private static readonly N = 90;
  private parts: { mesh: Mesh; vel: Vector3; axis: Vector3; spin: number; puff: number }[] = [];
  private age = 99;
  private puffs: Puff[] = [];
  private cloud: InstancedMesh;
  private heat = new InstancedBufferAttribute(new Float32Array(Wreck.N), 1).setUsage(DynamicDrawUsage);
  private next = 0;
  private m = new Matrix4();
  private q = new Quaternion();
  private s = new Vector3();
  private n = new Vector3();

  constructor(private model: Group) {
    const geo = new IcosahedronGeometry(1.1, 0);
    geo.setAttribute("heat", this.heat);
    // Fire and smoke are the same lumps, at different heat.
    this.cloud = new InstancedMesh(
      geo,
      smokeMaterial(),
      Wreck.N,
    );
    this.cloud.instanceMatrix.setUsage(DynamicDrawUsage);
    this.cloud.frustumCulled = false;
    this.cloud.count = 0;
    for (let i = 0; i < Wreck.N; i++) this.puffs.push({ at: new Vector3(), vel: new Vector3(), age: 9, life: 1, size: 1, heat: 0 });
    this.group.add(this.cloud);
  }

  private puff(at: Vector3, life: number, size: number, heat: number): Puff {
    const p = this.puffs[this.next]!;
    this.next = (this.next + 1) % Wreck.N;
    p.at.copy(at);
    p.vel.set(0, 3, 0);
    p.age = 0;
    p.life = life;
    p.size = size;
    p.heat = heat;
    return p;
  }

  blow(at: Vector3, quat: Quaternion, vel: Vector3, out: Vector3): void {
    this.clear();
    const model = this.model.clone();
    model.position.copy(at);
    model.quaternion.copy(quat);
    model.updateMatrixWorld(true);
    for (const mesh of [...model.children] as Mesh[]) {
      const v = mesh.position.clone().normalize().applyQuaternion(quat).multiplyScalar(10 + Math.random() * 16);
      v.addScaledVector(vel, 0.55 + Math.random() * 0.25).addScaledVector(out, 8 + Math.random() * 8);
      v.y += 6 + Math.random() * 10;
      this.group.attach(mesh);
      const axis = new Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
      this.parts.push({ mesh, vel: v, axis, spin: 4 + Math.random() * 9, puff: Math.random() * 0.05 });
    }
    this.age = 0;
    // A white heart, then lumps thrown out of it, the small ones farthest.
    this.puff(at, 0.22, 7.5, 1.6).vel.copy(vel).multiplyScalar(0.5);
    for (let i = 0; i < 26; i++) {
      const far = i / 25;
      const p = this.puff(at, 0.45 + Math.random() * 0.55, 4.2 - far * 2.8, 1.25 - Math.random() * 0.25);
      p.vel.set(Math.random() - 0.5, Math.random() - 0.4, Math.random() - 0.5).normalize().multiplyScalar(10 + far * 34);
      p.at.addScaledVector(p.vel, 0.04);
      p.vel.addScaledVector(vel, 0.45).addScaledVector(out, 8);
    }
  }

  clear(): void {
    for (const p of this.parts) p.mesh.removeFromParent();
    this.parts.length = 0;
    this.age = 99;
    for (const p of this.puffs) p.age = 9;
    this.cloud.count = 0;
  }

  update(dt: number, world: World): void {
    if (this.age > 9) return;
    this.age += dt;
    for (const p of this.parts) {
      p.vel.y -= 26 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.quaternion.premultiply(this.q.setFromAxisAngle(p.axis, p.spin * dt));
      const air = world.distance(p.mesh.position, this.n) - 0.5;
      if (air < 0) {
        p.mesh.position.addScaledVector(this.n, -air);
        const into = p.vel.dot(this.n);
        if (into < 0) p.vel.addScaledVector(this.n, -1.45 * into).multiplyScalar(0.6);
        p.spin *= 0.6;
      }
      p.puff -= dt;
      if (p.puff < 0 && this.age < 1.8) {
        p.puff = 0.05 + this.age * 0.09;
        this.puff(p.mesh.position, 0.9 + Math.random() * 0.6, 0.6 + Math.random() * 0.7, Math.max(0, 0.75 - this.age * 0.7));
      }
    }
    let n = 0;
    this.puffs.forEach((p, i) => {
      p.age += dt;
      if (p.age >= p.life) return;
      const t = p.age / p.life;
      p.at.addScaledVector(p.vel, dt);
      p.vel.multiplyScalar(Math.exp(-dt * 3.2));
      // Out fast, then it shrinks away.
      const size = p.size * Math.min(1, 0.35 + p.age * 9) * Math.sqrt(1 - t * t);
      this.heat.setX(n, p.heat * (1 - t) ** 1.2);
      this.cloud.setMatrixAt(n++, this.m.compose(p.at, this.q.setFromAxisAngle(this.n.set(0.6, 0.8, 0), i * 1.7 + p.age * 1.5), this.s.set(size, size * (0.65 + (i % 5) * 0.09), size * (0.8 + (i % 3) * 0.15))));
    });
    this.cloud.count = n;
    this.cloud.instanceMatrix.needsUpdate = this.heat.needsUpdate = true;
    if (this.age > 6) this.clear();
  }
}

export const mark = (body: string): Mesh<PlaneGeometry, ShaderMaterial> => {
  const mesh = new Mesh(
    new PlaneGeometry(2, 2),
    new ShaderMaterial({
      uniforms: { uColor: { value: new Color(FOE) }, uPart: { value: 1 }, uPx: { value: 0.02 } },
      transparent: true,
      depthTest: false,
      depthWrite: false,
      vertexShader: "varying vec2 p; void main() { p = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: `uniform vec3 uColor; uniform float uPart, uPx; varying vec2 p;
        void main() { float a = 0.0, ink = 0.0; ${body} if (a + ink < 0.01) discard; gl_FragColor = vec4(mix(vec3(0.03, 0.005, 0.02), uColor, a / max(a + ink * (1.0 - a), 0.001)), max(a, ink * 0.5)); }`,
    }),
  );
  mesh.renderOrder = 10;
  mesh.frustumCulled = false;
  mesh.visible = false;
  return mesh;
};

/** Shoot here: a diamond, filled in the middle when the guns help. */
export const diamond = (): ReturnType<typeof mark> =>
  mark(/* glsl */ `
    float r = abs(p.x) + abs(p.y);
    a = step(abs(r - 0.7), uPx * 2.4) + step(r, uPx * 3.5) * uPart;
    a = min(a, 1.0);
    ink = step(abs(r - 0.7), uPx * 4.2);`);

/** Puts a mark at a point, facing the eye. `far` is how far away it is, `pixel` the size of a pixel one metre away. */
export const placeMark = (m: ReturnType<typeof mark>, at: Vector3, view: Quaternion, size: number, far: number, pixel: number): void => {
  m.visible = true;
  m.position.copy(at);
  m.quaternion.copy(view);
  m.scale.setScalar(size);
  m.material.uniforms.uPx!.value = (far * pixel) / size;
};

/** Draws the enemy: ship, engine light, the marks around it, and its end. */
export class FoeView {
  readonly group = new Group();
  private ship: Group;
  private trail = new Trail();
  private wreck: Wreck;
  /** Frames in which everything is drawn unseen, so the first enemy does not stop the game while its shaders are made. */
  private warm = 2;
  /** Four corners around the ship, with what is left of it as a bar below. */
  private box = mark(/* glsl */ `
    vec2 q = abs(p);
    float edge = max(q.x, q.y);
    float corner = step(0.52, min(q.x, q.y));
    a = corner * step(0.86 - uPx * 2.5, edge) * step(edge, 0.86);
    ink = corner * step(0.86 - uPx * 4.0, edge) * step(edge, 0.86 + uPx * 1.5);
    float row = step(abs(p.y + 0.94), uPx * 1.8);
    a = max(a, row * step(-0.5, p.x) * step(p.x, -0.5 + uPart));
    ink = max(ink, step(abs(p.y + 0.94), uPx * 3.0) * step(q.x, 0.5 + uPx));`);
  private lead = diamond();
  private shown?: Flight;
  private v = new Vector3();
  private forward = new Vector3();
  private static readonly HOT = new Color("#7dffe0");
  private static readonly COLD = new Color(FOE);

  /** What they are all made of: the same pieces, drawn in several places. */
  private static model = new WeakMap<LookUniforms, Group>();

  constructor(look: LookUniforms) {
    let model = FoeView.model.get(look);
    if (!model) FoeView.model.set(look, (model = buildShip(look)));
    this.ship = model.clone();
    this.wreck = new Wreck(this.ship);
    this.ship.visible = this.trail.mesh.visible = false;
    // Never skipped for being out of view, or its shaders would not be made in time.
    this.ship.traverse((o) => (o.frustumCulled = false));
    this.group.add(this.ship, this.trail.mesh, this.wreck.group, this.box, this.lead);
  }

  blow(f: Flight): void {
    this.wreck.blow(f.pos, f.quat, f.vel, f.hurtBy === "rock" ? f.clearNormal : this.v.set(0, 1, 0));
  }

  clear(): void {
    this.wreck.clear();
    this.shown = undefined;
  }

  /** `pos` and `quat` are where it is drawn. `aimed`: the player's mark is on this one. `pixel` is the size of a pixel one metre away. */
  update(dt: number, foe: Flight | undefined, pos: Vector3, quat: Quaternion, player: Flight, aimed: boolean, eye: Vector3, view: Quaternion, pixel: number): void {
    this.wreck.update(dt, player.world);
    if (this.warm > 0) {
      this.warm--;
      this.ship.position.copy(eye).y -= 4000;
      this.box.scale.setScalar(0);
      this.lead.scale.setScalar(0);
      for (const o of [this.ship, this.trail.mesh, this.box, this.lead]) o.visible = true;
      return;
    }
    const on = !!foe?.alive;
    this.ship.visible = this.trail.mesh.visible = on;
    this.box.visible = this.lead.visible = false;
    if (!on) return;
    if (this.shown !== foe) {
      this.shown = foe;
      this.trail.reset();
    }
    this.ship.position.copy(pos);
    this.ship.quaternion.copy(quat);
    this.trail.update(pos, quat, eye, 0.55 + 0.45 * foe.rush);

    this.forward.set(0, 0, -1).applyQuaternion(player.quat);
    const far = this.v.copy(pos).sub(eye).length();
    if (!player.alive || far > 700 || this.v.dot(this.forward) < 0) return;
    const { ship, shield } = foe.loadout;
    placeMark(this.box, pos, view, Math.max(6.5, far * pixel * 26), far, pixel);
    this.box.material.uniforms.uPart!.value = (foe.hull + foe.shield) / (ship.hull + shield.capacity);
    if (!player.aim || !aimed) return;
    const off = this.v.copy(player.aim).sub(player.pos).angleTo(this.forward);
    const at = player.aim.distanceTo(eye);
    placeMark(this.lead, player.aim, view, at * pixel * 15, at, pixel);
    this.lead.material.uniforms.uPart!.value = off < ASSIST ? 1 : 0;
    this.lead.material.uniforms.uColor!.value = off < ASSIST ? FoeView.HOT : FoeView.COLD;
  }
}

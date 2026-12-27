import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Line,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Points,
  RingGeometry,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  BackSide,
  Vector3,
} from "three";
import { SYSTEMS, type StarClass, type System } from "../core/galaxy";
import { clamp, ease, hash01 } from "../core/noise";
import { NOISE_GLSL } from "./planet";

const FOV = 46;
/** Light years from the star in the middle: as near and as far as it goes. */
const NEAR = 5;
const FAR = 150;
/** What the eye sees in each kind of star, with the difference drawn a little stronger. */
export const TINT: Record<StarClass, string> = { O: "#8fb0ff", B: "#9dbbff", A: "#c4d6ff", F: "#f1f1ff", G: "#fff0c4", K: "#ffc27c", M: "#ff8256", L: "#c0483a", D: "#d9e6ff" };

/** Behind it all the galaxy, seen from inside: a band along its own plane, brightest to its middle. */
export const makeBack = (): Mesh => {
  const back = new Mesh(
    new SphereGeometry(900, 32, 20),
    new ShaderMaterial({
      side: BackSide,
      depthWrite: false,
      vertexShader: "varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: /* glsl */ `
        varying vec3 vDir;
        ${NOISE_GLSL}
        void main() {
          vec3 d = normalize(vDir);
          float mid = 0.35 + 0.65 * smoothstep(-0.4, 1.0, d.x);
          // Turned a little from one size to the next, or the grid behind the noise would show.
          vec3 q = vec3(d.x * 0.8 - d.z * 0.6, d.y, d.x * 0.6 + d.z * 0.8).yzx + d * 0.7;
          float cloud = vnoise(q * 5.0) * 0.44 + vnoise(d.zxy * 12.0 + q * 3.0) * 0.28 + vnoise(q * 27.0) * 0.17 + vnoise(q * 61.0) * 0.11;
          float band = exp(-d.y * d.y * mix(110.0, 45.0, mid)) * mid;
          float dark = smoothstep(0.05, 0.0, abs(d.y + (cloud - 0.5) * 0.08)) * smoothstep(0.45, 0.6, cloud);
          vec3 c = vec3(0.008, 0.010, 0.022) + vec3(0.040, 0.034, 0.046) * band * (0.4 + cloud) * (1.0 - 0.75 * dark);
          vec3 p = d * 240.0, cell = floor(p);
          c += step(0.9965 - 0.006 * band, hash31(cell)) * smoothstep(0.3, 0.05, length(p - cell - 0.5)) * 0.16;
          gl_FragColor = vec4(c, 1.0);
        }`,
    }),
  );
  back.renderOrder = -10;
  back.frustumCulled = false;
  return back;
};

/** The stars around the Sun as a thing to turn in the hand. */
export class StarMap {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(FOV, 1, 0.1, 2000);
  /** Where the middle is, and where it wants to be. */
  private middle = new Vector3();
  private goal = new Vector3();
  private yaw = 0.7;
  private pitch = 0.5;
  private away = 46;
  private wantAway = 34;
  private stars: Points<BufferGeometry, ShaderMaterial>;
  private lit: BufferAttribute;
  private way = new Line(new BufferGeometry(), new LineBasicMaterial({ transparent: true, depthTest: false }));
  private stems = new LineSegments(new BufferGeometry(), new LineBasicMaterial({ color: "#6f86b8", transparent: true, opacity: 0.4, depthWrite: false }));
  private reach: Mesh<RingGeometry, MeshBasicMaterial>;
  private v = new Vector3();
  private rush = 0;

  constructor() {
    const { scene } = this;
    const n = SYSTEMS.length;
    const pos = new Float32Array(n * 3);
    const color = new Float32Array(n * 3);
    const size = new Float32Array(n);
    const c = new Color();
    SYSTEMS.forEach((s, i) => {
      pos.set([s.x, s.y, s.z], i * 3);
      c.set(TINT[s.star]);
      color.set([c.r, c.g, c.b], i * 3);
      // Between the faintest and the brightest lie seven zeros: only their number counts.
      size[i] = 0.3 + 0.115 * clamp(Math.log10(Math.max(1e-5, s.light)) + 5, 0, 7);
    });
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(pos, 3));
    g.setAttribute("tint", new BufferAttribute(color, 3));
    g.setAttribute("size", new BufferAttribute(size, 1));
    this.lit = new BufferAttribute(new Float32Array(n).fill(1), 1);
    g.setAttribute("lit", this.lit);
    this.stars = new Points(
      g,
      new ShaderMaterial({
        uniforms: { uHigh: { value: 900 } },
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        vertexShader: /* glsl */ `
          attribute vec3 tint; attribute float size, lit; uniform float uHigh; varying vec3 vTint; varying float vLit;
          void main() {
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            gl_Position = projectionMatrix * mv;
            vTint = tint;
            vLit = lit * mix(1.0, 0.45, smoothstep(40.0, 130.0, -mv.z));
            gl_PointSize = clamp(size * uHigh * 3.4 / -mv.z, 5.0, uHigh * 0.11) * mix(0.75, 1.0, step(0.5, lit));
          }`,
        fragmentShader: /* glsl */ `
          varying vec3 vTint; varying float vLit;
          void main() {
            float r = length(gl_PointCoord - 0.5) * 2.0;
            float core = 1.0 - smoothstep(0.16, 0.24, r);
            float halo = pow(max(1.0 - r, 0.0), 3.0);
            gl_FragColor = vec4((mix(vTint, vec3(1.0), 0.45) * core * 1.9 + vTint * halo * 0.42) * vLit, 1.0);
          }`,
      }),
    );
    this.stars.frustumCulled = false;

    // The plane of the galaxy, a ring every ten light years around the Sun.
    const flat = (color: string, opacity: number): MeshBasicMaterial => new MeshBasicMaterial({ color, transparent: true, opacity, side: DoubleSide, depthWrite: false });
    for (let r = 10; r <= 50; r += 10) {
      const ring = new Mesh(new RingGeometry(r - 0.045, r + 0.045, 128), flat("#5b74ad", r === 50 ? 0.6 : 0.3));
      ring.rotation.x = -Math.PI / 2;
      scene.add(ring);
    }
    const spokes: number[] = [];
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      spokes.push(Math.cos(a) * 10, 0, Math.sin(a) * 10, Math.cos(a) * 50, 0, Math.sin(a) * 50);
    }
    const lines = new BufferGeometry();
    lines.setAttribute("position", new BufferAttribute(new Float32Array(spokes), 3));
    scene.add(new LineSegments(lines, new LineBasicMaterial({ color: "#5b74ad", transparent: true, opacity: 0.16, depthWrite: false })));
    this.reach = new Mesh(new RingGeometry(0.993, 1, 96), flat("#7dffe0", 0.35));

    const back = makeBack();
    this.camera.add(this.reach);
    this.stems.frustumCulled = this.way.frustumCulled = false;
    scene.add(back, this.stars, this.stems, this.reach, this.way);
  }

  /** Which stars shine: those that can be reached. */
  light(can: (s: System) => boolean): void {
    SYSTEMS.forEach((s, i) => this.lit.setX(i, can(s) ? 1 : 0.16));
    this.lit.needsUpdate = true;
  }

  /** Lines from these stars down to the plane: without them nobody can tell how high they stand. */
  stand(on: System[]): void {
    this.stems.geometry.dispose();
    this.stems.geometry = new BufferGeometry().setFromPoints(on.flatMap((s) => [new Vector3(s.x, s.y, s.z), new Vector3(s.x, 0, s.z)]));
  }

  route(stops: System[], good: boolean): void {
    this.way.geometry.dispose();
    this.way.geometry = new BufferGeometry().setFromPoints(stops.map((s) => new Vector3(s.x, s.y, s.z)));
    this.way.material.color.set(good ? "#ffc046" : "#ff5b45").multiplyScalar(1.6);
  }

  range(from: System, light: number): void {
    this.reach.position.set(from.x, from.y, from.z);
    this.reach.scale.setScalar(light);
  }

  centre(at: { x: number; y: number; z: number }, now = false): void {
    this.goal.set(at.x, at.y, at.z);
    if (now) this.middle.copy(this.goal);
  }

  turn(yaw: number, pitch: number): void {
    this.yaw += yaw;
    this.pitch = clamp(this.pitch + pitch, -1.45, 1.45);
  }

  /** Above 1 goes farther away. */
  zoom(by: number): void {
    this.wantAway = clamp(this.wantAway * by, NEAR, FAR);
  }

  /** `rush` 0 .. 1 is the pull of a jump. */
  update(dt: number, width: number, height: number, [left, right, below]: [number, number, number], rush = 0): void {
    this.middle.lerp(this.goal, ease(dt, rush > 0 ? 0.03 : 0.16));
    this.away += (this.wantAway - this.away) * ease(dt, 0.14);
    this.rush += (rush - this.rush) * ease(dt, 0.08);
    const cam = this.camera;
    cam.aspect = width / height;
    cam.fov = FOV + 40 * this.rush;
    // On a tall window as much fits across as on a wide one.
    const free = cam.aspect * Math.max(0.3, 1 - left - right);
    const away = this.away * Math.max(1, 0.9 / free) * (1 - 0.45 * this.rush);
    const flat = Math.cos(this.pitch) * away;
    cam.position.set(Math.sin(this.yaw) * flat, Math.sin(this.pitch) * away, Math.cos(this.yaw) * flat).add(this.middle);
    cam.lookAt(this.middle);
    cam.setViewOffset(width, height, ((right - left) / 2) * width, (below / 2) * height, width, height);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    this.reach.quaternion.copy(cam.quaternion);
    this.stars.material.uniforms.uHigh!.value = height;
  }

  /** Where on the screen a point is, in pixels, and how far away; behind the eye `far` is below 0. */
  project(at: { x: number; y: number; z: number }): { x: number; y: number; far: number } {
    this.v.set(at.x, at.y, at.z).applyMatrix4(this.camera.matrixWorldInverse);
    const far = -this.v.z;
    this.v.applyMatrix4(this.camera.projectionMatrix);
    return { x: ((this.v.x + 1) / 2) * window.innerWidth, y: ((1 - this.v.y) / 2) * window.innerHeight, far };
  }

  /** The star nearest to the middle of the view in the direction dx, dy (y down), seen from `from`. */
  towards(from: System, dx: number, dy: number): System | undefined {
    const a = this.project(from);
    let best: System | undefined;
    let least = Infinity;
    for (const s of SYSTEMS) {
      if (s === from) continue;
      const p = this.project(s);
      if (p.far < 1) continue;
      const [x, y] = [p.x - a.x, p.y - a.y];
      const far = Math.hypot(x, y);
      const along = x * dx + y * dy;
      if (far < 10 || along < far * 0.64) continue;
      // What looks close but lies far behind is a bad next step.
      const deep = Math.hypot(s.x - from.x, s.y - from.y, s.z - from.z) * (window.innerHeight / this.away);
      const score = far * (1 + 2.2 * (1 - along / far)) + deep * 0.7;
      if (score < least) [best, least] = [s, score];
    }
    return best;
  }

  /** The star under a point of the screen. */
  under(x: number, y: number, reach = 24): System | undefined {
    let best: System | undefined;
    let least = reach;
    for (const s of SYSTEMS) {
      const p = this.project(s);
      if (p.far < 1) continue;
      const off = Math.hypot(p.x - x, p.y - y) + p.far * 0.03;
      if (off < least) [best, least] = [s, off];
    }
    return best;
  }

  /** Not all are equally known: this one, drawn from the number of the star, decides who gets a label first. */
  static fame(s: System): number {
    return (s.planets.length ? 3 : 0) + (/^(Gliese|GJ|HD|HIP|L |LHS|G |LP|TOI|WISE|CWISE|VHS)/.test(s.name) ? 0 : 6) + Math.log10(Math.max(1e-5, s.light)) * 0.5 + hash01(5, s.name.length) * 0.1;
  }
}

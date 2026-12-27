import {
  AdditiveBlending,
  BackSide,
  CanvasTexture,
  Group,
  LinearFilter,
  Mesh,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  Matrix4,
  type WebGLRenderer,
} from "three";
import { LIGHT } from "../device";
import type { Loadout, ShipId } from "../core/data";
import { HUD_H, HUD_W } from "./hud";
import { Interior, type Mood } from "./interior";
import type { Look, LookUniforms } from "./planet";

const HUD_WIDTH = 2.05;
export const HUD_Z = 1.25;
/** Canvas pixels per metre sideways at one metre away: where on the glass a direction falls. */
export const HUD_SCALE = (HUD_W / HUD_WIDTH) * HUD_Z;

/**
 * What moves with the pilot: the cockpit, the hologram in front of it and the shield around it. It has a scene and a
 * camera of its own, drawn over the world: so the light in here costs the world nothing, and no rock ever reaches in.
 */
export class Cockpit {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(74, 1, 0.02, 12);
  /** Turned like the ship, and standing at 0. */
  readonly ship = new Group();
  /** Grows a little with a wider view. */
  readonly group = new Group();
  /** What of the world nobody can see from in here. Belongs into the scene of the world, turned like the ship. */
  readonly mask: Mesh;
  readonly texture: CanvasTexture;
  /** The hologram by itself: on a phone it is drawn last, with every pixel the screen has. */
  private glass: Mesh;
  private alone = new Scene();
  private seat = new Matrix4();
  private shield: ShaderMaterial;
  private shell: Mesh;
  private inside: Interior;

  constructor(hud: HTMLCanvasElement, look: LookUniforms) {
    this.inside = new Interior(look);
    this.mask = this.inside.mask;
    this.scene.add(this.ship, this.inside.lights);
    this.ship.add(this.group, this.camera);
    this.group.add(this.inside.group);

    this.texture = new CanvasTexture(hud);
    // Sent exactly as the canvas holds it (premultiplied, top row first, no colour conversion): the shader does the
    // rest. Any conversion on the way costs several milliseconds a frame.
    this.texture.premultiplyAlpha = true;
    this.texture.flipY = false;
    this.texture.generateMipmaps = false;
    this.texture.minFilter = LinearFilter;
    const glass = (this.glass = new Mesh(
      new PlaneGeometry(HUD_WIDTH, (HUD_WIDTH * HUD_H) / HUD_W),
      new ShaderMaterial({
        uniforms: { map: { value: this.texture } },
        transparent: true,
        premultipliedAlpha: true,
        depthTest: false,
        depthWrite: false,
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() { vUv = vec2(uv.x, 1.0 - uv.y); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: /* glsl */ `
          uniform sampler2D map; varying vec2 vUv;
          void main() {
            vec4 c = texture2D(map, vUv);
            vec3 rgb = c.rgb / max(c.a, 0.001);
            gl_FragColor = vec4(pow(rgb, vec3(2.2)), c.a);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
            gl_FragColor.rgb *= c.a;
          }`,
      }),
    ));
    glass.position.z = -HUD_Z;
    glass.renderOrder = 20;

    this.shield = new ShaderMaterial({
      side: BackSide,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: { uDir: { value: new Vector3(0, 0, -1) }, uAge: { value: 9 }, uPower: { value: 0 }, uTime: { value: 0 }, uBreak: { value: 0 } },
      vertexShader: /* glsl */ `
        varying vec3 vP;
        void main() { vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        varying vec3 vP;
        uniform vec3 uDir; uniform float uAge, uPower, uTime, uBreak;
        float hexEdge(vec2 p) {
          p = abs(p); return max(dot(p, vec2(0.5, 0.8660254)), p.x);
        }
        float hex(vec2 uv) {
          vec2 r = vec2(1.0, 1.7320508), h = r * 0.5;
          vec2 a = mod(uv, r) - h, b = mod(uv - h, r) - h;
          vec2 g = dot(a, a) < dot(b, b) ? a : b;
          return smoothstep(0.40, 0.49, hexEdge(g));
        }
        void main() {
          vec3 n = normalize(vP);
          float ang = acos(clamp(dot(n, uDir), -1.0, 1.0));
          // Cells laid out around the point that was hit, so they never bunch up there.
          vec3 r = normalize(cross(uDir, abs(uDir.y) < 0.9 ? vec3(0,1,0) : vec3(1,0,0))), u = cross(r, uDir);
          vec2 uv = vec2(dot(n, r), dot(n, u)) / max(0.35, 1.0 + dot(n, uDir)) * 13.0;
          float cells = hex(uv);
          float ring = exp(-pow((ang - uAge * 6.0) * 3.2, 2.0));
          float heart = exp(-ang * ang * 5.0) * exp(-uAge * 6.0);
          float fade = exp(-uAge * 2.6) * uPower;
          float a = (ring * (0.12 + cells * 0.9) + heart * 0.8 + cells * 0.30 * exp(-ang * 0.7)) * fade;
          vec3 c = mix(vec3(0.12, 0.62, 1.0), vec3(1.0, 0.25, 0.1), uBreak);
          gl_FragColor = vec4(c * a * 0.8, a);
        }`,
    });
    const shell = (this.shell = new Mesh(new SphereGeometry(2.4, 40, 28), this.shield));
    shell.renderOrder = 15;
    shell.frustumCulled = glass.frustumCulled = false;
    this.group.add(shell);
    if (LIGHT) {
      glass.updateMatrix();
      this.seat.copy(glass.matrix);
      glass.matrixAutoUpdate = false;
      this.alone.add(glass);
    } else this.group.add(glass);
  }

  /** Lays the hologram over the finished picture, if it is not part of it. */
  overlay(renderer: WebGLRenderer): void {
    if (!LIGHT) return;
    this.group.updateWorldMatrix(true, false);
    this.glass.matrix.multiplyMatrices(this.group.matrixWorld, this.seat);
    renderer.autoClear = false;
    renderer.setRenderTarget(null);
    renderer.render(this.alone, this.camera);
    renderer.autoClear = true;
  }

  setShip(loadout: Loadout, look: Look): void {
    this.inside.setShip(loadout.ship.id as ShipId, loadout.weapon.glow);
    this.inside.light(look);
  }

  /** `dir` points from the pilot to what was hit, in the ship's own directions. */
  hitShield(dir: Vector3, power: number, broke: boolean): void {
    this.inside.hit(dir, power, true);
    this.shield.uniforms.uDir!.value.copy(dir).normalize();
    this.shield.uniforms.uAge!.value = 0;
    this.shield.uniforms.uPower!.value = power;
    this.shield.uniforms.uBreak!.value = broke ? 1 : 0;
  }

  /** The same for a hit that went through to the hull. */
  hitHull(dir: Vector3, power: number): void {
    this.inside.hit(dir, power, false);
  }

  /** `eye` is the camera in the world: this one looks the same way. `sun` points to the sun. */
  update(dt: number, time: number, eye: PerspectiveCamera, quat: Quaternion, sun: Vector3, on: boolean, mood: Mood): void {
    this.shield.uniforms.uAge!.value += dt;
    this.shell.visible = this.shield.uniforms.uAge!.value < 3;
    this.ship.quaternion.copy(quat);
    this.mask.scale.copy(this.group.scale);
    const { camera } = this;
    camera.position.copy(eye.position);
    camera.quaternion.copy(eye.quaternion);
    camera.fov = eye.fov;
    camera.aspect = eye.aspect;
    camera.updateProjectionMatrix();
    this.inside.update(dt, time, eye.aspect, on, sun, quat, mood);
  }
}

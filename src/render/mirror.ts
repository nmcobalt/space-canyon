import { DepthTexture, FloatType, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Matrix4, PerspectiveCamera, Plane, Quaternion, Vector2, Vector3, Vector4, WebGLRenderTarget, DataTexture, type Object3D, type Scene, type Texture, type WebGLRenderer } from "three";
import { LIGHT } from "../device";
import type { Canyon } from "../core/canyon";
import { clamp, smoothstep } from "../core/noise";

/** How many pixels of the screen, each way, share one of the mirror. */
const COARSE = 3;
/** From this high above the water nobody misses it (metres), and it is not drawn. */
const HIGH = 260;
/** It sees a little more than the eye, because ripples look past the edge. */
const WIDE = 1.12;
/** So far below the water (metres) things still get into it: the river goes up and down, the mirror does not. */
const UNDER = 2.5;

const blank = new DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
blank.needsUpdate = true;

/** What the water reads. Shared by all rock. */
export const mirror = {
  tMirror: { value: blank as Texture },
  tMirrorDeep: { value: blank as Texture },
  tMirrorSky: { value: blank as Texture },
  /** From a way, as seen from the eye under the water, into its picture, and back. */
  uMirrorAt: { value: new Matrix4() },
  uMirrorBack: { value: new Matrix4() },
  uMirrorEye: { value: new Vector3() },
  /** From a way into the picture of the pilot, where the clouds are. */
  uMirrorSky: { value: new Matrix4() },
  /** How much there is of it: 0 none, 1 all. */
  uMirrorOn: { value: 0 },
  /** How much coarser than the screen the picture is that is being drawn. */
  uMirrorPixel: { value: 1 },
};

export const MIRROR_GLSL = /* glsl */ `
uniform sampler2D tMirror, tMirrorDeep, tMirrorSky;
uniform mat4 uMirrorAt, uMirrorBack, uMirrorSky;
uniform vec3 uMirrorEye;
// What one sees from the water here along 'r'. 'blur': over how wide an angle. 'other': what stands in for it where the picture ends.
vec3 mirrored(vec3 r, float blur, vec3 other) {
  if (uMirrorOn <= 0.0) return other;
  vec3 from = vWp - uMirrorEye;
  float t = clamp(40.0 / max(length(r.xz), 0.1), 12.0, 400.0), z = 1.0;
  vec2 uv = vec2(0.5);
  // The picture was taken from one place, and every bit of water lies in another: feel for what is really hit from here.
  for (int i = 0; i < 4; i++) {
    vec4 p = uMirrorAt * vec4(from + r * t, 1.0);
    if (p.w <= 0.0) return other;
    uv = p.xy / p.w * 0.5 + 0.5;
    z = textureLod(tMirrorDeep, clamp(uv, 0.002, 0.998), 0.0).r;
    if (z >= 0.9999999) { t = 1e5; continue; }
    vec4 b = uMirrorBack * vec4(uv * 2.0 - 1.0, z * 2.0 - 1.0, 1.0);
    t = clamp(dot(b.xyz / b.w - from, r), 0.3, 4500.0);
  }
  vec3 c = min(textureLod(tMirror, uv, log2(1.0 + blur * float(textureSize(tMirror, 0).y))).rgb, 4.0);
  if (t > 4000.0) {
    vec4 s = uMirrorSky * vec4(r, 1.0);
    vec2 at = s.xy / s.w * 0.5 + 0.5, in2 = min(at, 1.0 - at);
    if (s.w > 0.0) { vec4 cloud = textureLod(tMirrorSky, clamp(at, 0.0, 1.0), 0.0); c = mix(c, c * (1.0 - cloud.a) + cloud.rgb, smoothstep(0.0, 0.12, min(in2.x, in2.y))); }
  }
  vec2 rim = min(uv, 1.0 - uv);
  return mix(other, c, uMirrorOn * smoothstep(0.0, 0.04, min(rim.x, rim.y)));
}
`;

/** Draws the canyon once more, upside down as the water shows it. */
export class Mirror {
  private target = new WebGLRenderTarget(4, 4, { type: HalfFloatType, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, depthTexture: new DepthTexture(4, 4, FloatType) });
  private eye = new PerspectiveCamera();
  private plane = new Plane();
  private size = new Vector2();
  private at = new Vector3();
  private way = new Vector3();
  private n = new Vector3();
  private spot = new Vector3();
  private turn = new Quaternion();
  private cut = new Vector4();
  private q = new Vector4();
  private m = new Matrix4();

  /** Has to come before the scene is drawn. `hide`: what is not mirrored. `sky`: the clouds as the pilot sees them. */
  render(renderer: WebGLRenderer, scene: Scene, cam: PerspectiveCamera, course: Canyon | undefined, hide: readonly Object3D[], sky?: Texture): void {
    mirror.uMirrorOn.value = 0;
    // Drawing it all twice is too much for a phone: there the water shows the sky only.
    if (LIGHT || !course || course.material === "moon") return;
    const { eye, at, way, n, spot, plane, target, size } = this;
    cam.getWorldPosition(at);
    cam.getWorldDirection(way);
    const d = -at.z;
    const high = at.y - course.floor(d);
    // Nothing to see from far up, or with the nose in the sky.
    const lens = Math.tan((cam.fov * Math.PI) / 360) * Math.hypot(1, cam.aspect);
    if (high > HIGH || way.y > Math.sin(Math.atan(lens))) return;

    // The river goes up and down with the ground: the mirror lies along the stretch that fills most of the view.
    const ahead = clamp(high * 3, 18, 110) * (way.z > 0 ? -1 : 1);
    const [a, b] = [course.floor(d + ahead * 0.4), course.floor(d + ahead * 1.6)];
    n.set(0, 1, (b - a) / (1.2 * ahead)).normalize();
    spot.set(at.x, (a + b) / 2, -(d + ahead));
    const over = n.dot(this.way.copy(at).sub(spot));
    if (over < 0.8) spot.addScaledVector(n, over - 0.8);

    // The eye goes under the water. It is turned, not mirrored, so that front faces stay front faces: its picture is only the other way round.
    plane.setFromNormalAndCoplanarPoint(n, spot);
    eye.position.copy(at).addScaledVector(n, -2 * plane.distanceToPoint(at));
    const [x, y, z] = [new Vector3(), new Vector3(), new Vector3()];
    cam.matrixWorld.extractBasis(x, y, z);
    for (const v of [x, y, z]) v.normalize().reflect(n);
    eye.quaternion.copy(this.turn.setFromRotationMatrix(this.m.makeBasis(x.negate(), y, z)));
    eye.updateMatrixWorld();
    const [near, far] = [0.5, cam.far];
    const top = near * Math.tan((cam.fov * Math.PI) / 360) * WIDE;
    eye.projectionMatrix.makePerspective(-top * cam.aspect, top * cam.aspect, top, -top, near, far);
    // Its near plane is the water, so what lies under the ground is not in the way (Lengyel, Oblique View Frustum).
    plane.constant += UNDER;
    plane.applyMatrix4(eye.matrixWorldInverse);
    const { cut, q } = this;
    cut.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const e = eye.projectionMatrix.elements;
    q.set((Math.sign(cut.x) + e[8]!) / e[0]!, (Math.sign(cut.y) + e[9]!) / e[5]!, -1, (1 + e[10]!) / e[14]!);
    cut.multiplyScalar(2 / cut.dot(q));
    e[2] = cut.x;
    e[6] = cut.y;
    e[10] = cut.z + 1;
    e[14] = cut.w;
    eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert();

    renderer.getDrawingBufferSize(size);
    const [w, h] = [Math.ceil(size.x / COARSE), Math.ceil(size.y / COARSE)];
    if (target.width !== w || target.height !== h) target.setSize(w, h);
    const shown = hide.map((o) => o.visible);
    for (const o of hide) o.visible = false;
    // No water is seen from below, but its shader must not hold the picture that is being drawn.
    mirror.tMirror.value = mirror.tMirrorDeep.value = blank;
    mirror.uMirrorPixel.value = COARSE * 1.5;
    const was = renderer.getRenderTarget();
    const { autoUpdate } = renderer.shadowMap;
    // The shadows of the picture before are good enough.
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(target);
    renderer.render(scene, eye);
    renderer.setRenderTarget(was);
    renderer.shadowMap.autoUpdate = autoUpdate;
    hide.forEach((o, i) => (o.visible = shown[i]!));

    mirror.tMirror.value = target.texture;
    mirror.tMirrorDeep.value = target.depthTexture!;
    mirror.tMirrorSky.value = sky ?? blank;
    mirror.uMirrorPixel.value = 1;
    mirror.uMirrorEye.value.copy(eye.position);
    mirror.uMirrorAt.value.copy(eye.projectionMatrix).multiply(this.m.extractRotation(eye.matrixWorldInverse));
    mirror.uMirrorBack.value.copy(mirror.uMirrorAt.value).invert();
    mirror.uMirrorSky.value.copy(cam.projectionMatrix).multiply(this.m.extractRotation(cam.matrixWorldInverse));
    mirror.uMirrorOn.value = 1 - smoothstep(HIGH * 0.75, HIGH, high);
  }
}

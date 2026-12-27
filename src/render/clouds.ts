import { type Data3DTexture, type Texture, CustomBlending, Euler, HalfFloatType, LinearFilter, Mesh, NoBlending, OneFactor, OneMinusSrcAlphaFactor, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, Vector2, Vector3, Matrix3, Matrix4, WebGLRenderTarget, type PerspectiveCamera, type WebGLRenderer } from "three";
import { LIGHT } from "../device";
import type { CourseKind } from "../core/course";
import { CLOUDS, LOW } from "../core/puffs";
import { SKY_GLSL, type LookUniforms } from "./planet";
import { puffs, PUFFS_GLSL } from "./puffs";

/** What hangs over a canyon: metres to the middle of the planet, in which the air gets 2.7 times thinner, that one can see in it on the ground, and up to the clouds, and 0 .. 1 how much of the sky they cover. */
interface Air {
  radius: number;
  air: number;
  clear: number;
  high: number;
  cover: number;
}
const SKIES: Partial<Record<CourseKind, Air>> = {
  canyon: { radius: 3390000, air: 2500, clear: 21000, high: 6400, cover: 0.58 },
  ice: { radius: 1561000, air: 2200, clear: 18000, high: 5600, cover: 0.8 },
};

/** The air as the clouds see it. All of it is drawn from the ship: up is y, and the ship is at 0. */
const airUniforms = (time: { value: number }) => ({
  /** From these directions to those of the planet. */
  uTurn: { value: new Matrix3() },
  /** Metres from the middle of the planet to the ship, and to its ground. */
  uDeep: { value: 1 },
  uRadius: { value: 1 },
  uAir: { value: 1 },
  uClear: { value: 1 },
  uCloudHigh: { value: 0 },
  uCover: { value: 0 },
  uTime: time,
  uPuffs: { value: puffs() as Data3DTexture },
});
const AIR_GLSL = /* glsl */ `
uniform mat3 uTurn;
uniform float uDeep, uRadius, uAir, uClear, uCloudHigh, uCover, uTime;
// How much of a thing 'far' away and 'high' above the ground gets lost in the air before it.
float airTo(float far, float high) {
  float a = max((uDeep - uRadius) / uAir, -0.3), b = max(high / uAir, -0.3);
  float t = far / uClear * (abs(a - b) < 0.02 ? exp(-a) : (exp(-a) - exp(-b)) / (b - a));
  return 1.0 - exp(-t * t * 0.85 - t * 0.28);
}
// Day and night: 'up' is the way up from the ground there.
float dayAt(vec3 up) { return smoothstep(-0.16, 0.2, dot(up, uSun)); }
${PUFFS_GLSL}`;

/** Pixels of the picture for each one of the clouds, along each side. They are soft: nobody can tell. */
const COARSE = LIGHT ? 4 : 2;
/** How high above the lowest ground of the planet the floor of a canyon lies. */
const FLOOR = 700;

/** How much of the picture is new every time. The rest is the one before, moved to where it belongs now: so no grain is left. */
const FRESH = 0.09;

const FULL = "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy * 2.0, 0.999999, 1.0); }";

/**
 * Clouds with a body over a canyon. Every look goes through the layer of air they lie in, step by step, and gathers what it
 * meets. That is drawn small into a picture of its own, and then laid over the sky.
 */
export class Clouds {
  /** Lays the clouds over the sky: belongs into its scene. */
  readonly mesh: Mesh;
  private target = new WebGLRenderTarget(4, 4, { type: HalfFloatType, depthBuffer: false, count: 2 });
  /** What has gathered so far, and what had before. */
  private kept = [0, 1].map(() => new WebGLRenderTarget(4, 4, { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter }));
  private scene = new Scene();
  private gather = new Scene();
  private count = 0;
  private was = { turn: new Matrix4(), deep: 0 };
  private back = new Matrix4();
  private shift = new Vector3();
  private old = { tNow: { value: this.target.textures[0]! }, tFar: { value: this.target.textures[1]! }, tWas: { value: this.kept[1]!.texture }, uBack: { value: new Matrix3() }, uShift: { value: this.shift }, uWasView: { value: new Matrix3() }, uWasLens: { value: new Vector2(1, 1) }, uFresh: { value: 1 }, uPixel: { value: new Vector2() } };
  private flat = new OrthographicCamera();
  private turn = new Matrix4();
  private angles = new Euler();
  private uniforms = { uView: { value: new Matrix3() }, uLens: { value: new Vector2() }, uDepth: { value: new Vector2(1, 2) }, uJig: { value: new Vector3() } };
  private laid;
  private air;

  constructor(
    look: LookUniforms,
    /** Seconds, for the wind. */
    time: { value: number },
  ) {
    const air = (this.air = airUniforms(time));
    const plane = new PlaneGeometry(1, 1);
    const march = new Mesh(
      plane,
      new ShaderMaterial({
        depthTest: false,
        depthWrite: false,
        uniforms: { ...look, ...air, ...this.uniforms },
        vertexShader: `uniform mat3 uView; uniform vec2 uLens; uniform vec3 uJig; varying vec3 vRay; void main() { vRay = uView * vec3((position.xy * 2.0 + uJig.xy) * uLens, -1.0); gl_Position = vec4(position.xy * 2.0, 0.0, 1.0); }`,
        fragmentShader: /* glsl */ `
          varying vec3 vRay;
          uniform vec3 uJig;
          layout(location = 1) out highp vec4 farOut;
          float headsAt = 0.5;
          ${SKY_GLSL}
          ${AIR_GLSL}
          const float THICK = ${(CLOUDS.below + CLOUDS.above).toFixed(1)}, LOW = ${LOW.toFixed(3)};
          // How dense it is at a place of the planet, 'h' of the way up through the layer, where that is the weather.
          float dense(vec3 p, float cover, float top, float h, float px, bool fine) {
            // Flat below, and the more of it there is, the higher it towers.
            float afar = afarAt(px);
            float d = cover * smoothstep(0.0, 280.0 / THICK, h) * smoothstep(top, top * 0.45, h);
            if (d <= 0.0) return 0.0;
            vec3 q = drifted(p);
            headsAt = puffs(q, 5600.0, px, 1);
            d -= (1.0 - headsAt) * 0.85 * (1.0 - afar);
            if (d <= 0.0) return 0.0;
            if (fine) {
              d -= (1.0 - puffs(q, 1150.0, px, 1)) * 0.3 * (1.0 - d) * smoothstep(160.0, 20.0, px);
              // Close by the edge of every head frays into smaller ones.
              if (px < 26.0 && d < 0.55) d -= (1.0 - puffs(BENT * q, 310.0, px, 1)) * 0.2 * (1.0 - d) * smoothstep(26.0, 7.0, px);
            }
            // Thin at the edge and thicker inwards. From far away a little of it is a veil, through which one sees the ground.
            d = clamp(d * mix(2.6, 1.0, afar), 0.0, 1.0);
            return mix(d * (0.35 + 0.65 * d), 0.5 * d * d * LOW / top, afar);
          }
          // Where the look goes in and out of a ball round the middle of the planet.
          vec2 ball(float b, float r) {
            float q = b * b - (uDeep - r) * (uDeep + r);
            if (q < 0.0) return vec2(1e9, -1e9);
            q = sqrt(q);
            return vec2(-b - q, -b + q);
          }
          void main() {
            vec3 dir = normalize(vRay);
            float bottom = uRadius + uCloudHigh - ${CLOUDS.below.toFixed(1)}, b = uDeep * dir.y;
            vec2 outer = ball(b, bottom + THICK), inner = ball(b, bottom), earth = ball(b, uRadius);
            float t = max(outer.x, 0.0), end = outer.y;
            bool ground = earth.x > 0.0 && earth.x < 1e8;
            if (ground) end = min(end, earth.x);
            gl_FragColor = vec4(0.0);
            farOut = vec4(23.0);
            // No two pixels next to each other look at the same places, or the steps would show.
            float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + uJig.z);
            float bend = max(dot(dir, uSun), 0.0);
            float glow = 0.75 + 0.9 * pow(bend, 6.0) + 1.6 * pow(bend, 40.0);
            // Light and how much of it, what is still let through, and how far away all of it is.
            float left = 1.0, seen = 0.0, where = 0.0;
            vec3 light = vec3(0.0);

            float way = max(end - t, 0.0);
            if (inner.y > 0.0 && inner.x < inner.y) way -= max(min(inner.y, end) - max(inner.x, t), 0.0);
            if (way > 0.0) {
            bool first = true;
            float leant = -1.0, last = 0.0, small = 0.0;
            int fine = 0;
            for (int i = 0; i < 80; i++) {
              if (t > inner.x && t < inner.y) t = inner.y + 0.5;
              if (t >= end || left < 0.02) break;
              float ds = clamp(t * 0.055, 45.0, max(way * LOW / 14.0, 45.0));
              if (first) { t += ds * grain; first = false; }
              if (fine > 0) { ds = small; fine--; }
              vec3 mid = dir * t + vec3(0.0, uDeep, 0.0);
              float r = length(mid), h = (r - bottom) / THICK, px = max(t * 0.0024, ds * 0.12);
              vec3 at = uTurn * mid, up = mid / r;
              float w = -1.0, cover = 0.0, top = 0.0, d = 0.0;
              if (h > 0.0 && h < 1.0) {
                w = weatherAt(at, px);
                cover = coverOf(w);
                top = topOf(cover);
                if (cover > 0.0 && h < top) d = dense(at, cover, top, h, px, true);
              }
              if (d > 0.003 && last > 50.0) {
                // Out of the clear into a cloud: back to where it begins, and on in small steps, or its edge would lie in bands.
                fine = 6;
                small = last / 6.0;
                t += small * grain - last;
                last = 0.0;
                continue;
              }
              if (d > 0.003) {
                float afar = afarAt(px);
                // Darker in the folds between the heads, as in cotton.
                float fold = mix(mix(0.5, 1.0, smoothstep(0.25, 0.7, headsAt)), 1.0, afar) * 0.917;
                // How much cloud lies towards the sun.
                float shade = 0.0, climb = dot(up, uSun) / THICK, s = 55.0, close = smoothstep(140.0, 40.0, px);
                vec3 to = uTurn * uSun;
                for (int j = 0; j < 5; j++) {
                  float cj = cover, tj = top, hj = h + climb * s;
                  if (hj > 1.0) break;
                  // Farther on other weather stands in the light: one tower lays its shadow on the next.
                  if (j > 2 && close > 0.0) {
                    cj = coverOf(weatherAt(at + to * s, px + s * 0.1));
                    tj = topOf(cj);
                  }
                  if (hj < tj) shade += dense(at + to * s, cj, tj, hj, px + s * mix(0.1, 0.04, close), j < 2 && close > 0.0) * s * 0.82;
                  s *= 2.3;
                }
                float day = dayAt(up);
                // What comes straight, what is thrown about inside, and what the sky gives from above.
                float straight = exp(-shade * mix(0.0052, 0.0105, close)) * mix(0.86, 0.98, close) + exp(-shade * 0.0013) * mix(0.22, 0.2, close);
                straight *= 1.0 - 0.55 * exp(-d * 5.0) * (1.0 - bend) * (1.0 - afar);
                // From far away one sees heaps by their side that looks away from the sun.
                if (leant < 0.0) leant = afar > 0.0 ? clamp((weatherAt(at + uTurn * uSun * max(px * 5.0, 6000.0), px) - w) * 2.2 + 0.16, 0.0, 0.5) * afar : 0.0;
                straight *= (1.0 - leant) * fold;
                // Less sky reaches the bottom of a thick one.
                float under = clamp((top - h) * THICK / 2600.0, 0.0, 1.0) * cover * (1.0 - afar);
                vec3 around = mix(uHorizon * 0.34 + uZenith * 0.2, uHorizon * 0.62 + uZenith * 0.45, min(h / LOW, 1.0));
                // Thrown about by so many drops it loses its blue.
                around = mix(around, vec3(dot(around, vec3(0.3, 0.59, 0.11))), 0.65);
                // What lies in the shadow of others sees less of the bright sky as well.
                float deep = close * (1.0 - exp(-shade * 0.004));
                vec3 c = uStar * straight * glow * mix(0.85, 1.6, close) + around * (1.0 - 0.62 * under) * mix(fold, 1.0, 0.4) * (1.0 - 0.42 * deep);
                float gone = 1.0 - exp(-d * ds * 0.0075);
                light += c * day * gone * left;
                where += t * gone * left;
                seen += gone * left;
                left *= 1.0 - gone;
              }
              float next = d > 0.0 ? ds : cover > 0.0 ? ds * 1.4 : ds * 2.2;
              // Nothing until it comes down to where they end. Not all at once: a higher one may stand on the way.
              float falls = -dot(dir, up);
              if (h > max(top, LOW * 0.3) && falls > 0.02) next = max(next, min((h - max(top, LOW * 0.3)) * THICK * 0.6 / falls * smoothstep(0.02, 0.14, falls), 700.0 + t * 0.12));
              if (fine > 0) next = ds;
              last = d > 0.003 || fine > 0 ? 0.0 : next;
              t += next;
            }
            }
            // The last little bit does not get through as a picture any more: no edge of the sun, no horizon.
            left *= smoothstep(0.03, 0.16, left);
            if (seen < 0.004) return;
            where /= seen;
            light /= seen;
            // Hardly brighter than white, or a cloud would shine like a lamp.
            float bright = dot(light, vec3(0.3, 0.59, 0.11)), room = 0.5 + 0.3 * pow(bend, 9.0);
            const float white = 0.8;
            if (bright > white) light *= (white + room * (1.0 - exp((white - bright) / room))) / bright;
            farOut = vec4(log2(max(where, 1.0)));
            vec3 mid = dir * where + vec3(0.0, uDeep, 0.0);
            float day = dayAt(normalize(mid)), lost = airTo(where, uCloudHigh);
            vec3 haze = skyColor(normalize(vec3(dir.x, max(dir.y, 0.03), dir.z))) * day;
            // Far away they fade into the air, close by never.
            float a = (1.0 - left) * (1.0 - 0.8 * lost * smoothstep(1500.0, 14000.0, where));
            gl_FragColor = vec4(mix(light, haze, lost) * a, a);
          }`,
      }),
    );
    march.frustumCulled = false;
    this.scene.add(march);
    const sum = new Mesh(
      plane,
      new ShaderMaterial({
        depthTest: false,
        depthWrite: false,
        blending: NoBlending,
        uniforms: { ...this.old, uView: this.uniforms.uView, uLens: this.uniforms.uLens },
        vertexShader: "uniform mat3 uView; uniform vec2 uLens; varying vec2 vUv; varying vec3 vRay; void main() { vUv = uv; vRay = uView * vec3(position.xy * 2.0 * uLens, -1.0); gl_Position = vec4(position.xy * 2.0, 0.0, 1.0); }",
        fragmentShader: /* glsl */ `
          uniform sampler2D tNow, tFar, tWas; uniform mat3 uBack, uWasView; uniform vec3 uShift; uniform vec2 uWasLens, uPixel; uniform float uFresh; varying vec2 vUv; varying vec3 vRay;
          void main() {
            vec4 now = texture2D(tNow, vUv), sum = now, square = now * now;
            float far = texture2D(tFar, vUv).r;
            for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
              if (x == 0 && y == 0) continue;
              vec2 at = vUv + vec2(x, y) * uPixel;
              vec4 c = texture2D(tNow, at);
              sum += c;
              square += c * c;
              far = min(far, texture2D(tFar, at).r);
            }
            sum /= 9.0;
            // Where this piece of cloud was in the picture before.
            vec3 p = (uBack * (normalize(vRay) * exp2(far)) + uShift) * uWasView;
            vec2 at = p.xy / max(-p.z, 1e-3) / uWasLens * 0.5 + 0.5;
            float fresh = uFresh;
            if (p.z > -1e-3 || at.x < 0.0 || at.y < 0.0 || at.x > 1.0 || at.y > 1.0) fresh = 1.0;
            // What cannot be there any more goes.
            vec4 wide = sqrt(max(square / 9.0 - sum * sum, 0.0)) * 1.5 + 0.004;
            vec4 was = clamp(texture2D(tWas, at), sum - wide, sum + wide);
            gl_FragColor = mix(was, fresh > 0.99 ? sum : mix(now, sum, 0.5), fresh);
          }`,
      }),
    );
    sum.frustumCulled = false;
    this.gather.add(sum);
    this.laid = { tClouds: { value: this.target.texture }, uPixel: { value: new Vector2() }, ...this.uniforms, uDeep: air.uDeep, uRadius: air.uRadius, uCloudHigh: air.uCloudHigh };
    this.mesh = new Mesh(
      plane,
      new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: CustomBlending,
        blendSrc: OneFactor,
        blendDst: OneMinusSrcAlphaFactor,
        uniforms: this.laid,
        vertexShader: `uniform mat3 uView; uniform vec2 uLens; varying vec3 vRay; ${FULL.replace("{", "{ vRay = uView * vec3(position.xy * 2.0 * uLens, -1.0);")}`,
        fragmentShader: /* glsl */ `
          uniform sampler2D tClouds; uniform vec2 uPixel, uDepth; uniform float uDeep, uRadius, uCloudHigh; varying vec2 vUv; varying vec3 vRay;
          void main() {
            // The pixels around take the grain away, and the squares with it: every look falls between four of them.
            vec4 c = vec4(0.0);
            for (int i = 0; i < 4; i++) {
              vec2 s = vec2(i < 2 ? -1.0 : 1.0, i % 2 == 0 ? -1.0 : 1.0);
              c += texture2D(tClouds, vUv + uPixel * s * 0.55) * 0.16 + texture2D(tClouds, vUv + uPixel * vec2(s.x * 1.6 * step(0.0, s.x * s.y), s.y * 1.6 * step(s.x * s.y, 0.0))) * 0.09;
            }
            if (c.a < 0.002) discard;
            gl_FragColor = c;
            // They lie where the look meets them: what hangs in between is in front of them.
            float ray = length(vRay), b = uDeep * vRay.y / ray, r = uRadius + uCloudHigh - ${CLOUDS.below.toFixed(1)};
            float z = (-b + sqrt(max(b * b - (uDeep - r) * (uDeep + r), 0.0))) / ray;
            gl_FragDepth = z > uDepth.x ? min(uDepth.y * (z - uDepth.x) / (z * (uDepth.y - uDepth.x)), 0.9999995) : 0.9999995;
          }`,
      }),
    );
    this.mesh.renderOrder = 11;
    this.mesh.frustumCulled = false;
  }

  /** Looks up from a canyon, whose scene has the camera at `eye`. Under a roof and without air there are no clouds. */
  over(kind: CourseKind, eye: Vector3): boolean {
    const { air } = this;
    const sky = SKIES[kind];
    this.mesh.visible = !!sky;
    if (!sky) return false;
    air.uRadius.value = sky.radius;
    air.uAir.value = sky.air;
    air.uClear.value = sky.clear;
    air.uCloudHigh.value = sky.high;
    air.uCover.value = sky.cover;
    air.uDeep.value = sky.radius + FLOOR + eye.y;
    // The flight along the canyon is a turn round the middle of the planet.
    air.uTurn.value.setFromMatrix4(this.turn.makeRotationFromEuler(this.angles.set(eye.z / sky.radius, 0, -eye.x / sky.radius)));
    return true;
  }

  /** The clouds as they were drawn last. */
  get seen(): Texture {
    return this.kept[0]!.texture;
  }

  /** Has to be drawn before the scene they lie over. */
  render(renderer: WebGLRenderer, cam: PerspectiveCamera, size: Vector2): void {
    const { air, uniforms, target, old, kept, was: before } = this;
    const [w, h] = [Math.ceil(size.x / COARSE), Math.ceil(size.y / COARSE)];
    let fresh = FRESH;
    if (target.width !== w || target.height !== h) {
      for (const t of [target, ...kept]) t.setSize(w, h);
      fresh = 1;
    }
    this.laid.uPixel.value.set(1 / w, 1 / h);
    old.uPixel.value.set(1 / w, 1 / h);
    // Every picture looks a little beside the one before, and starts elsewhere on its way.
    const n = ++this.count;
    const part = (base: number): number => {
      let [f, r] = [1, 0];
      for (let i = (n % 64) + 1; i > 0; i = Math.floor(i / base)) r += (f /= base) * (i % base);
      return r - 0.5;
    };
    uniforms.uJig.value.set((part(2) * 2) / w, (part(3) * 2) / h, (n * 0.618034) % 1);
    old.uWasView.value.copy(uniforms.uView.value);
    old.uWasLens.value.copy(uniforms.uLens.value);
    // How the ship has moved over the planet since then.
    this.back.setFromMatrix3(air.uTurn.value);
    before.turn.transpose().multiply(this.back);
    const deep = air.uDeep.value;
    this.shift.set(0, deep, 0).applyMatrix4(before.turn);
    this.shift.y -= before.deep;
    if (this.shift.length() > 60000) fresh = 1;
    old.uBack.value.setFromMatrix4(before.turn);
    before.turn.copy(this.back);
    before.deep = deep;
    old.uFresh.value = fresh;
    uniforms.uView.value.setFromMatrix4(this.turn.extractRotation(cam.matrixWorld));
    const tan = Math.tan((cam.fov * Math.PI) / 360);
    uniforms.uLens.value.set(tan * cam.aspect, tan);
    uniforms.uDepth.value.set(cam.near, cam.far);
    const was = renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    renderer.render(this.scene, this.flat);
    kept.reverse();
    old.tWas.value = kept[1]!.texture;
    renderer.setRenderTarget(kept[0]!);
    renderer.render(this.gather, this.flat);
    this.laid.tClouds.value = kept[0]!.texture;
    renderer.setRenderTarget(was);
  }
}

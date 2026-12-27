import { AdditiveBlending, ConeGeometry, DoubleSide, Group, Mesh, ShaderMaterial, Vector3, type Quaternion } from "three";

/** How the ship lies, and 0 .. 1 how bright its extra headlights burn. Shared by all that they can shine on. */
export const beam = { uNose: { value: new Vector3(0, 0, -1) }, uWing: { value: new Vector3(1, 0, 0) }, uBeam: { value: 0 } };

/** Where the two sit beside the pilot, in metres, and how far they are turned outwards. */
const ASIDE = 2.7;
const BELOW = 1.1;
const OUT = 0.07;

/** `headlight(n)`: the light on a face that looks along `n`. A small lamp on the nose always burns, the two big ones come on in the dark. */
export const BEAM_GLSL = /* glsl */ `
uniform vec3 uNose, uWing;
uniform float uBeam;
vec3 headlight(vec3 n) {
  vec3 ray = vWp - cameraPosition;
  float far2 = length(ray);
  ray /= far2;
  float face = 0.15 + 0.85 * max(dot(n, -ray), 0.0);
  vec3 sum = vec3(1.0, 0.95, 0.84) * (0.12 + 0.88 * smoothstep(0.72, 0.985, dot(ray, uNose))) * face * 1.5 * smoothstep(420.0, 60.0, far2) / (1.0 + far2 * far2 / 22000.0);
  if (uBeam > 0.0) {
    vec3 up = cross(uWing, uNose);
    for (int i = 0; i < 2; i++) {
      float s = i == 0 ? -1.0 : 1.0;
      vec3 to = vWp - cameraPosition - uWing * s * ${ASIDE.toFixed(1)} + up * ${BELOW.toFixed(1)};
      float l = length(to);
      to /= l;
      float c = dot(to, normalize(uNose + uWing * s * ${OUT.toFixed(2)} + up * 0.02));
      // A hard bright spot with a wide soft edge around it.
      float spot = 0.75 * smoothstep(0.962, 0.985, c) + 0.32 * smoothstep(0.80, 0.97, c);
      sum += vec3(0.88, 0.96, 1.08) * uBeam * spot * (0.2 + 0.8 * max(dot(n, -to), 0.0)) * 3.0 * l / (l + 34.0) * smoothstep(620.0, 120.0, l) / (1.0 + l * l / 34000.0);
    }
  }
  return sum;
}
// Pale stone close to a big lamp would only be white: this keeps what is on it, and the instruments before it, readable.
vec3 dazzle(vec3 c) { return c / (1.0 + 0.6 * uBeam * max(c.r, max(c.g, c.b))); }
`;

/** The two headlights that come on by themselves where it is dark: when they burn, and the dust that lights up in them. */
export class Beams {
  readonly group = new Group();
  on = false;
  private age = 9;

  constructor() {
    const long = 110;
    const g = new ConeGeometry(long * 0.2, long, 28, 1, true).translate(0, -long / 2, 0).rotateX(Math.PI / 2);
    const material = new ShaderMaterial({
      uniforms: { uBeam: beam.uBeam },
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      blending: AdditiveBlending,
      vertexShader: /* glsl */ `
        varying float vAt; varying vec3 vN, vV;
        void main() {
          vAt = -position.z / ${long.toFixed(1)};
          vec4 p = modelViewMatrix * vec4(position, 1.0);
          vN = normalMatrix * normal; vV = p.xyz;
          gl_Position = projectionMatrix * p;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uBeam; varying float vAt; varying vec3 vN, vV;
        void main() {
          float a = smoothstep(0.02, 0.12, vAt) * pow(1.0 - clamp(vAt, 0.0, 1.0), 1.6) * pow(abs(dot(normalize(vN), normalize(vV))), 1.5);
          gl_FragColor = vec4(vec3(0.75, 0.9, 1.1) * a * 0.16 * uBeam, 1.0);
        }`,
    });
    for (const s of [-1, 1]) {
      const cone = new Mesh(g, material);
      cone.position.set(s * ASIDE, -BELOW, -2);
      cone.rotation.y = -s * OUT;
      cone.renderOrder = 5;
      cone.frustumCulled = false;
      this.group.add(cone);
    }
  }

  /** `dark`: they are needed. Returns whether they have just gone on or off. */
  update(dt: number, dark: boolean, ship: Quaternion): boolean {
    beam.uNose.value.set(0, 0, -1).applyQuaternion(ship);
    beam.uWing.value.set(1, 0, 0).applyQuaternion(ship);
    const turned = dark !== this.on;
    if (turned) this.age = 0;
    this.on = dark;
    this.age += dt;
    // Big lamps strike, go out once more, and then warm up.
    const t = this.age;
    beam.uBeam.value = dark ? (t < 0.05 ? 0.8 : t < 0.12 ? 0.1 : Math.min(1, 0.55 + (t - 0.12) * 1.6)) : Math.max(0, 1 - t / 0.18);
    this.group.visible = beam.uBeam.value > 0;
    return turned;
  }
}

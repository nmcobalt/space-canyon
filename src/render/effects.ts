import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  IcosahedronGeometry,
  InstancedMesh,
  LineSegments,
  Matrix4,
  MeshBasicMaterial,
  Quaternion,
  ShaderMaterial,
  TetrahedronGeometry,
  Vector3,
} from "three";

/** Dust hanging in the air. It stretches with speed, which is most of what makes the canyon feel fast. */
export class Dust {
  readonly lines: LineSegments;
  private uniforms = { uCam: { value: new Vector3() }, uVel: { value: new Vector3() }, uGone: { value: new Vector3() }, uThick: { value: 1 }, uColor: { value: new Color("#ffd9b0") } };

  constructor(count = 1100) {
    const pos = new Float32Array(count * 6);
    const end = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
      for (let k = 0; k < 3; k++) pos[i * 6 + k] = pos[i * 6 + 3 + k] = Math.random() * 130;
      end[i * 2 + 1] = 1;
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(pos, 3));
    g.setAttribute("end", new BufferAttribute(end, 1));
    const m = new ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute float end;
        uniform vec3 uCam, uVel, uGone;
        uniform float uThick;
        varying float vA;
        void main() {
          vec3 p = mod(position - uCam - uGone, 130.0) - 65.0;
          float far = length(p);
          float speed = length(uVel);
          vA = smoothstep(65.0, 30.0, far) * smoothstep(3.0, 9.0, far) * (0.32 + 0.6 * smoothstep(60.0, 300.0, speed)) * (1.0 - end * 0.85) * uThick;
          vec3 w = uCam + p - uVel * end * (0.014 + 0.012 * smoothstep(100.0, 300.0, speed));
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor; varying float vA;
        void main() { gl_FragColor = vec4(uColor * vA, vA); }`,
    });
    this.lines = new LineSegments(g, m);
    this.lines.frustumCulled = false;
  }

  tint(color: string): void {
    this.uniforms.uColor.value.set(color);
  }

  /** `gone`: how far the ship has come, where the ship itself always stays at 0. `thick`: how much dust there is. */
  update(cam: Vector3, vel: Vector3, gone?: Vector3, thick = 1): void {
    this.uniforms.uCam.value.copy(cam);
    this.uniforms.uVel.value.copy(vel);
    if (gone) this.uniforms.uGone.value.copy(gone);
    else this.uniforms.uGone.value.set(0, 0, 0);
    this.uniforms.uThick.value = thick;
  }
}

/** Laser bolts in the air, and the flash where one lands. */
export class Bolts {
  readonly mesh: InstancedMesh;
  readonly flashes: InstancedMesh;
  private flash: { at: Vector3; life: number }[] = [];
  private m = new Matrix4();
  private q = new Quaternion();
  private s = new Vector3();
  private dir = new Vector3();
  private at = new Vector3();
  private static readonly Z = new Vector3(0, 0, 1);

  constructor(color = new Color(0.35, 3.2, 2.1), flash = new Color(1.4, 3.2, 2.4)) {
    this.mesh = new InstancedMesh(new BoxGeometry(0.16, 0.16, 1), new MeshBasicMaterial({ color }), 64);
    this.flashes = new InstancedMesh(new IcosahedronGeometry(1, 1), new MeshBasicMaterial({ color: flash }), 24);
    for (const mesh of [this.mesh, this.flashes]) {
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.count = 0;
    }
  }

  /** The bolts glow in this colour, and their flashes a little paler. */
  tint([r, g, b]: [number, number, number]): void {
    (this.mesh.material as MeshBasicMaterial).color.setRGB(r, g, b);
    (this.flashes.material as MeshBasicMaterial).color.setRGB(r * 0.8 + 0.8, g * 0.8 + 0.8, b * 0.8 + 0.8);
  }

  hit(at: Vector3): void {
    this.flash.push({ at: at.clone(), life: 0.16 });
    if (this.flash.length > 24) this.flash.shift();
  }

  update(dt: number, bolts: readonly { pos: Vector3; vel: Vector3 }[], eye: Vector3): void {
    this.mesh.count = Math.min(64, bolts.length);
    for (let i = 0; i < this.mesh.count; i++) {
      const b = bolts[i]!;
      this.q.setFromUnitVectors(Bolts.Z, this.dir.copy(b.vel).normalize());
      // Thicker far away, or a bolt would be thinner than a pixel there. Short and thin as it leaves the gun, or it
      // would fill the side window.
      const far = b.pos.distanceTo(eye);
      const wide = Math.min(1, 0.35 + far / 60) + far / 130;
      const long = Math.min(9, Math.max(0.5, far - 3.5));
      this.at.copy(b.pos).addScaledVector(this.dir, -long / 2);
      this.mesh.setMatrixAt(i, this.m.compose(this.at, this.q, this.s.set(wide, wide, long)));
    }
    this.mesh.instanceMatrix.needsUpdate = true;

    this.flash = this.flash.filter((f) => (f.life -= dt) > 0);
    this.flashes.count = this.flash.length;
    this.flash.forEach((f, i) => {
      const size = Math.sin((f.life / 0.16) * Math.PI) * (0.9 + f.at.distanceTo(eye) / 160);
      this.flashes.setMatrixAt(i, this.m.compose(f.at, this.q.identity(), this.s.setScalar(Math.max(0.01, size))));
    });
    this.flashes.instanceMatrix.needsUpdate = true;
  }
}

/** Splinters thrown off by a hit. */
export class Sparks {
  readonly mesh: InstancedMesh;
  private pos: Vector3[] = [];
  private vel: Vector3[] = [];
  private life: Float32Array;
  private next = 0;
  private m = new Matrix4();
  private q = new Quaternion();
  private s = new Vector3();
  private axis = new Vector3(0.6, 0.7, 0.4).normalize();

  constructor(private count = 260) {
    this.mesh = new InstancedMesh(new TetrahedronGeometry(0.09), new MeshBasicMaterial(), count);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.life = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      this.pos.push(new Vector3());
      this.vel.push(new Vector3());
      this.mesh.setColorAt(i, new Color(1, 1, 1));
      this.mesh.setMatrixAt(i, this.m.makeScale(0, 0, 0));
    }
  }

  burst(at: Vector3, normal: Vector3, along: Vector3, n: number, color: Color): void {
    for (let k = 0; k < n; k++) {
      const i = this.next;
      this.next = (this.next + 1) % this.count;
      this.pos[i]!.copy(at);
      this.vel[i]!
        .set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5)
        .multiplyScalar(46)
        .addScaledVector(normal, 8 + Math.random() * 22)
        .addScaledVector(along, 0.75 + Math.random() * 0.4);
      this.life[i] = 0.5 + Math.random() * 0.8;
      this.mesh.setColorAt(i, color);
    }
    this.mesh.instanceColor!.needsUpdate = true;
  }

  /** `eye` is the pilot: nothing flies through the glass. */
  update(dt: number, eye: Vector3): void {
    for (let i = 0; i < this.count; i++) {
      if (this.life[i]! <= 0) continue;
      this.life[i]! -= dt;
      this.vel[i]!.y -= 24 * dt;
      this.pos[i]!.addScaledVector(this.vel[i]!, dt);
      const size = Math.min(1, Math.max(0, this.life[i]! * 2.5), Math.max(0, this.pos[i]!.distanceTo(eye) - 2) / 4);
      this.q.setFromAxisAngle(this.axis, this.life[i]! * 17 + i);
      this.mesh.setMatrixAt(i, this.m.compose(this.pos[i]!, this.q, this.s.setScalar(size)));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

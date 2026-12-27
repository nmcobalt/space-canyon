import {
  BoxGeometry,
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DynamicDrawUsage,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Quaternion,
  Vector3,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { ASSIST, type Flight } from "../core/flight";
import type { Turret } from "../core/turrets";
import type { World } from "../core/world";
import { diamond, FOE, FOE_GLOW, placeMark, Wreck } from "./foe";

const MOST = 72;
/** The drawing is this much bigger than it is laid out. */
const SIZE = 1.45;

const merged = (parts: BufferGeometry[]): BufferGeometry => mergeGeometries(parts.map((g) => g.toNonIndexed())).scale(SIZE, SIZE, SIZE);

/** The head: a split egg of plates with two long barrels. Looks along -z. */
const headParts = (): { shell: BufferGeometry; guns: BufferGeometry } => {
  const shell: BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    const cheek = new ConeGeometry(1.5, 3.6, 5);
    cheek.rotateX(-Math.PI / 2).scale(0.55, 0.85, 1).translate(s * 1.05, 0.05, 0.25);
    shell.push(cheek);
  }
  shell.push(new BoxGeometry(1.5, 1.2, 2.4).translate(0, -0.1, 0.5));
  const guns: BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    guns.push(new CylinderGeometry(0.2, 0.28, 3.4, 6).rotateX(Math.PI / 2).translate(s * 0.55, 0.1, -2));
    guns.push(new CylinderGeometry(0.34, 0.34, 0.7, 6).rotateX(Math.PI / 2).translate(s * 0.55, 0.1, -3.3));
  }
  return { shell: merged(shell), guns: merged(guns) };
};

/** Instead of the barrels, for one that fires missiles: two boxes of four tubes on a post. */
const podParts = (): { shell: BufferGeometry; tubes: BufferGeometry } => {
  const shell: BufferGeometry[] = [new BoxGeometry(1.1, 0.9, 1.5).translate(0, -0.2, 0.3)];
  const tubes: BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    shell.push(new BoxGeometry(1.5, 1.5, 3).translate(s * 1.3, 0.3, -0.2));
    shell.push(new BoxGeometry(1.7, 0.22, 0.5).translate(s * 1.3, 1.12, 0.6));
    for (const x of [-0.36, 0.36]) for (const y of [-0.36, 0.36]) tubes.push(new CylinderGeometry(0.29, 0.29, 0.35, 8).rotateX(Math.PI / 2).translate(s * 1.3 + x, 0.3 + y, -1.78));
  }
  return { shell: merged(shell), tubes: merged(tubes) };
};

/** Draws the turrets, the glow that warns of a shot, the mark on the one in the player's sights, and their end. */
export class TurretView {
  readonly group = new Group();
  private feet: InstancedMesh;
  private heads: InstancedMesh;
  private barrels: InstancedMesh;
  private pods: InstancedMesh;
  private tubes: InstancedMesh;
  private eyes: InstancedMesh;
  private wrecks: Wreck[] = [];
  private nextWreck = 0;
  private lead = diamond();
  private m = new Matrix4();
  private q = new Quaternion();
  private s = new Vector3();
  private p = new Vector3();
  private forward = new Vector3();
  private color = new Color();
  private static readonly HOT = new Color("#7dffe0");
  private static readonly COLD = new Color(FOE);

  constructor() {
    const plate = new MeshLambertMaterial({ color: "#d8ccd6", emissive: "#4a3346", flatShading: true });
    const dark = new MeshLambertMaterial({ color: "#5a4a58", emissive: "#2a1526", flatShading: true });
    const { shell, guns } = headParts();
    const foot = merged([
      new CylinderGeometry(1, 1.9, 1.5, 6).translate(0, 0.75, 0),
      new CylinderGeometry(1.35, 1.35, 0.35, 6).translate(0, 1.5, 0),
    ]);
    this.feet = new InstancedMesh(foot, dark, MOST);
    this.heads = new InstancedMesh(shell, plate, MOST);
    this.barrels = new InstancedMesh(guns, dark, MOST);
    const pod = podParts();
    this.pods = new InstancedMesh(pod.shell, plate, MOST);
    this.tubes = new InstancedMesh(pod.tubes, dark, MOST);
    this.eyes = new InstancedMesh(new IcosahedronGeometry(0.42, 0), new MeshBasicMaterial(), MOST);
    for (const mesh of [this.feet, this.heads, this.barrels, this.pods, this.tubes, this.eyes]) {
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.castShadow = mesh !== this.eyes;
      this.group.add(mesh);
    }
    this.eyes.setColorAt(0, new Color());
    const model = new Group();
    model.add(new Mesh(shell, plate), new Mesh(guns, dark), new Mesh(new BoxGeometry(1.4, 1, 1.6), plate), new Mesh(new BoxGeometry(0.9, 0.7, 1.8), dark));
    model.children.forEach((c, i) => c.position.set([0.2, -0.3, 0.8, -0.8][i]!, 0.3, [0.3, -0.8, 0.4, 0.2][i]!));
    for (let i = 0; i < 2; i++) this.wrecks.push(new Wreck(model));
    this.group.add(...this.wrecks.map((w) => w.group), this.lead);
  }

  blow(t: Turret): void {
    this.wrecks[this.nextWreck]!.blow(t.pos, t.quat, this.s.set(0, 0, 0), this.p.set(0, 1, 0));
    this.nextWreck = (this.nextWreck + 1) % this.wrecks.length;
  }

  clear(): void {
    for (const w of this.wrecks) w.clear();
  }

  update(dt: number, list: readonly Turret[], player: Flight, world: World, eye: Vector3, view: Quaternion, pixel: number): void {
    for (const w of this.wrecks) w.update(dt, world);
    const alive = list.filter((t) => t.alive).slice(0, MOST);
    this.feet.count = Math.min(MOST, list.length);
    for (let i = 0; i < this.feet.count; i++) {
      const { mount, size } = list[i]!;
      this.feet.setMatrixAt(i, this.m.makeScale(size, size, size).setPosition(mount.x, mount.y, mount.z));
    }
    this.eyes.count = alive.length;
    let guns = 0;
    let pods = 0;
    alive.forEach((t, i) => {
      this.m.compose(t.pos, t.quat, this.s.setScalar(t.size));
      const { rocket } = t.mount;
      (rocket ? this.pods : this.heads).setMatrixAt(rocket ? pods : guns, this.m);
      (rocket ? this.tubes : this.barrels).setMatrixAt(rocket ? pods++ : guns++, this.m);
      // Between the barrels: a spark that grows into a glare just before it fires.
      const heat = t.shots > 0 ? 1 : t.charge;
      const far = t.pos.distanceTo(eye);
      this.p.set(0, 0.15, (-2 - heat * 3.4) * t.size).applyQuaternion(t.quat).add(t.pos);
      this.eyes.setMatrixAt(i, this.m.compose(this.p, this.q.identity(), this.s.setScalar(1.5 + far / 300 + heat * (1.6 + far / 90))));
      this.eyes.setColorAt(i, this.color.copy(FOE_GLOW).multiplyScalar(0.4 + heat * 1.1));
    });
    this.heads.count = this.barrels.count = guns;
    this.pods.count = this.tubes.count = pods;
    for (const mesh of [this.feet, this.heads, this.barrels, this.pods, this.tubes, this.eyes]) mesh.instanceMatrix.needsUpdate = true;
    this.eyes.instanceColor!.needsUpdate = true;

    this.lead.visible = false;
    if (!player.mark || !player.alive) return;
    const off = this.p.copy(player.mark).sub(player.pos).angleTo(this.forward.set(0, 0, -1).applyQuaternion(player.quat));
    const far = player.mark.distanceTo(eye);
    placeMark(this.lead, player.mark, view, Math.max(3.4, far * pixel * 15), far, pixel);
    this.lead.material.uniforms.uPart!.value = off < ASSIST ? 1 : 0;
    this.lead.material.uniforms.uColor!.value = off < ASSIST ? TurretView.HOT : TurretView.COLD;
  }
}

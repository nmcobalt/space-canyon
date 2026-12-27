import { BoxGeometry, Color, CylinderGeometry, DirectionalLight, Fog, Group, HemisphereLight, Mesh, MeshBasicMaterial, MeshLambertMaterial, PerspectiveCamera, PMREMGenerator, Scene, SpotLight, type WebGLRenderer } from "three";
import type { ShipId } from "../core/data";
import { clamp, ease } from "../core/noise";
import { buildShip } from "./ships";
import { lampGlow } from "./yard";

/** The hall where the ships stand: one turning plate under hard light, and the rest in the dark. */
export class Hangar {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(34, 1, 0.5, 200);
  private plate = new Group();
  private ships = new Map<ShipId, Group>();
  private lamps = lampGlow();
  private shown?: ShipId;
  private angle = 0.7;
  /** 1 while a ship comes up, then 0. */
  private rise = 0;
  private side = 0;
  private lift = 0;

  constructor(renderer: WebGLRenderer) {
    const { scene } = this;
    scene.background = new Color("#0b0a0e");
    scene.fog = new Fog("#0b0a0e", 26, 110);
    const metal = new MeshLambertMaterial({ color: "#4a4550", flatShading: true });
    const dark = new MeshLambertMaterial({ color: "#26232b", flatShading: true });
    const lamp = new MeshBasicMaterial({ color: new Color(2.6, 1.25, 0.4) });
    const cold = new MeshBasicMaterial({ color: new Color(0.7, 1.2, 1.5) });
    const add = (g: BoxGeometry | CylinderGeometry, m: MeshLambertMaterial | MeshBasicMaterial, x = 0, y = 0, z = 0, to: Group | Scene = scene): Mesh => {
      const mesh = new Mesh(g, m);
      mesh.position.set(x, y, z);
      mesh.receiveShadow = true;
      to.add(mesh);
      return mesh;
    };
    add(new BoxGeometry(120, 1, 120), dark, 0, -3.1, 0);
    for (let i = -6; i <= 6; i++) add(new BoxGeometry(0.12, 0.02, 120), metal, i * 6, -2.58, 0);
    // The plate it turns on, with a ring of light in the floor.
    add(new CylinderGeometry(7.4, 7.8, 0.5, 12), metal, 0, -2.5, 0, this.plate);
    add(new CylinderGeometry(8.1, 8.1, 0.06, 48), lamp, 0, -2.58, 0);
    add(new CylinderGeometry(7.95, 7.95, 0.08, 48), dark, 0, -2.57, 0);
    scene.add(this.plate);
    // Ribs of the hall, with lamps between them.
    for (let i = 0; i < 7; i++)
      for (const s of [-1, 1]) {
        const z = -34 + i * 11;
        const x = s * 22;
        add(new BoxGeometry(2.2, 26, 2.6), metal, x, 9, z);
        const beam = add(new BoxGeometry(16, 1.6, 2), metal, s * 15.5, 17, z);
        beam.rotation.z = s * -0.42;
        add(new BoxGeometry(0.2, 7, 0.5), i % 3 === 1 ? lamp : cold, s * 20.8, 4, z);
      }
    add(new BoxGeometry(60, 40, 1), dark, 0, 10, -40);
    for (let i = -3; i <= 3; i++) add(new BoxGeometry(4.6, 0.25, 0.3), cold, i * 6.4, 11, -39.3);

    const key = new SpotLight("#ffe2c0", 1500, 60, 0.6, 0.5);
    key.position.set(9, 17, 13);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.05;
    const rim = new DirectionalLight("#7fc3e0", 2.2);
    rim.position.set(-10, 6, -14);
    // The lamps of the hall, mirrored in whatever shines.
    const mirror = new PMREMGenerator(renderer);
    scene.environment = mirror.fromScene(scene, 0.03).texture;
    scene.environmentIntensity = 1.4;
    mirror.dispose();
    scene.add(key, key.target, rim, new HemisphereLight("#8b93b8", "#4a2f22", 1.1));
  }

  show(id: ShipId): void {
    if (this.shown === id) return;
    let ship = this.ships.get(id);
    if (!ship) {
      ship = buildShip(id, this.lamps);
      this.ships.set(id, ship);
      this.plate.add(ship);
    }
    for (const [k, s] of this.ships) s.visible = k === id;
    this.shown = id;
    this.rise = 1;
  }

  /** `look` is the stick: it turns the plate. `left`, `right` and `below` are the parts of the window that the panels cover. */
  update(dt: number, width: number, height: number, [left, right, below]: [number, number, number], look: { x: number; y: number }): void {
    this.angle += (0.28 + look.x * 3) * dt;
    this.lift += (clamp(look.y, -0.25, 1) * 0.5 - this.lift) * ease(dt, 0.15);
    this.rise *= Math.exp(-dt * 5);
    this.plate.rotation.y = this.angle;
    const ship = this.shown && this.ships.get(this.shown);
    // It comes down onto its wheels.
    if (ship) ship.position.y = this.rise * 1.6;
    this.lamps.uniforms.uTime!.value += dt;
    // The ship stands in the middle of what is left free, at a size that fits there.
    const free = Math.max(0.25, 1 - left - right);
    const cam = this.camera;
    cam.aspect = width / height;
    const fit = Math.max(1, 1.25 / (cam.aspect * free), 0.62 / (1 - below));
    const far = 19 * fit;
    const up = 0.15 + this.lift;
    cam.position.set(0, Math.sin(up) * far, Math.cos(up) * far);
    cam.lookAt(0, -0.3, 0);
    this.side = (right - left) / 2;
    cam.setViewOffset(width, height, this.side * width, (below / 2) * height, width, height);
    cam.updateProjectionMatrix();
  }
}

import {
  Mesh,
  MeshBasicMaterial,
  CylinderGeometry,
  DoubleSide,
  type MeshLambertMaterial,
  ACESFilmicToneMapping,
  Color,
  DirectionalLight,
  Group,
  HalfFloatType,
  HemisphereLight,
  PCFShadowMap,
  PerspectiveCamera,
  Quaternion,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
} from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { LIGHT } from "../device";
import { Canyon, type Ground } from "../core/canyon";
import type { CourseKind } from "../core/course";
import { ASTRAY, type Craft, type Flight, type FlightEvent } from "../core/flight";
import { clamp, ease } from "../core/noise";
import type { Hunt } from "../core/hunt";
import type { MissileEvent, Missiles } from "../core/missiles";
import type { Rwr } from "../core/rwr";
import type { World } from "../core/world";
import { Clouds } from "./clouds";
import { Cockpit, HUD_SCALE } from "./cockpit";
import { Beams } from "./beams";
import { Bolts, Dust, Sparks } from "./effects";
import { FoeView } from "./foe";
import { CoreView } from "./core";
import { Hud } from "./hud";
import { DOOM, type Cordon } from "../core/cordon";
import type { Loadout } from "../core/data";
import type { StarClass } from "../core/galaxy";
import type { Battery, BatteryEvent } from "../core/turrets";
import { bricksMaterial } from "./blocks";
import { FITTINGS_GLSL, HullTerrain, hullMaterial, laneMaterial, shipGlow } from "./hull";
import { Mirror } from "./mirror";
import { MissileView } from "./missiles";
import { GIANT_SHIP, lookAt, lookUniforms, luma, RED_DESERT, wear } from "./planet";
import { PlantView } from "./plant";
import { makeMurk, makeSky, makeSpace, makeVoid } from "./sky";
import { rockMaterial } from "./rock";
import { RockTerrain, VIEW_AHEAD, VIEW_BEHIND, type Terrain } from "./terrain";
import { TurretView } from "./turrets";
import { sandMaterial } from "./camp";
import { worksMaterial } from "./works";

const FOV = 74;
const SHADOW = 300;
/** So many texels each way. */
const TEXELS = LIGHT ? 1024 : 2048;
/** The fewest pixels for each one of the page, when the machine cannot keep up. */
const LEAST = 0.7;
/** A phone has very many, very small ones. The world begins with this many, and the hologram, which has to be read, gets up to so many. */
const PIXELS = 700_000;
const SHARP = 2_400_000;
const dense = (most: number): number => Math.min(window.devicePixelRatio, Math.sqrt(most / Math.max(1, window.innerWidth * window.innerHeight)));
/** Draws one flight from the pilot's seat. */
export class View {
  readonly renderer: WebGLRenderer;
  readonly hud = new Hud();
  private scene = new Scene();
  private camera = new PerspectiveCamera(FOV, 1, 0.08, 5000);
  private ship = new Group();
  private look = RED_DESERT;
  private uniforms = lookUniforms(this.look);
  private clock = { value: 0 };
  private rocks = new Map<Ground, MeshLambertMaterial>();
  private skin = hullMaterial(this.uniforms, "skin", this.clock);
  private block = hullMaterial(this.uniforms, "block", this.clock);
  private leaf = hullMaterial(this.uniforms, "leaf", this.clock);
  private lanes = laneMaterial(this.clock);
  private fits = bricksMaterial(this.uniforms, this.clock, shipGlow(), "hull", { more: FITTINGS_GLSL });
  private works = worksMaterial(this.uniforms, this.clock);
  private sand = sandMaterial(this.uniforms, this.clock);
  private air = makeSky(this.uniforms, this.clock);
  private clouds: Clouds;
  private space = makeSpace(this.uniforms);
  private void = makeVoid(this.uniforms);
  private murk = makeMurk(this.uniforms);
  private skies: Record<CourseKind, Mesh> = { canyon: this.air, ice: this.air, cave: this.murk, moon: this.void, trench: this.space, shaft: this.murk };
  /** What is seen through the opening at the beginning of a closed way. */
  private outer: Partial<Record<CourseKind, Mesh>> = { shaft: this.space, cave: this.void };
  private fill: HemisphereLight;
  private sun: DirectionalLight;
  /** The other one, where there are two. It throws no shadows, but its colour gets into those of the first. */
  private sun2 = new DirectionalLight("#000000", 0);
  private cockpit = new Cockpit(this.hud.canvas, this.uniforms);
  private inner: RenderPass;
  /** How much of the sun reaches the ship: 0 in the shade of the walls. */
  private lit = 1;
  private beams = new Beams();
  /** The headlights have just gone on or off. */
  switched = false;
  private dust = new Dust();
  private sparks = new Sparks();
  private bolts = new Bolts();
  private foeBolts = new Bolts(new Color(4.2, 0.6, 3.1), new Color(4, 1.4, 3.2));
  /** One for each enemy that can be there at the same time. */
  private foes = Array.from({ length: 4 }, () => new FoeView(this.uniforms));
  private seats = new Map<Flight, FoeView>();
  /** The one big shot at whoever has left. */
  private doom = new Mesh(new CylinderGeometry(26, 2, 420, 12, 1, true).translate(0, 210, 0), new MeshBasicMaterial({ color: new Color(9, 1.4, 6.5), side: DoubleSide }));
  private flak = new Bolts(new Color(4.2, 0.6, 3.1), new Color(4, 1.4, 3.2));
  private turrets = new TurretView();
  private missiles = new MissileView();
  private core = new CoreView(hullMaterial({ ...this.uniforms, uStrata: { value: GIANT_SHIP.strata.map((c) => new Color(c)) }, uSand: { value: new Color(GIANT_SHIP.sand) } }, "block", this.clock), this.works);
  private plant = new PlantView(this.uniforms, this.clock);
  private mirror = new Mirror();
  private pass: RenderPass;
  private foePos = new Vector3();
  private foeQuat = new Quaternion();
  private eyeQuat = new Quaternion();
  private terrain?: Terrain;
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private grade: ShaderPass;
  private ratio = LIGHT ? dense(PIXELS) : Math.min(window.devicePixelRatio, 1.5);
  /** The size of the picture of the world. */
  private pixels = new Vector2();
  /** Pictures of the flight so far. */
  private count = 0;
  private trauma = 0;
  private hurt = 0;
  private time = 0;
  private hudWait = 0;
  private spin = new Vector3();
  private lookYaw = 0;
  private lookPitch = 0;
  private tmp = new Vector3();
  private tmp2 = new Vector3();
  private q = new Quaternion();
  private ray = new Vector3();
  private rayOut = new Vector3();

  constructor(canvas: HTMLCanvasElement) {
    const r = (this.renderer = new WebGLRenderer({ canvas, powerPreference: "high-performance" }));
    r.toneMapping = ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = true;
    r.shadowMap.type = PCFShadowMap;

    this.sun = new DirectionalLight(this.look.sun, this.look.sunPower);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(TEXELS, TEXELS);
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -SHADOW;
    sc.right = sc.top = SHADOW;
    sc.near = 1;
    sc.far = 1500;
    this.sun.shadow.normalBias = 0.8;
    this.sun.shadow.bias = -0.0006;
    this.fill = new HemisphereLight(new Color(this.look.fill), new Color(this.look.bounce), 2.5);

    this.ship.add(this.camera, this.cockpit.mask, this.beams.group);
    this.clouds = new Clouds(this.uniforms, this.clock);
    this.scene.add(this.clouds.mesh, this.air, this.space, this.void, this.murk, this.sun, this.sun.target, this.sun2, this.fill, this.ship, this.dust.lines, this.sparks.mesh, this.bolts.mesh, this.bolts.flashes, this.foeBolts.mesh, this.foeBolts.flashes, ...this.foes.map((v) => v.group), this.doom, this.flak.mesh, this.flak.flashes, this.turrets.group, this.missiles.group, this.core.group, this.plant.group);

    this.composer = new EffectComposer(r, new WebGLRenderTarget(4, 4, { type: HalfFloatType, samples: LIGHT ? 2 : 4 }));
    this.bloom = new UnrealBloomPass(new Vector2(4, 4), 0.32, 0.7, 1.0);
    // Glow is soft anyway: half the pixels each way look the same for a quarter of the work.
    const size = this.bloom.setSize.bind(this.bloom);
    this.bloom.setSize = (w, h) => size(w / 2, h / 2);
    // The last pass also does the tone mapping, which saves a pass over the whole screen.
    this.grade = new ShaderPass({
      uniforms: { tDiffuse: { value: null }, uHurt: { value: 0 }, uRush: { value: 0 } },
      vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse; uniform float uHurt, uRush; varying vec2 vUv;
        void main() {
          vec2 p = vUv - 0.5;
          float r2 = dot(p, p);
          vec2 split = p * r2 * (0.012 * uRush + 0.03 * uHurt);
          vec3 c = vec3(texture2D(tDiffuse, vUv + split).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - split).b);
          c *= 1.0 - r2 * (0.55 + 0.35 * uRush);
          c = mix(c, vec3(0.9, 0.09, 0.03), clamp(uHurt, 0.0, 1.0) * smoothstep(0.08, 0.55, r2) * 0.75);
          gl_FragColor = vec4(max(c, 0.0), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.composer.addPass((this.pass = new RenderPass(this.scene, this.camera)));
    this.composer.addPass((this.inner = new RenderPass(this.cockpit.scene, this.cockpit.camera)));
    this.inner.clear = false;
    this.inner.clearDepth = true;
    if (LIGHT) {
      // The shadows outside and those in the cockpit take turns, a picture each: they hardly change in between.
      const turns = (odd: number) => (): void => void (r.shadowMap.needsUpdate = this.count % 2 === odd);
      this.scene.onBeforeRender = turns(1);
      this.cockpit.scene.onBeforeRender = turns(0);
    }
    this.composer.addPass(this.bloom);
    this.composer.addPass(this.grade);
    this.resize();
  }

  /** `suns`: what shines there, the brightest first. `green`: on a planet where things grow. */
  setWorld(world: World, d: number, loadout: Loadout, suns: readonly StarClass[], green = false): void {
    this.bolts.tint(loadout.weapon.glow);
    this.core.setCore(world.core);
    this.terrain?.dispose();
    if (this.terrain) this.scene.remove(this.terrain.group);
    const { course } = world;
    this.look = lookAt(green && world.kind === "canyon" ? "green" : world.kind, suns);
    this.hud.pale = luma(this.look.sand) > 0.4;
    wear(this.uniforms, this.look);
    this.cockpit.setShip(loadout, this.look);
    this.sun.color.set(this.look.sun);
    this.sun.intensity = this.look.sunPower;
    // Where no sun gets in, nothing throws a shadow either, and that saves drawing everything twice.
    this.sun.castShadow = this.look.sunPower > 0;
    this.sun2.color.set(this.look.sun2);
    this.sun2.intensity = this.look.sun2Power;
    this.sun2.position.copy(this.uniforms.uSun2.value);
    this.fill.color.set(this.look.fill);
    this.fill.groundColor.set(this.look.bounce);
    this.dust.tint(this.look.dust);
    this.terrain = course instanceof Canyon ? new RockTerrain(world, this.rockOf(course.material), this.works, this.sand) : new HullTerrain(world, this.skin, this.block, this.leaf, this.works, this.lanes, this.fits);
    this.scene.add(this.terrain.group);
    this.plant.setWorld(world, this.look);
    this.terrain.update(d, 99);
    this.trauma = this.hurt = 0;
    for (const v of this.foes) v.clear();
    this.seats.clear();
    this.turrets.clear();
    this.missiles.clear();
  }

  /** The headlights are on. */
  get lamps(): boolean {
    return this.beams.on;
  }

  private rockOf(ground: Ground): MeshLambertMaterial {
    let m = this.rocks.get(ground);
    if (!m) this.rocks.set(ground, (m = rockMaterial(this.uniforms, this.clock, ground)));
    return m;
  }

  resize(): void {
    const { innerWidth: w, innerHeight: h } = window;
    if (!w || !h) return;
    this.renderer.setPixelRatio(LIGHT ? Math.max(this.ratio, dense(SHARP)) : this.ratio);
    this.pixels.set(Math.floor(w * this.ratio), Math.floor(h * this.ratio));
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(this.ratio);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
  }

  /** Fewer pixels when the machine cannot keep up. Returns false when there is nothing left to give. */
  easeLoad(): boolean {
    if (this.ratio <= LEAST) return false;
    this.ratio = Math.max(LEAST, this.ratio * 0.8);
    this.resize();
    return true;
  }

  event(e: FlightEvent, f: Craft): void {
    if (e.type === "hit") {
      const force = clamp(e.damage / 60, 0.25, 1);
      this.trauma = Math.min(1, this.trauma + 0.35 + force * 0.6);
      this.tmp.copy(e.normal).negate().applyQuaternion(this.q.copy(f.quat).invert());
      // A shot from behind lights the shield up at the edge of the view, or nobody would see it.
      if (e.by === "bolt" && this.tmp.z > 0.3) {
        this.tmp.z = 0;
        if (this.tmp.length() < 0.05) this.tmp.set(Math.random() - 0.5, 0.4, 0);
        this.tmp.normalize().setZ(-0.15);
      }
      if (e.on === "shield") this.cockpit.hitShield(this.tmp, 0.5 + force * 0.9, f.shield <= 0);
      else {
        this.cockpit.hitHull(this.tmp, 0.5 + force);
        this.hurt = 0.5 + force * 0.6;
      }
      const color = e.on === "shield" ? new Color(0.35, 0.95, 1.3) : new Color(2, 0.8, 0.22);
      this.sparks.burst(e.point, e.normal, f.vel, Math.round(12 + force * 40), color);
    } else if (e.type === "impact") {
      this.bolts.hit(e.point);
      if (!e.ship) this.sparks.burst(e.point, e.normal, this.tmp.set(0, 0, 0), 5, new Color(2, 0.9, 0.35));
    } else if (e.type === "shieldDown") this.hurt = 0.7;
    else if (e.type === "boost") this.trauma = Math.min(1, this.trauma + 0.25);
    else if (e.type === "crash") {
      this.trauma = 1;
      this.hurt = 1.6;
      this.spin.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() > 0.5 ? 1 : -1).multiplyScalar(2.4);
      this.sparks.burst(f.pos, f.clearNormal, this.tmp.copy(f.vel).multiplyScalar(0.3), 160, new Color(4, 1.5, 0.4));
    }
  }

  /** Who draws this enemy: the same one from its first moment to its last. */
  private seat(foe: Flight): FoeView {
    let v = this.seats.get(foe);
    if (!v) this.seats.set(foe, (v = this.foes.find((o) => ![...this.seats.values()].includes(o)) ?? this.foes[0]!));
    return v;
  }

  /** The same for an enemy, seen from outside. */
  foeEvent(e: FlightEvent, foe: Flight): void {
    if (e.type === "impact") {
      this.foeBolts.hit(e.point);
      if (!e.ship) this.sparks.burst(e.point, e.normal, this.tmp.set(0, 0, 0), 3, new Color(2, 0.9, 0.35));
    } else if (e.type === "hit") {
      const color = e.on === "shield" ? new Color(2.4, 0.7, 2.2) : new Color(2.6, 1.2, 0.35);
      this.sparks.burst(e.point, e.normal, foe.vel, e.on === "shield" ? 8 : 16, color);
    } else if (e.type === "crash") {
      this.seat(foe).blow(foe);
      this.sparks.burst(foe.pos, foe.clearNormal, this.tmp.copy(foe.vel).multiplyScalar(0.5), 110, new Color(4, 1.6, 0.5));
    }
  }

  missileEvent(e: MissileEvent, f: Flight): void {
    this.missiles.event(e);
    if (e.type !== "blast") return;
    this.sparks.burst(e.at, new Vector3(0, 1, 0), this.tmp.set(0, 0, 0), 30, new Color(4, 1.6, 0.5));
    // One that goes off close by shakes the ship, even if it does no harm.
    this.trauma = Math.min(1, this.trauma + 0.5 * clamp(1 - e.at.distanceTo(f.pos) / 90, 0, 1));
  }

  batteryEvent(e: BatteryEvent): void {
    if (e.type === "impact") {
      this.flak.hit(e.point);
      if (!e.ship) this.sparks.burst(e.point, e.normal, this.tmp.set(0, 0, 0), 3, new Color(2, 0.9, 0.35));
    } else if (e.type === "down") {
      this.turrets.blow(e.turret);
      this.sparks.burst(e.turret.pos, new Vector3(0, 1, 0), this.tmp.set(0, 0, 0), 60, new Color(4, 1.6, 0.5));
    } else if (e.type === "doomed") {
      this.hurt = 3;
      this.sparks.burst(e.at, new Vector3(0, 1, 0), this.tmp.set(0, 0, 0), 200, new Color(5, 1, 4));
    } else if (e.type === "coreHit") this.core.struck();
    else if (e.type === "coreDown") {
      this.core.blow();
      this.trauma = 1;
    }
  }

  /** Whether the sun reaches the ship, or rock stands before it. Feels its way there in steps as long as the way is free. */
  private sunlight(f: Flight): number {
    const p = this.ray.copy(f.pos);
    let near = 1;
    for (let i = 0, gone = 0; i < 20 && gone < 420; i++) {
      const free = f.world.distance(p, this.rayOut);
      if (free < 0.4 && i) return 0;
      const step = Math.max(2.5, free);
      gone += step;
      if (i) near = Math.min(near, free / 6);
      p.addScaledVector(this.uniforms.uSun.value, step);
    }
    return clamp(near, 0, 1);
  }

  /** `pos` and `quat` are where the ship is drawn; the rest is read from the flight. `best` below 0 hides the HUD. */
  render(dt: number, f: Flight, pos: Vector3, quat: Quaternion, stick: { x: number; y: number }, best: number, hunt: Hunt, battery: Battery, cordon: Cordon, rwr: Rwr, missiles: Missiles, t01: number): void {
    this.time += dt;
    const d = -pos.z;
    // On its way home under a roof the ship looks back along the way.
    const homeward = f.safe && f.world.course.sealed && f.vel.z > 0;
    this.terrain?.update(d, 1, f.astray > 0 || homeward);
    this.clock.value = this.time;
    this.terrain?.animate(this.time, d, homeward);
    f.world.forget(d, VIEW_BEHIND + 300, VIEW_AHEAD + 300);

    this.ship.position.copy(pos);
    const rush = this.head(dt, f, quat, stick);
    const { time: t, camera: cam } = this;

    const hudOn = best >= 0 && f.alive;
    this.glass(dt, hudOn, (gone, scale) => this.hud.draw(gone, t, f, best, scale, hunt, battery, cordon, missiles));

    this.ship.updateMatrixWorld();
    const shade = f.alive ? this.sunlight(f) : 1;
    this.lit += (shade - this.lit) * ease(dt, 0.07);
    const back = cordon.out > 0 ? 1 : f.astray > ASTRAY ? 1 : 0;
    const dark = f.alive && f.world.dark(f.pos);
    this.switched = this.beams.update(dt, dark, this.ship.quaternion);
    this.cockpit.update(dt, t, cam, this.ship.quaternion, this.uniforms.uSun.value, f.alive, { f, hunt, rwr, fight: { hunt, missiles, battery }, back, inside: dark, sun: this.lit });
    cam.getWorldPosition(this.tmp);
    const sky = (d < 700 && this.outer[f.world.kind]) || this.skies[f.world.kind];
    for (const s of Object.values(this.skies)) s.visible = s === sky;
    sky.position.copy(this.tmp);
    this.dust.update(this.tmp, f.alive ? f.vel : this.spin);
    this.sparks.update(dt, this.tmp);
    this.bolts.update(dt, f.guns.bolts, this.tmp);
    this.foeBolts.update(dt, hunt.foes.flatMap((r) => r.flight.guns.bolts), this.tmp);
    const pixel = (2 * Math.tan((cam.fov * Math.PI) / 360)) / window.innerHeight;
    cam.getWorldQuaternion(this.eyeQuat);
    for (const foe of this.seats.keys()) if (!hunt.foes.some((r) => r.flight === foe)) this.seats.delete(foe);
    for (const { flight } of hunt.foes) this.seat(flight);
    for (const v of this.foes) {
      const foe = hunt.foes.find((r) => this.seats.get(r.flight) === v)?.flight;
      if (foe) {
        this.foePos.lerpVectors(foe.wasPos, foe.pos, t01);
        this.foeQuat.slerpQuaternions(foe.wasQuat, foe.quat, t01);
      }
      v.update(dt, foe, this.foePos, this.foeQuat, f, foe === hunt.aimed, this.tmp, this.eyeQuat, pixel);
    }
    this.flak.update(dt, [...battery.guns.bolts, ...cordon.guns.bolts], this.tmp);
    this.doom.visible = !!cordon.doom;
    if (cordon.doom) {
      const { from, left } = cordon.doom;
      this.doom.position.lerpVectors(pos, from, clamp(left / DOOM, 0, 1));
      this.doom.quaternion.setFromUnitVectors(this.doom.up, this.tmp2.copy(from).sub(pos).normalize());
    }
    this.core.update(dt, this.time, this.eyeQuat);
    this.plant.update(pos);
    this.turrets.update(dt, [...battery.turrets, ...cordon.turrets], f, f.world, this.tmp, this.eyeQuat, pixel);
    this.missiles.update(dt, missiles, f, this.tmp, this.eyeQuat, pixel, t01, this.time, dark);

    // The shadows cover what is ahead. They move in whole texels, or their edges would crawl.
    const s = this.uniforms.uSun.value;
    const target = this.sun.target.position.set(0, 0, -1).applyQuaternion(quat).setY(0).normalize().multiplyScalar(SHADOW * 0.72).add(pos);
    const grain = (SHADOW * 2) / TEXELS;
    const right = new Vector3().crossVectors(new Vector3(0, 1, 0), s).normalize();
    const up = new Vector3().crossVectors(s, right);
    const a = target.dot(right);
    const b = target.dot(up);
    target.addScaledVector(right, Math.round(a / grain) * grain - a).addScaledVector(up, Math.round(b / grain) * grain - b);
    this.sun.position.copy(target).addScaledVector(s, 750);

    // Only the courses under an open sky with air have clouds.
    if (this.clouds.over(f.world.kind, cam.getWorldPosition(this.tmp))) this.clouds.render(this.renderer, cam, this.pixels);
    const { course } = f.world;
    this.mirror.render(this.renderer, this.scene, cam, course instanceof Canyon ? course : undefined, [this.ship, this.dust.lines, this.sparks.mesh, this.clouds.mesh], this.clouds.mesh.visible ? this.clouds.seen : undefined);
    this.show(dt, rush);
  }

  /** Turns the ship, and the pilot's head in it. Returns how fast it all feels. */
  private head(dt: number, f: Craft, quat: Quaternion, stick: { x: number; y: number }): number {
    const rush = f.alive ? f.rush : 0;
    if (f.alive) this.ship.quaternion.copy(quat);
    else {
      const l = this.spin.length() * dt;
      if (l > 0) this.ship.quaternion.multiply(this.q.setFromAxisAngle(this.tmp.copy(this.spin).normalize(), l));
      this.spin.multiplyScalar(1 - ease(dt, 1.4));
    }

    // Head: free look, a lean into the turn, and shaking from hits, boost and rock rushing past.
    this.lookYaw += (-stick.x * 1.75 - this.lookYaw) * ease(dt, 0.09);
    this.lookPitch += (stick.y * 0.9 - this.lookPitch) * ease(dt, 0.09);
    this.trauma = Math.max(0, this.trauma - dt * 1.5);
    this.hurt = Math.max(0, this.hurt - dt * (f.alive ? 1.7 : 0.6));
    const near = f.alive ? clamp(1 - f.clearance / 9, 0, 1) * rush : 0;
    const t = this.time;
    const shake = this.trauma ** 2 * 0.05 + near * 0.007 + (f.boosting ? 0.0035 : 0);
    const wob = (a: number, b: number): number => Math.sin(t * a) * 0.6 + Math.sin(t * b + 1.7) * 0.4;
    const cam = this.camera;
    // The turn as the pilot feels it, whichever way up the ship is.
    const cos = Math.cos(f.roll);
    const sin = Math.sin(f.roll);
    const turn = f.yawSpeed * cos + f.pitchSpeed * sin;
    const lift = f.pitchSpeed * cos - f.yawSpeed * sin;
    cam.position.set(
      turn * -0.035 + wob(71, 113) * shake,
      lift * -0.02 + wob(83, 127) * shake,
      f.boosting ? 0.07 * rush : 0,
    );
    cam.rotation.set(
      this.lookPitch + lift * 0.035 + wob(67, 101) * shake * 0.8,
      this.lookYaw + turn * 0.05 + wob(59, 97) * shake * 0.8,
      wob(47, 89) * shake,
      "YXZ",
    );
    const fov = FOV + 20 * rush ** 1.3;
    cam.fov += (fov - cam.fov) * ease(dt, 0.18);
    cam.updateProjectionMatrix();
    // The frame gives half of the wider view back, so it does not shrink away on boost.
    const wide = Math.tan((cam.fov * Math.PI) / 360) / Math.tan((FOV * Math.PI) / 360);
    this.cockpit.group.scale.set(1 + (wide - 1) * 0.55, 1 + (wide - 1) * 0.55, 1);
    return rush;
  }

  /** What stands on the glass moves with the ship anyway: it can change half as often as the view. */
  private glass(dt: number, on: boolean, draw: (dt: number, scale: number) => void): void {
    this.hudWait += dt;
    if (!on) this.cockpit.texture.needsUpdate = this.hud.clear();
    else if (this.hudWait > 1 / 32 || dt === 0) {
      draw(this.hudWait, HUD_SCALE / this.cockpit.group.scale.x);
      this.cockpit.texture.needsUpdate = true;
      this.hudWait = 0;
    }
  }

  private show(dt: number, rush: number): void {
    this.pass.scene = this.scene;
    this.pass.camera = this.camera;
    this.inner.enabled = true;
    const { uHurt, uRush } = this.grade.uniforms;
    uHurt!.value = this.hurt;
    uRush!.value = rush;
    this.count++;
    this.renderer.shadowMap.autoUpdate = !LIGHT;
    this.composer.render(dt);
    this.cockpit.overlay(this.renderer);
  }

  /** The hangar or the map instead of the flight, through the same lens. */
  renderPlace(dt: number, place: { scene: Scene; camera: PerspectiveCamera }): void {
    this.pass.scene = place.scene;
    this.pass.camera = place.camera;
    this.inner.enabled = false;
    this.renderer.shadowMap.autoUpdate = true;
    this.grade.uniforms.uHurt!.value = this.grade.uniforms.uRush!.value = 0;
    this.composer.render(dt);
  }
}

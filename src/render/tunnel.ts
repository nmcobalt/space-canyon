import { BufferAttribute, BufferGeometry, Mesh, Quaternion, Vector3, type MeshLambertMaterial, type Object3D } from "three";
import { smoothstep } from "../core/noise";
import type { Tunnel } from "../core/tunnel";
import type { World } from "../core/world";
import { rockGeometry } from "./rock";

/** Metres between two rings of points on the wall, and points in one: a cave is rough, a tunnel in a ship is not. */
const CAVE = { cut: 3.4, sides: 30 };
const BUILT = { cut: 5, sides: 16 };
/** Metres around the wall as its plates count them, so that whole rows of 9 fit. */
const AROUND = 108;
/** Metres behind the mouth at which the last daylight is gone. */
const DIM = 62;
/** How dark a cave is where a roof over the canyon would be 1. */
const NIGHT = 1.17;

/** A tunnel seen from inside: its wall and what hangs from it, with no light but what a ship brings along. `z0` is where its group stands. */
export const tunnelMeshes = (tunnel: Tunnel, world: World, surface: MeshLambertMaterial, z0: number): Object3D[] => {
  const { points, radii, raw } = tunnel;
  const { cut, sides } = raw === undefined ? BUILT : CAVE;
  const n = new Vector3();
  // The axis again, in finer steps.
  const fine = Math.round(points[0]!.distanceTo(points[1]!) / cut);
  const axis: { p: Vector3; r: number }[] = [];
  points.forEach((a, i) => {
    const b = points[i + 1];
    if (!b) axis.push({ p: a.clone(), r: radii[i]! });
    else for (let s = 0; s < fine; s++) axis.push({ p: a.clone().lerp(b, s / fine), r: radii[i]! + ((radii[i + 1]! - radii[i]!) * s) / fine });
  });
  const inRock = axis.map(({ p }) => world.course.distance(p.x, p.y, p.z, n) < 0);
  const first = inRock.indexOf(true);
  const last = inRock.lastIndexOf(true);
  const step = points[0]!.distanceTo(points[1]!) / fine;
  const darkAt = (i: number): number => smoothstep(0, DIM, Math.min(i - first, last - i) * step);

  const pos: number[] = [];
  const cave: number[] = [];
  const trace: number[] = [];
  const index: number[] = [];
  const turn = new Quaternion();
  const ahead = new Vector3();
  const forward = new Vector3(0, 0, -1);
  const row = sides + 1;
  axis.forEach(({ p, r }, i) => {
    ahead.copy(axis[Math.min(i + 1, axis.length - 1)]!.p).sub(axis[Math.max(i - 1, 0)]!.p).normalize();
    turn.setFromUnitVectors(forward, ahead);
    const dark = darkAt(i);
    // The last point of a ring is the first one again, for the plates to close on.
    for (let s = 0; s <= sides; s++) {
      // In a cave every other ring is turned by half a side. Plates have to meet in a straight seam.
      const turned = (s + (raw === undefined ? 0 : (i % 2) * 0.5)) / sides;
      const a = turned * Math.PI * 2;
      n.set(Math.cos(a), Math.sin(a), 0).applyQuaternion(turn);
      n.multiplyScalar(tunnel.wall(p, r, n)).add(p);
      pos.push(n.x, n.y, n.z - z0);
      // Out in the canyon there is no wall to draw.
      const open = world.course.distance(n.x, n.y, n.z, ahead) - 0.8;
      if (raw === undefined) cave.push(open, dark, 1 + i * step, turned * AROUND);
      else {
        cave.push(open);
        trace.push(0, 0, dark * NIGHT);
      }
      if (i === 0 || s === sides) continue;
      const a0 = (i - 1) * row + s;
      const a1 = a0 + 1;
      // Seen from inside.
      if (i % 2) index.push(a0, a1, a0 + row, a1, a1 + row, a0 + row);
      else index.push(a0, a1, a1 + row, a0, a1 + row, a0 + row);
    }
  });
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute("cave", new BufferAttribute(new Float32Array(cave), raw === undefined ? 4 : 1));
  if (trace.length) g.setAttribute("trace", new BufferAttribute(new Float32Array(trace), 3));
  g.setIndex(index);
  g.computeVertexNormals();
  const wall = new Mesh(g, surface);
  wall.receiveShadow = true;
  if (!tunnel.rocks.length) return [wall];

  const teeth = rockGeometry(tunnel.rocks, tunnel.raw!, z0, world.kind === "ice" ? 5 : 7, 2.6, world.kind !== "ice" && world.kind !== "moon");
  const at = teeth.getAttribute("position");
  const shade = new Float32Array(at.count * 3);
  for (let i = 0; i < at.count; i++) {
    n.set(at.getX(i), at.getY(i), at.getZ(i) + z0);
    let near = 0;
    axis.forEach(({ p }, j) => {
      if (p.distanceToSquared(n) < axis[near]!.p.distanceToSquared(n)) near = j;
    });
    shade[i * 3 + 2] = darkAt(near) * NIGHT;
  }
  teeth.setAttribute("trace", new BufferAttribute(shade, 3));
  const rocks = new Mesh(teeth, surface);
  rocks.receiveShadow = rocks.castShadow = true;
  return [wall, rocks];
};

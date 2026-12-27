/** A block of metal: its middle, half its size each way, and how far it is turned about the vertical. */
export interface Box {
  x: number;
  y: number;
  z: number;
  hx: number;
  hy: number;
  hz: number;
  yaw: number;
}

/** A block that stands upright: what it is (`KIND` in city.ts), its shade, and how much its top is pulled in. */
export interface Brick extends Box {
  kind: number;
  tone: number;
  taper: number;
}

/** From a point to the skin of a box, below 0 inside it. `out` becomes the way out. */
export const boxDistance = (b: Box, px: number, py: number, pz: number, out: { x: number; y: number; z: number }): number => {
  const cos = Math.cos(b.yaw);
  const sin = Math.sin(b.yaw);
  const dx = px - b.x;
  const dz = pz - b.z;
  const x = dx * cos - dz * sin;
  const y = py - b.y;
  const z = dx * sin + dz * cos;
  const ax = Math.abs(x) - b.hx;
  const ay = Math.abs(y) - b.hy;
  const az = Math.abs(z) - b.hz;
  let nx = 0;
  let ny = 0;
  let nz = 0;
  let dist: number;
  if (ax <= 0 && ay <= 0 && az <= 0) {
    // Inside: out through the nearest side.
    dist = Math.max(ax, ay, az);
    if (dist === ax) nx = Math.sign(x) || 1;
    else if (dist === ay) ny = Math.sign(y) || 1;
    else nz = Math.sign(z) || 1;
  } else {
    nx = Math.max(ax, 0) * Math.sign(x);
    ny = Math.max(ay, 0) * Math.sign(y);
    nz = Math.max(az, 0) * Math.sign(z);
    dist = Math.hypot(nx, ny, nz) || 1e-6;
    nx /= dist;
    ny /= dist;
    nz /= dist;
  }
  out.x = nx * cos + nz * sin;
  out.y = ny;
  out.z = -nx * sin + nz * cos;
  return dist;
};

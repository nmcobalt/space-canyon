import { MeshBasicMaterial, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { Works } from "./works";

/** How many of the triangles look away from the middle, and how many do not. */
const facing = (make: (w: Works) => void, mid: Vector3): { out: number; in: number } => {
  const w = new Works();
  make(w);
  const p = w.mesh(new MeshBasicMaterial()).geometry.getAttribute("position");
  const n = { out: 0, in: 0 };
  for (let k = 0; k < p.count; k += 3) {
    const [a, b, c] = [0, 1, 2].map((j) => new Vector3(p.getX(k + j), p.getY(k + j), p.getZ(k + j))) as [Vector3, Vector3, Vector3];
    const middle = a.clone().add(b).add(c).divideScalar(3).sub(mid);
    n[b.sub(a).cross(c.sub(a)).dot(middle) > 0 ? "out" : "in"]++;
  }
  return n;
};

describe("things people built", () => {
  // Faces that look inwards are not drawn. The plate of a bay once showed its underside, right on the deck, and flickered.
  it("shows the outside of every block and tube, whichever way it lies", () => {
    expect(facing((w) => w.box(0, 0, 0, 1, 2, 3, "#fff"), new Vector3()).in).toBe(0);
    for (const to of [[0, 1, 0], [0, -1, 0], [1, 0, 0], [0, 0, 1], [0, 0, -1], [0.5, 0.6, -0.4]] as const)
      expect(facing((w) => w.pipe([[0, 0, 0], to], 5, "#fff", 12), new Vector3(...to).multiplyScalar(0.5)), `${to}`).toEqual({ out: 44, in: 0 });
  });
});

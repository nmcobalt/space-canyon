/** What a block is, which decides what is painted on it. */
export const KIND = { plain: 0, homes: 1, offices: 2, works: 3, sign: 4, lamp: 5, hull: 6, glass: 7, cargo: 8, tree: 9, cells: 10, none: 11, vent: 30, ribs: 31 } as const;

/** A place to build on: x to the side, z back, from h0 to h1 above the ground, half as wide as hx and hz say. */
export interface Plot {
  box(x: number, z: number, h0: number, h1: number, hx: number, hz: number, kind: number, tone?: number, taper?: number): void;
}

export type Rand = () => number;

/** Things on a roof: machines, tanks, a mast with a lamp. */
export const roof = (l: Plot, rand: Rand, x: number, z: number, h: number, hx: number, hz: number, mast = 0): void => {
  for (let i = 0; i < 3; i++) {
    const [w, d] = [hx * (0.12 + rand() * 0.22), hz * (0.12 + rand() * 0.25)];
    l.box(x + (rand() - 0.5) * 2 * (hx - w), z + (rand() - 0.5) * 2 * (hz - d), h, h + 1.2 + rand() * 3, w, d, KIND.plain, rand());
  }
  if (!mast) return;
  l.box(x, z, h, h + mast, 0.5, 0.5, KIND.plain, 0.1);
  l.box(x, z, h + mast, h + mast + 1.4, 0.8, 0.8, KIND.lamp, 2);
};

export const trees = (l: Plot, rand: Rand, n: number, hx: number, hz: number, x = 0, z = 0): void => {
  for (let i = 0; i < n; i++) {
    const w = 1.6 + rand() * 2.2;
    l.box(x + (rand() - 0.5) * 2 * hx, z + (rand() - 0.5) * 2 * hz, 0, w * (2 + rand() * 1.3), w, w, KIND.tree, rand());
  }
};

export const homes = (l: Plot, rand: Rand, high: number): void => {
  const tone = rand();
  if (rand() < 0.45) {
    // Round a yard with trees.
    const h = high * (0.8 + rand() * 0.4);
    l.box(-12, 0, 0, h, 4.6, 18, KIND.homes, tone);
    l.box(12, 0, 0, h * (0.7 + rand() * 0.5), 4.6, 18, KIND.homes, tone);
    l.box(0, 14, 0, h * (0.6 + rand() * 0.4), 7.3, 4.2, KIND.homes, tone);
    l.box(0, -16, 0, 4, 7.3, 1.6, KIND.offices, tone);
    trees(l, rand, 5, 6, 10, 0, -2);
    roof(l, rand, -12, 0, h, 4.4, 17);
    return;
  }
  for (const z of [-11, 11]) {
    const h = high * (0.6 + rand() * 0.8);
    const hx = 11 + rand() * 5;
    l.box(0, z, 0, h, hx, 6, KIND.homes, tone);
    l.box(-hx * 0.4, z, h, h + 3, 4, 3, KIND.homes, tone);
    roof(l, rand, 2, z, h, hx, 5.6);
  }
  trees(l, rand, 4, 14, 2.4);
};

export const factory = (l: Plot, rand: Rand, high: number): void => {
  const tone = rand();
  const h = high * (0.7 + rand() * 0.5);
  l.box(-3, 2, 0, h, 13, 14, KIND.works, tone);
  for (let i = 0; i < 3; i++) l.box(-3, -7 + i * 9, h, h + 2.4, 12, 2.6, KIND.glass, tone, 0.4);
  for (const z of [-8, 1, 10]) {
    l.box(13.6, z, 0, h * (0.5 + rand() * 0.8), 2.6, 3, KIND.plain, rand());
    if (rand() < 0.5) l.box(13.6, z, h, h * 1.6 + 6, 0.9, 0.9, KIND.plain, 0.1);
  }
  for (let i = 0; i < 4; i++) l.box(-12 + i * 7, -16.5, 0, 2.6 * Math.ceil(rand() * 3), 3, 1.4, KIND.cargo, rand());
};

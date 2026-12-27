/** What flying is worth, in credits. */

/** For every whole kilometre: the farther out, the more. */
export const payForKm = (km: number): number => 80 + 20 * km;

export const PAY = { turret: 40, launcher: 80, door: 60, tunnel: 100, core: { canyon: 2000, moon: 2100, ice: 2300, cave: 2700, trench: 2500, shaft: 3000 } } as const;

/** For an enemy. Leading it into the rock is worth twice a shot, and each one is worth more than the one before. */
export const bounty = (down: { by: "bolt" | "rock" | "ship"; led: boolean; nth: number }): number => {
  const base = down.by === "bolt" ? 150 : down.by === "ship" ? 120 : down.led ? 300 : 40;
  return Math.round((base * (1 + 0.15 * Math.min(10, down.nth))) / 10) * 10;
};

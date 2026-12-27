import { describe, expect, it } from "vitest";
import { ROUNDS, SCORE, Score, type Piece } from "./score";

const files = Object.keys(import.meta.glob("/public/music/*.ogg"));

describe("music", () => {
  it("has a file for every piece, and plays each of them somewhere", () => {
    const played = new Set(Object.values(SCORE).flat());
    for (const [piece, { start, from, to, bar, low }] of Object.entries(ROUNDS)) {
      expect(files).toContain(`/public/music/${piece}.ogg`);
      expect(files.includes(`/public/music/${piece}-low.ogg`), piece).toBe(!!low);
      // Whole bars, or the beat would stumble where it goes round.
      expect(Math.abs((to - from) / bar - Math.round((to - from) / bar)) * bar, piece).toBeLessThan(0.05);
      expect(played.has(piece as Piece), piece).toBe(true);
      expect(start, piece).toBeLessThanOrEqual(from);
      expect(to - from, piece).toBeGreaterThan(40);
    }
    expect(played.size).toBe(Object.keys(ROUNDS).length);
  });

  it("brings another piece for every fight, in a random order, until all had their turn", () => {
    const orders = new Set<string>();
    for (let seed = 1; seed <= 20; seed++) {
      let x = seed;
      const s = new Score(undefined, () => (x = (x * 16807) % 2147483647) / 2147483647);
      const fight = (): Piece => {
        s.step(1, "dark");
        s.step(10, "dark");
        // What is loaded ahead is what comes.
        const next = s.next("fight");
        expect(s.step(1, "fight")).toBe(next);
        return next;
      };
      const heard = SCORE.fight.map(fight);
      expect([...heard].sort()).toEqual([...SCORE.fight].sort());
      expect(fight()).not.toBe(heard.at(-1));
      orders.add(heard.join());
    }
    expect(orders.size).toBeGreaterThan(10);
  });

  it("goes on from the way into a fight where the piece fits both, quiet until the fight has built up", () => {
    const s = new Score(undefined, () => 0);
    while (s.now !== "first-light") {
      s.step(10, "title");
      s.step(1, "flight");
    }
    expect(s.loud).toBe(false);
    expect(s.step(1, "fight", true)).toBe("first-light");
    expect(s.loud).toBe(false);
    s.step(4, "fight", true);
    expect(s.loud).toBe(true);
    expect(s.step(9, "flight")).toBe("first-light");
    expect(s.loud).toBe(false);
    // It is not brought again at once.
    s.step(9, "dark");
    expect(s.step(1, "fight")).not.toBe("first-light");
  });

  it("does not stop between two enemies that come soon after one another", () => {
    const s = new Score();
    const first = s.step(1, "fight");
    expect(s.step(3, "flight")).toBe(first);
    expect(s.step(1, "fight")).toBe(first);
    expect(s.step(3, "flight")).toBe(first);
    expect(SCORE.flight).toContain(s.step(3, "flight"));
  });

  it("goes over to the core at once, also out of a fight", () => {
    const s = new Score();
    s.step(1, "fight");
    expect(SCORE.core).toContain(s.step(0.01, "core"));
  });

  it("lets a piece go on where it fits too", () => {
    const s = new Score();
    const first = s.step(1, "title");
    expect(SCORE.title).toContain(first);
    if (first === "drift") expect(s.step(1, "hangar")).toBe(first);
    else expect(s.step(1, "map")).toBe(first);
  });

  it.each([0, 0.3, 0.6, 0.99])("is quiet when a fight begins, then loud while shots are fired, and quiet again some time after the last (%d)", (chance) => {
    const s = new Score(undefined, () => chance);
    for (const p of SCORE.fight) expect(ROUNDS[p].low, p).toBe(true);
    const piece = s.step(1, "fight");
    expect(s.loud).toBe(false);
    // The enemy fires at once. It still builds up first.
    s.step(1, "fight", true);
    expect(s.loud).toBe(false);
    s.step(3, "fight", true);
    expect(s.loud).toBe(true);
    // Not between two bursts.
    s.step(4, "fight");
    expect(s.loud).toBe(true);
    s.step(5, "fight");
    expect(s.loud).toBe(false);
    s.step(0.1, "fight", true);
    expect(s.loud).toBe(true);
    s.step(4, "flight");
    expect(s.now).toBe(piece);
    s.step(5, "flight");
    // On the way only a piece that is for fights too stays quiet. The others have no quiet version.
    expect(s.loud).toBe(s.now !== "first-light");
    s.step(1, "core");
    expect(s.loud).toBe(true);
  });

  it("plays one piece all the time if told so", () => {
    const s = new Score("slot-run");
    for (const m of ["title", "fight", "core", "hangar"] as const) expect(s.step(9, m)).toBe("slot-run");
  });
});

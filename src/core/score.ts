import rounds from "../data/music.json";

/** A piece of music: its file is `public/music/<name>.ogg`. */
export type Piece = keyof typeof rounds;
/** What is going on, as far as the music cares. */
export type Moment = "title" | "hangar" | "map" | "flight" | "dark" | "fight" | "core" | "won";

/**
 * The second where each piece starts, between which two it goes round, and how long a bar is. `low`: there is a quiet version
 * of it, `<name>-low.ogg`, with the same notes at the same time.
 */
export const ROUNDS: Record<Piece, { start: number; from: number; to: number; bar: number; low?: boolean }> = rounds;
export const isPiece = (name: string | null): name is Piece => name !== null && Object.hasOwn(rounds, name);

/** What is played when. With several, they come in a random order, each once before any comes again. */
export const SCORE: Record<Moment, readonly Piece[]> = {
  title: ["star-map", "drift"],
  hangar: ["drift"],
  map: ["star-map"],
  /** One with a quiet version is quiet here, and opens up when a fight begins. */
  flight: ["canyon-cruise", "first-light"],
  /** In a cave, or inside the giant ship. */
  dark: ["the-deep"],
  fight: ["vector-hunt", "dogfight", "redline", "broadside", "locked-on", "neon-war", "light-wake", "slot-run", "first-light", "afterlight"],
  core: ["zero-hour", "the-core"],
  won: ["canyon-cruise"],
};

/** Seconds that the music of a fight goes on after it, so that it does not stop and start between two enemies. */
const AFTER = 5;
/** Seconds that a fight is quiet at first, whoever shoots. Enemies fire at once, so without this nothing would build up. */
const BUILD = 4;
/** Seconds that it stays loud after the last shot. */
const LOUD = 8;

/** Which piece belongs to this moment. */
export class Score {
  now?: Piece;
  private moment?: Moment;
  /** What is still to come for each moment, in this order. */
  private bags: Partial<Record<Moment, Piece[]>> = {};
  private calm = 0;
  private heat = 0;
  /** Seconds since this moment came. */
  private since = 0;

  /** With `only`, that piece is all there is. */
  constructor(
    private only?: Piece,
    private random: () => number = Math.random,
  ) {}

  /** The one that comes when this moment does. */
  next(m: Moment): Piece {
    if (this.only) return this.only;
    let bag = this.bags[m];
    if (!bag?.length) {
      bag = [...SCORE[m]];
      for (let i = bag.length - 1; i > 0; i--) {
        const j = Math.floor(this.random() * (i + 1));
        [bag[i], bag[j]] = [bag[j]!, bag[i]!];
      }
      // Not the same one twice in a row.
      if (bag[0] === this.now) bag.push(bag.shift()!);
      this.bags[m] = bag;
    }
    return bag[0]!;
  }

  /** All of the piece, or its quiet version: a fight has only begun, or nobody shoots, or there is no fight. */
  get loud(): boolean {
    if (this.moment === "flight") return !SCORE.fight.includes(this.now!);
    return this.moment !== "fight" || (this.heat > 0 && this.since >= BUILD);
  }

  /** `hot`: shots are being fired. */
  step(dt: number, m: Moment, hot = false): Piece {
    this.since += dt;
    this.heat = hot ? LOUD : Math.max(0, this.heat - dt);
    this.calm = m === "fight" ? 0 : this.calm + dt;
    const lingers = this.moment === "fight" && (m === "flight" || m === "dark") && this.calm < AFTER;
    if (this.now && (m === this.moment || lingers)) return this.now;
    this.moment = m;
    this.since = 0;
    // What fits here too simply goes on.
    const goesOn = this.now && (this.only || SCORE[m].includes(this.now));
    if (!goesOn) this.now = this.next(m);
    // It has had its turn, also where it only went on.
    this.bags[m] = this.bags[m]?.filter((p) => p !== this.now);
    return this.now!;
  }
}

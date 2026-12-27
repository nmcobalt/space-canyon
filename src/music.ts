import { LIGHT } from "./device";
import { ROUNDS, type Piece } from "./core/score";

/** A piece as it is played: all of it, and its quiet version if it has one. */
interface Sound {
  full: AudioBuffer;
  low?: AudioBuffer;
}
interface Playing {
  piece: Piece;
  from: AudioBufferSourceNode[];
  gain: GainNode;
  /** The two versions run side by side all the time. One of them is turned up. */
  full: GainNode;
  low?: GainNode;
  loud: boolean;
  /** When it would have been at its very beginning. */
  since: number;
}

/** Plays one piece at a time, round and round, melts from one into the next, and goes from its quiet version to all of it and back. */
export class Music {
  private files = new Map<Piece, Promise<Sound | undefined>>();
  private wanted?: Piece;
  private loud = true;
  private playing?: Playing;
  private volume: GainNode;

  constructor(
    private ctx: AudioContext,
    out: AudioNode,
  ) {
    this.volume = ctx.createGain();
    this.volume.gain.value = 0;
    this.volume.connect(out);
  }

  /** `melt`: how many seconds it takes to come in. `soon`: what may be needed next, so that it is there in time. `loud`: not the quiet version. `whole`: from its very beginning, not from where it is there. */
  play(piece: Piece, level: number, melt: number, soon: readonly Piece[], loud: boolean, whole: boolean): void {
    this.volume.gain.setTargetAtTime(level, this.ctx.currentTime, 0.25);
    this.loud = loud;
    if (this.playing && this.playing.loud !== loud) this.turn(this.playing, loud);
    if (piece === this.wanted && soon.every((p) => this.files.has(p))) return;
    this.wanted = piece;
    // A piece takes about 30 MB once it is unpacked, and twice that with a quiet version: only those that are needed stay.
    for (const p of this.files.keys()) if (p !== piece && !soon.includes(p)) this.files.delete(p);
    for (const p of soon) void this.load(p);
    void this.load(piece).then((sound) => {
      // Until it is there the old one plays on, and by then it may be too late for this one.
      if (sound && this.wanted === piece && this.playing?.piece !== piece) this.change(piece, sound, melt, whole);
    });
  }

  private load(piece: Piece): Promise<Sound | undefined> {
    let file = this.files.get(piece);
    if (!file) {
      const get = (name: string): Promise<AudioBuffer> =>
        fetch(`music/${name}.ogg`)
          .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
          .then((data) => this.ctx.decodeAudioData(data));
      // A phone has not that much memory: there it is always the loud version.
      file = Promise.all([get(piece), ROUNDS[piece].low && !LIGHT ? get(`${piece}-low`) : undefined])
        .then(([full, low]) => ({ full, low }))
        .catch((why: unknown) => {
          // The game goes on without it.
          console.warn(`No music: ${piece}`, why);
          return undefined;
        });
      this.files.set(piece, file);
    }
    return file;
  }

  /** Up on the next half bar, with all its force. Down on the next bar, slowly. */
  private turn(p: Playing, loud: boolean): void {
    p.loud = loud;
    if (!p.low) return;
    const { currentTime: now } = this.ctx;
    const step = ROUNDS[p.piece].bar / (loud ? 2 : 1);
    const at = p.since + Math.ceil((now - p.since) / step) * step;
    const slow = loud ? 0.03 : 0.9;
    for (const [gain, to] of [[p.full, loud ? 1 : 0], [p.low, loud ? 0 : 1]] as const) {
      gain.gain.cancelScheduledValues(now);
      gain.gain.setTargetAtTime(to, at, slow);
    }
  }

  private change(piece: Piece, sound: Sound, melt: number, whole: boolean): void {
    const t = this.ctx.currentTime;
    const old = this.playing;
    if (old) {
      old.gain.gain.setTargetAtTime(0, t, melt / 3);
      for (const f of old.from) f.stop(t + melt * 2);
    }
    const { from, to } = ROUNDS[piece];
    const start = whole ? 0 : ROUNDS[piece].start;
    const { loud } = this;
    const gain = this.ctx.createGain();
    gain.gain.value = 0;
    gain.gain.setTargetAtTime(1, t, melt / 4);
    gain.connect(this.volume);
    const p: Playing = { piece, from: [], gain, full: this.ctx.createGain(), loud, since: t - start };
    if (sound.low) p.low = this.ctx.createGain();
    for (const [buffer, out, level] of [[sound.full, p.full, loud || !sound.low ? 1 : 0], [sound.low, p.low, loud ? 0 : 1]] as const) {
      if (!buffer || !out) continue;
      const source = this.ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.loopStart = from;
      source.loopEnd = to;
      out.gain.value = level;
      source.connect(out).connect(gain);
      source.start(t, start);
      p.from.push(source);
    }
    this.playing = p;
  }
}

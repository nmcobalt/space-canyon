import type { WeaponSpec } from "./core/data";
import type { Craft, Flight, FlightEvent } from "./core/flight";
import type { Hunt, HuntEvent } from "./core/hunt";
import type { MissileEvent } from "./core/missiles";
import type { RwrEvent } from "./core/rwr";
import { clamp } from "./core/noise";
import type { BatteryEvent } from "./core/turrets";
import type { WorldEvent } from "./core/world";
import { Score, type Moment, type Piece } from "./core/score";
import { Music } from "./music";

/** How loud the music is: in flight, where the ship is loud too, in a menu, and while the game waits. */
const MUSIC = { flight: 0.5, menu: 0.5, paused: 0.18 };

/** Every sound is made here, from oscillators and noise. Only the music comes from files. */
export class Sound {
  muted = localStorage.getItem("muted") === "on";
  private ctx?: AudioContext;
  private master!: GainNode;
  private noise!: AudioBuffer;
  private music!: Music;
  private low!: OscillatorNode;
  private high!: OscillatorNode;
  private engine!: BiquadFilterNode;
  private engineGain!: GainNode;
  private wind!: BiquadFilterNode;
  private windGain!: GainNode;
  private rock!: BiquadFilterNode;
  private rockGain!: GainNode;
  private jets!: GainNode;
  private pan!: StereoPannerNode;
  private foe!: BiquadFilterNode;
  private foeGain!: GainNode;
  private foePan!: StereoPannerNode;
  private foeTone!: OscillatorNode;
  /** The player's guns: a heavy one sounds deeper. */
  gun?: WeaponSpec;
  private alarmIn = 0;
  private sirenIn = 0;
  private lockIn = 0;
  private rwrFree = 0;
  private rwrLoud = false;
  private hornIn = 0;
  private missileIn = 0;
  private high2 = false;

  /** Browsers keep sound off until the player does something, so this is called on every press. */
  wake(): void {
    if (!this.ctx) this.build();
    // After a call an iPhone says that it was interrupted.
    if (this.ctx!.state !== "running") void this.ctx!.resume();
  }

  /** Nobody listens to a game in a tab that is out of sight. */
  rest(away: boolean): void {
    if (this.ctx) void (away ? this.ctx.suspend() : this.ctx.resume());
  }

  /** Which piece it is comes from `score`. */
  playMusic(dt: number, score: Score, now: Moment, how: keyof typeof MUSIC, hot: boolean): void {
    if (!this.ctx) return;
    const piece = score.step(dt, now, hot);
    const soon: Piece[] = how === "menu" ? [] : [score.next("fight"), score.next("core")];
    this.music.play(piece, MUSIC[how], now === "fight" || now === "core" ? 0.8 : 3, soon, score.loud, now === "flight");
  }

  toggle(): void {
    this.muted = !this.muted;
    localStorage.setItem("muted", this.muted ? "on" : "off");
    if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.5, this.ctx.currentTime, 0.03);
  }

  private build(): void {
    const c = (this.ctx = new AudioContext());
    this.master = c.createGain();
    this.master.gain.value = this.muted ? 0 : 0.5;
    const squash = c.createDynamicsCompressor();
    this.master.connect(squash).connect(c.destination);
    this.music = new Music(c, this.master);

    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const hiss = (type: BiquadFilterType, freq: number, q: number): [BiquadFilterNode, GainNode] => {
      const src = c.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const f = c.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      const g = c.createGain();
      g.gain.value = 0;
      src.connect(f).connect(g);
      src.start();
      return [f, g];
    };

    this.engine = c.createBiquadFilter();
    this.engine.type = "lowpass";
    this.engine.Q.value = 3;
    this.engineGain = c.createGain();
    this.engineGain.gain.value = 0;
    this.low = c.createOscillator();
    this.low.type = "sawtooth";
    this.high = c.createOscillator();
    this.high.type = "square";
    const soft = c.createGain();
    soft.gain.value = 0.3;
    this.low.connect(this.engine);
    this.high.connect(soft).connect(this.engine);
    this.engine.connect(this.engineGain).connect(this.master);
    this.low.start();
    this.high.start();

    [this.wind, this.windGain] = hiss("bandpass", 700, 0.6);
    this.windGain.connect(this.master);
    [this.rock, this.rockGain] = hiss("bandpass", 260, 1.1);
    this.pan = c.createStereoPanner();
    this.rockGain.connect(this.pan).connect(this.master);

    [, this.jets] = hiss("bandpass", 1500, 0.5);
    this.jets.connect(this.master);

    // The enemy's engine: a thin howl, to tell it from your own.
    [this.foe, this.foeGain] = hiss("bandpass", 900, 3);
    this.foeTone = c.createOscillator();
    this.foeTone.type = "sawtooth";
    this.foeTone.frequency.value = 210;
    const thin = c.createGain();
    thin.gain.value = 0.22;
    this.foeTone.connect(thin).connect(this.foe);
    this.foeTone.start();
    this.foePan = c.createStereoPanner();
    this.foeGain.connect(this.foePan).connect(this.master);
  }

  /** `level` 0 silences the ship, as in a menu. */
  update(dt: number, f: Craft, side: number, level: number): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const v = f.alive ? f.rush : 0;
    const on = f.alive ? level : 0;
    const to = (p: AudioParam, x: number, tau = 0.07): void => void p.setTargetAtTime(x, t, tau);
    to(this.low.frequency, 44 + v * 74);
    to(this.high.frequency, 88.6 + v * 149);
    to(this.engine.frequency, 190 + v * 1150 + (f.boosting ? 900 : 0));
    to(this.engineGain.gain, on * (0.13 + v * 0.1));
    to(this.wind.frequency, 420 + v * 1900);
    to(this.windGain.gain, on * (0.02 + v * v * 0.22));
    to(this.jets.gain, on * (f.jets ?? 0) * 0.2, 0.025);
    // Rock going past, on the side it passes.
    const near = clamp(1 - f.clearance / 16, 0, 1);
    to(this.rock.frequency, 200 + v * 620, 0.03);
    to(this.rockGain.gain, on * near * near * (0.25 + v) * 0.9, 0.03);
    to(this.pan.pan, clamp(side, -0.9, 0.9), 0.03);

    if (on > 0.5 && f.shield < f.loadout.shield.capacity * 0.3) {
      this.alarmIn -= dt;
      if (this.alarmIn <= 0) {
        this.alarmIn = f.shield <= 0 ? 0.42 : 0.85;
        this.tone("square", 880, 880, 0.09, 0.07);
      }
    }
  }

  /** The enemy's engine, and the warning when it is lining up a shot: faster the better its aim. */
  hunt(dt: number, h: Hunt, player: Flight, side: number, level: number): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const { foe } = h;
    const on = foe?.alive && player.alive ? level : 0;
    const far = foe ? foe.pos.distanceTo(player.pos) : 999;
    const near = clamp(1 - far / 420, 0, 1);
    // Higher while it closes in, lower once it is past.
    const closing = foe && far > 1 ? foe.vel.clone().sub(player.vel).dot(player.pos.clone().sub(foe.pos)) / far : 0;
    const pitch = clamp(1 + closing / 260, 0.6, 1.6);
    this.foe.frequency.setTargetAtTime(820 * pitch + (foe?.rush ?? 0) * 500, t, 0.05);
    this.foeTone.frequency.setTargetAtTime(205 * pitch, t, 0.05);
    this.foeGain.gain.setTargetAtTime(on * near ** 2 * 0.55, t, 0.06);
    this.foePan.pan.setTargetAtTime(clamp(side, -0.9, 0.9), t, 0.05);

    this.lockIn -= dt;
    if (on > 0.5 && h.lock > 0.35 && this.lockIn <= 0) {
      this.lockIn = 0.34 - 0.2 * h.lock;
      this.tone("square", 1320, 1180, 0.07, 0.085);
    }
  }

  /** The warning receiver, from the side it comes from: a chirp for who is new, a double one for who takes aim, a rattle for who shoots. */
  rwrEvent(e: RwrEvent): void {
    // Shots are heard over anything but other shots.
    const loud = e.type === "fires";
    if (!this.ctx || (this.ctx.currentTime < this.rwrFree && (this.rwrLoud || !loud))) return;
    this.rwrLoud = loud;
    const side = clamp(e.side, -0.9, 0.9);
    const base = e.kind === "missile" ? 1900 : e.kind === "ship" ? 1500 : 1050;
    const notes = e.type === "new" ? [1] : e.type === "aims" ? [1.25, 1.25] : [1.5, 1.1, 1.5, 1.1, 1.5];
    notes.forEach((k, i) => this.tone("square", base * k, base * k, 0.055, e.type === "new" ? 0.035 : 0.06, i * 0.07, side));
    // Ten guns that open fire are one warning.
    this.rwrFree = this.ctx.currentTime + notes.length * 0.07 + 0.12;
  }

  /** A missile is on its way: two notes in turn, faster the sooner it is here. `left` seconds, or nothing. */
  missile(dt: number, left: number | undefined, side: number): void {
    this.missileIn -= dt;
    if (!this.ctx || left === undefined || this.missileIn > 0) return;
    this.missileIn = clamp(left * 0.13, 0.06, 0.32);
    this.high2 = !this.high2;
    const f = this.high2 ? 2350 : 1870;
    this.tone("square", f, f, Math.min(0.09, this.missileIn), 0.075, 0, clamp(side, -0.9, 0.9));
  }

  missileEvent(e: MissileEvent, near: number, side: number): void {
    if (!this.ctx) return;
    if (e.type === "launch") {
      this.burst(500, 4200, 0.7, 0.12 + 0.4 * near, "bandpass");
      this.tone("sawtooth", 110, 420, 0.6, 0.05 + 0.12 * near, 0, side);
    } else if (e.type === "fooled") {
      this.tone("sine", 1180, 880, 0.11, 0.12);
      this.tone("sine", 880, 590, 0.16, 0.12, 0.1);
    } else if (e.type === "blast") {
      this.burst(2400, 45, 1.3, 0.15 + (e.how === "hit" ? 1.2 : 0.8 * near));
      this.tone("triangle", 115, 30, 0.7, 0.1 + 0.6 * near, 0, side);
    }
  }

  /** The big headlights: a relay, and the lamps strike. */
  lamps(on: boolean): void {
    if (!this.ctx) return;
    this.tone("square", on ? 190 : 130, 70, 0.04, 0.16);
    if (on) this.tone("sine", 2900, 3300, 0.16, 0.02, 0.05);
  }

  huntEvent(e: HuntEvent): void {
    if (!this.ctx) return;
    if (e.type === "arrive" || e.type === "guards") for (const k of [0, 1, 2]) this.tone("sawtooth", 520, 780, 0.17, 0.13, k * 0.24);
    else if (e.type === "down") {
      this.tone("sine", 520, 780, 0.14, 0.14, 0.25);
      this.tone("sine", 780, 1170, 0.3, 0.14, 0.38);
    } else if (e.type === "near") {
      const pitch = 1 + Math.random() * 0.3;
      this.tone("sawtooth", 1500 * pitch, 260, 0.2, 0.1, 0, e.side);
    }
  }

  /** What an enemy does, heard from the player's seat: `near` 0 .. 1, `side` -1 left .. 1 right. */
  foeEvent(e: FlightEvent, near: number, side: number): void {
    if (!this.ctx) return;
    if (e.type === "shot") this.tone("square", 760, 150, 0.12, 0.02 + 0.1 * near, 0, side);
    else if (e.type === "hit" && e.by === "bolt") this.tone("triangle", e.on === "shield" ? 1900 : 900, e.on === "shield" ? 1300 : 300, 0.08, 0.16);
    else if (e.type === "crash") {
      this.burst(3000, 50, 1.8, 0.5 + near);
      this.tone("triangle", 120, 28, 1, 0.4 + 0.6 * near);
    }
  }

  /** A door that closes ahead: a horn, faster the narrower the gap. `part` is how much of the opening is left. */
  horn(dt: number, part: number, level: number): void {
    if (!this.ctx || level < 0.5) return;
    this.hornIn -= dt;
    if (this.hornIn > 0) return;
    this.hornIn = 0.3 + 0.5 * part;
    this.tone("sawtooth", 233, 228, 0.24, 0.12);
    this.tone("square", 311, 305, 0.24, 0.05);
  }

  /** Outside the course, with every gun turning this way. */
  siren(dt: number, level: number): void {
    this.sirenIn -= dt;
    if (!this.ctx || level < 0.5 || this.sirenIn > 0) return;
    this.sirenIn = 0.3;
    this.tone("sawtooth", 620, 1180, 0.26, 0.15);
    this.tone("square", 310, 590, 0.26, 0.07);
  }

  /** In the hangar: money spent, a part that clicks in, or no. */
  till(what: "bought" | "fitted" | "no"): void {
    if (!this.ctx) return;
    if (what === "no") this.tone("square", 170, 130, 0.16, 0.08);
    else {
      this.burst(1900, 300, 0.14, 0.4, "bandpass");
      this.tone("triangle", 190, 90, 0.18, 0.4);
      if (what === "bought") for (const [i, f] of [784, 988, 1318].entries()) this.tone("sine", f, f, 0.22, 0.13, 0.08 + i * 0.08);
    }
  }

  /** One jump between two stars: it winds up, and lets go. */
  jump(): void {
    if (!this.ctx) return;
    this.tone("sawtooth", 55, 420, 0.55, 0.12);
    this.tone("sine", 110, 1250, 0.6, 0.12);
    this.burst(200, 5200, 0.6, 0.35, "bandpass");
    this.tone("triangle", 95, 32, 0.6, 0.5, 0.55);
  }

  paid(): void {
    if (!this.ctx) return;
    this.tone("sine", 1318, 1318, 0.09, 0.07);
    this.tone("sine", 1760, 1760, 0.16, 0.07, 0.07);
  }

  worldEvent(e: WorldEvent): void {
    if (!this.ctx || e.type === "doorPassed" || e.type === "tunnelPassed") return;
    if (e.type === "tunnelAhead") {
      this.tone("sine", 660, 660, 0.12, 0.1);
      this.tone("sine", 880, 880, 0.18, 0.1, 0.13);
      return;
    }
    if (e.type === "doorCloses") {
      this.hornIn = 0;
      this.burst(90, 260, 1.6, 0.5);
    } else {
      this.burst(700, 45, 0.9, 0.7);
      this.tone("triangle", 90, 34, 0.7, 0.6);
    }
  }

  /** `near` 0 .. 1 is how close it happens, `side` -1 left .. 1 right. */
  batteryEvent(e: BatteryEvent, near: number, side: number): void {
    if (!this.ctx) return;
    if (e.type === "shot") {
      this.tone("sawtooth", 420, 70, 0.16, 0.03 + 0.13 * near, 0, side);
    } else if (e.type === "near") this.tone("sawtooth", 1100 + Math.random() * 300, 190, 0.22, 0.1, 0, e.side);
    else if (e.type === "down") {
      this.burst(2600, 60, 1.2, 0.3 + 0.7 * near);
      this.tone("sine", 520, 780, 0.12, 0.1, 0.1);
    } else if (e.type === "doom") {
      this.tone("sawtooth", 2600, 60, 0.45, 0.4);
      this.tone("sine", 90, 30, 0.45, 0.5);
    } else if (e.type === "doomed") {
      this.burst(6000, 30, 4.5, 2);
      this.tone("triangle", 70, 18, 3, 1.5);
    } else if (e.type === "coreHit") this.tone("triangle", 640 + 500 * near, 210, 0.13, 0.12 + 0.2 * near, 0, side);
    else if (e.type === "coreDown") {
      this.burst(5200, 38, 4, 1.8);
      this.tone("triangle", 150, 22, 2.4, 1.3);
      this.tone("sawtooth", 900, 40, 1.4, 0.25);
      for (const [i, f] of [392, 523, 659, 784].entries()) this.tone("sine", f, f, 0.6, 0.14, 1.2 + i * 0.16);
    }
  }

  private tone(type: OscillatorType, from: number, to: number, time: number, gain: number, delay = 0, side = 0): void {
    const c = this.ctx!;
    const t = c.currentTime + delay;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(to, t + time);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + time);
    o.connect(g);
    if (side) {
      const pan = c.createStereoPanner();
      pan.pan.value = side;
      g.connect(pan).connect(this.master);
    } else g.connect(this.master);
    o.start(t);
    o.stop(t + time + 0.02);
  }

  private burst(freq: number, end: number, time: number, gain: number, type: BiquadFilterType = "lowpass", delay = 0): void {
    const c = this.ctx!;
    const t = c.currentTime + delay;
    const s = c.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    f.frequency.exponentialRampToValueAtTime(end, t + time);
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + time);
    s.connect(f).connect(g).connect(this.master);
    s.start(t, Math.random());
    s.stop(t + time);
  }

  event(e: FlightEvent): void {
    if (!this.ctx) return;
    if (e.type === "hit") {
      const force = clamp(e.damage / 60, 0.25, 1);
      if (e.on === "shield") {
        this.tone("sawtooth", 1500, 170, 0.28 + force * 0.2, 0.22 * force);
        this.tone("sine", 210, 60, 0.35, 0.6 * force);
        this.burst(5200, 700, 0.3, 0.3 * force, "bandpass");
      } else {
        this.burst(2600, 90, 0.55, 1.1 * force);
        this.tone("triangle", 130, 36, 0.4, 0.9 * force);
        this.tone("square", 340, 120, 0.12, 0.16 * force);
      }
    } else if (e.type === "shieldDown") {
      this.tone("sawtooth", 700, 70, 0.7, 0.25);
    } else if (e.type === "shieldFull") {
      this.tone("sine", 620, 930, 0.16, 0.12);
      this.tone("sine", 930, 1240, 0.22, 0.12, 0.12);
    } else if (e.type === "shot") {
      const weight = this.gun ? this.gun.damage / 12 : 1;
      const pitch = (1 + (Math.random() - 0.5) * 0.08) / weight ** 0.42;
      if (weight > 1.6) this.burst(1500, 120, 0.16, 0.22);
      this.tone("sawtooth", 1750 * pitch, 240, 0.13, 0.11);
      this.tone("square", 900 * pitch, 130, 0.09, 0.06);
    } else if (e.type === "flare") {
      this.burst(1700, 260, 0.13, 0.3, "bandpass");
      this.tone("triangle", 260, 90, 0.08, 0.2, 0, e.side * 0.6);
    } else if (e.type === "noFlares") {
      this.tone("square", 150, 110, 0.05, 0.1);
      this.tone("square", 150, 110, 0.05, 0.1, 0.09);
    } else if (e.type === "overheat") {
      this.burst(5200, 900, 0.7, 0.2, "highpass");
      this.tone("square", 300, 150, 0.22, 0.1);
    } else if (e.type === "boost") {
      this.burst(300, 3400, 0.6, 0.4, "bandpass");
      this.tone("sawtooth", 70, 260, 0.5, 0.18);
    } else if (e.type === "crash") {
      this.burst(3800, 45, 2.2, 1.6);
      this.tone("triangle", 100, 24, 1.4, 1.2);
    }
  }
}

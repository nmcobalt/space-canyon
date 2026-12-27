import type { Input } from "./input";
import { axisOf, Capture, centred, deadOf, isAxis, isDown, JOBS, WIDEST, type Axis, type Button, type Job, type Setup } from "./stick";

const el = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

/** The window in which the pilot shows the game where things are on the joystick. */
export class Rig {
  private box = el<HTMLDialogElement>("rig");
  private say = el("rig-say");
  private skip = el<HTMLButtonElement>("rig-skip");
  private rolls = el<HTMLButtonElement>("rig-rolls");
  private rows = new Map<Job, { row: HTMLElement; where: HTMLElement; bar: HTMLElement; flip?: HTMLButtonElement; dead?: { slider: HTMLInputElement; value: HTMLElement } }>();
  private capture?: Capture;
  /** Asking for one thing after the other, and not only for this one. */
  private all = false;

  constructor(
    private input: Input,
    private done: () => void,
  ) {
    const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ""): HTMLElementTagNameMap[K] => Object.assign(document.createElement(tag), { className, textContent: text });
    el("rig-rows").replaceChildren(
      ...JOBS.map(({ job, name }) => {
        const row = make("li", "");
        const [where, bar] = [make("span", "where"), make("i", "meter")];
        bar.ariaHidden = "true";
        const set = make("button", "", "Set");
        set.type = "button";
        set.ariaLabel = `Set: ${name}`;
        set.addEventListener("click", () => this.ask(job, false));
        row.append(make("strong", "", name), where, bar, set);
        let flip: HTMLButtonElement | undefined;
        let dead: { slider: HTMLInputElement; value: HTMLElement } | undefined;
        if (isAxis(job)) {
          flip = make("button", "", "Reverse");
          flip.type = "button";
          flip.ariaLabel = `Reverse: ${name}`;
          flip.addEventListener("click", () => {
            const a = this.input.setup[job];
            if (a) this.input.setUp({ [job]: { ...a, flip: !a.flip } });
          });
          const label = make("label", "dead", "Dead zone");
          const slider = Object.assign(make("input", ""), { type: "range", min: "0", max: String(WIDEST * 100), step: "1" });
          slider.ariaLabel = `Dead zone: ${name}`;
          slider.addEventListener("input", () => this.input.setUp({ dead: { ...this.input.setup.dead, [job]: Number(slider.value) / 100 } }));
          const value = make("output", "");
          label.append(slider, value);
          dead = { slider, value };
          row.append(flip, label);
        }
        this.rows.set(job, { row, where, bar, flip, dead });
        return row;
      }),
    );
    el("rig-start").addEventListener("click", () => this.ask(JOBS[0]!.job, true));
    this.skip.addEventListener("click", () => this.next());
    this.rolls.addEventListener("click", () => {
      this.input.setUp({ turns: !this.input.setup.turns });
      this.show();
    });
    el("rig-centre").addEventListener("click", () => {
      const { setup, sticks } = this.input;
      const some: Setup = {};
      for (const job of ["turn", "pitch", "roll"] as const) if (setup[job]) some[job] = centred(sticks, setup[job]);
      this.input.setUp(some);
      this.stop();
      this.say.textContent = "Centred. The bars of the stick should be empty now. If one still flickers, widen its dead zone.";
    });
    el("rig-done").addEventListener("click", () => this.box.close());
    this.box.addEventListener("close", () => {
      this.capture = undefined;
      this.done();
    });
  }

  get open(): boolean {
    return this.box.open;
  }

  /** The first time it goes through everything by itself. */
  start(): void {
    this.box.showModal();
    if (this.input.known) this.stop();
    else this.ask(JOBS[0]!.job, true);
  }

  private ask(job: Job, all: boolean): void {
    this.all = all;
    this.capture = new Capture(job, all && job === JOBS[0]!.job ? {} : this.input.setup);
    if (all && job === JOBS[0]!.job) this.input.clear();
    this.show();
  }

  private stop(): void {
    this.capture = undefined;
    this.show();
  }

  private next(): void {
    const n = JOBS.findIndex((j) => j.job === this.capture?.job) + 1;
    if (this.all && JOBS[n]) this.ask(JOBS[n].job, true);
    else this.stop();
  }

  private show(): void {
    const { capture } = this;
    this.say.textContent = !this.input.sticks.length
      ? "No joystick found. Plug it in and press one of its buttons."
      : capture
        ? JOBS.find((j) => j.job === capture.job)!.ask
        : "Move everything: the bars should follow. If one goes the wrong way, reverse it. If one is not empty while you touch nothing, let go of the stick and centre it. A grey bar does nothing.";
    this.skip.hidden = !capture;
    this.rolls.textContent = this.input.setup.turns ? "Stick to the side: turns, twist rolls" : "Stick to the side: rolls, twist turns";
  }

  update(dt: number): void {
    const { input, capture } = this;
    const got = capture?.step(dt, input.sticks);
    if (capture && got) {
      input.setUp({ [capture.job]: got });
      this.next();
    }
    if (!input.sticks.length !== this.say.textContent!.startsWith("No joystick")) this.show();
    for (const [job, { row, where, bar, flip, dead }] of this.rows) {
      const at = input.setup[job];
      const asked = this.capture?.job === job;
      row.toggleAttribute("data-asked", asked);
      const text = asked ? (this.capture!.waiting ? "Let go of it all" : "Waiting for you") : !at ? "Not set" : "axis" in at ? `Axis ${at.axis + 1}` : `Button ${at.button + 1}`;
      if (where.textContent !== text) where.textContent = text;
      const v = isAxis(job) ? axisOf(input.sticks, at as Axis) : isDown(input.sticks, at as Button) ? 1 : 0;
      bar.style.setProperty("--from", `${isAxis(job) ? 50 + Math.min(0, v) * 50 : 0}%`);
      bar.style.setProperty("--wide", `${isAxis(job) ? Math.abs(v) * 50 : v * 100}%`);
      if (flip) flip.disabled = !at;
      if (!dead || !isAxis(job)) continue;
      const zone = deadOf(input.setup, job);
      const percent = String(Math.round(zone * 100));
      if (dead.slider.value !== percent) dead.slider.value = percent;
      if (dead.value.textContent !== `${percent}%`) dead.value.textContent = dead.slider.ariaValueText = `${percent}%`;
      bar.style.setProperty("--dead", `${zone * 50}%`);
      bar.toggleAttribute("data-dead", Math.abs(v) <= zone);
    }
  }
}

import type { Input } from "./input";
import { give, KEY_JOBS, nameOf, usable, USUAL, type KeyJob } from "./keys";

const el = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const called = (job: KeyJob): string => KEY_JOBS.find((j) => j.job === job)!.name;

/** The window in which the pilot puts everything on the keys they like. */
export class Binds {
  private box = el<HTMLDialogElement>("binds");
  private say = el("binds-say");
  private rows = new Map<KeyJob, HTMLButtonElement>();
  private asked?: KeyJob;
  /** The key that was just taken: letting go of it must not press the button that is lit. */
  private held = "";

  constructor(
    private input: Input,
    private done: () => void,
  ) {
    el("binds-rows").replaceChildren(
      ...KEY_JOBS.map(({ job, name }) => {
        const row = document.createElement("li");
        const set = Object.assign(document.createElement("button"), { type: "button" });
        set.addEventListener("click", () => this.ask(this.asked === job ? undefined : job));
        row.append(Object.assign(document.createElement("span"), { textContent: name }), set);
        this.rows.set(job, set);
        return row;
      }),
    );
    el("binds-usual").addEventListener("click", () => {
      this.input.setKeys(USUAL);
      this.ask();
      this.say.textContent = "All keys are the usual ones again.";
    });
    el("binds-done").addEventListener("click", () => this.box.close());
    this.box.addEventListener("cancel", (e) => {
      if (this.asked) e.preventDefault();
    });
    this.box.addEventListener("close", () => {
      this.asked = undefined;
      this.done();
    });
    // Before anybody else hears of it: what is pressed here is meant for this window, wherever the focus is.
    window.addEventListener("keydown", (e) => this.press(e), true);
    window.addEventListener(
      "keyup",
      (e) => {
        if (e.code === this.held) e.preventDefault();
        this.held = "";
      },
      true,
    );
  }

  get open(): boolean {
    return this.box.open;
  }

  start(): void {
    this.ask();
    this.box.showModal();
  }

  private ask(job?: KeyJob): void {
    this.asked = job;
    this.say.textContent = job ? `Press the key for: ${called(job)}. Esc leaves it as it is.` : "Choose what to change, then press the key for it. Esc always pauses, the left mouse button always fires, and the keys in menus stay as they are.";
    this.show();
  }

  private press(e: KeyboardEvent): void {
    if (!this.box.open) return;
    e.stopPropagation();
    const { asked } = this;
    if (!asked) return;
    e.preventDefault();
    if (e.repeat) return;
    this.held = e.code;
    if (e.code === "Escape") return this.ask();
    if (!usable(e.code)) {
      this.say.textContent = `That key belongs to the browser or to Windows. Press another one for: ${called(asked)}.`;
      return;
    }
    const { keys, other } = give(this.input.binds, asked, e.code);
    this.input.setKeys(keys);
    this.ask();
    this.say.textContent = `${called(asked)} is on ${nameOf(keys[asked])} now.${other ? ` ${called(other)} was there and has gone to ${nameOf(keys[other])}.` : ""}`;
  }

  private show(): void {
    for (const [job, set] of this.rows) {
      const asked = job === this.asked;
      const key = nameOf(this.input.binds[job]);
      set.textContent = asked ? "Press a key" : key;
      set.ariaLabel = asked ? `${called(job)}: press a key` : `${called(job)}: ${key}. Change it`;
      set.parentElement!.toggleAttribute("data-asked", asked);
    }
  }
}

/** What can be put on a key. The keys of the menus are not in it: they stay where they are, and so does Esc. */
export const KEY_JOBS = [
  { job: "noseUp", name: "Nose up", key: "KeyW" },
  { job: "noseDown", name: "Nose down", key: "KeyS" },
  { job: "left", name: "Turn left", key: "KeyA" },
  { job: "right", name: "Turn right", key: "KeyD" },
  { job: "rollLeft", name: "Roll left", key: "KeyQ" },
  { job: "rollRight", name: "Roll right", key: "KeyE" },
  { job: "faster", name: "Faster", key: "KeyR" },
  { job: "slower", name: "Slower", key: "KeyF" },
  { job: "fire", name: "Laser", key: "KeyX" },
  { job: "flare", name: "Flares", key: "KeyV" },
  { job: "boost", name: "Boost", key: "Space" },
  { job: "look", name: "Look around, held", key: "ShiftLeft" },
  { job: "slideUp", name: "Slide up", key: "ArrowUp" },
  { job: "slideDown", name: "Slide down", key: "ArrowDown" },
  { job: "slideLeft", name: "Slide left", key: "ArrowLeft" },
  { job: "slideRight", name: "Slide right", key: "ArrowRight" },
] as const;

export type KeyJob = (typeof KEY_JOBS)[number]["job"];
/** The key of each, by its place on the keyboard: `KeyboardEvent.code`. Empty: none. No key has two jobs. */
export type Keys = Readonly<Record<KeyJob, string>>;

const from = (code: (j: (typeof KEY_JOBS)[number]) => string): Keys => Object.fromEntries(KEY_JOBS.map((j) => [j.job, code(j)])) as Keys;
export const USUAL: Keys = from((j) => j.key);

/** Both Shift keys are one. */
export const plain = (code: string): string => (code === "ShiftRight" ? "ShiftLeft" : code);

const SIGNS: Record<string, string> = { Comma: ",", Period: ".", Slash: "/", Semicolon: ";", Quote: "'", BracketLeft: "[", BracketRight: "]", Backslash: "\\", Minus: "-", Equal: "=", Backquote: "`", IntlBackslash: "<" };
const NAMES: Record<string, string> = { ShiftLeft: "Shift", ArrowUp: "Up arrow", ArrowDown: "Down arrow", ArrowLeft: "Left arrow", ArrowRight: "Right arrow", PageUp: "Page up", PageDown: "Page down", Space: "Space", Enter: "Enter", Tab: "Tab", Backspace: "Backspace", Insert: "Insert", Delete: "Delete", Home: "Home", End: "End" };

/** Ctrl, Alt and the Windows key are left out: with W, Ctrl closes the page. So are Esc and the F keys, which the browser wants. */
export const usable = (code: string): boolean => /^(Key[A-Z]|Digit\d|Numpad\w+)$/.test(code) || plain(code) in NAMES || code in SIGNS;

/** What is printed on the keys, where it is not what an English keyboard has there. */
let printed: ReadonlyMap<string, string> = new Map();
export const learn = async (): Promise<void> => {
  const { keyboard } = navigator as unknown as { keyboard?: { getLayoutMap?: () => Promise<ReadonlyMap<string, string>> } };
  // Not every browser tells, and none has to: then it is the English one.
  printed = (await keyboard?.getLayoutMap?.().catch(() => undefined)) ?? printed;
};

export const nameOf = (code: string, on = printed): string => {
  if (!code) return "None";
  if (NAMES[code]) return NAMES[code];
  const sign = on.get(code);
  if (sign && /^[!-~]$/.test(sign)) return sign.toUpperCase();
  return SIGNS[code] ?? code.replace(/^Key|^Digit/, "").replace(/^Numpad/, "Num ");
};

/** Short, where several stand in a row. */
const ARROWS: Record<string, string> = { ArrowUp: "\u2191", ArrowDown: "\u2193", ArrowLeft: "\u2190", ArrowRight: "\u2192" };
const WASD = ["KeyW", "KeyA", "KeyS", "KeyD"];
/** The keys of these jobs, as a list of controls says it: "R / F", "W A S D", "Arrows". */
export const namesOf = (keys: Keys, jobs: readonly KeyJob[]): string => {
  const codes = jobs.map((j) => keys[j]);
  const are = (some: string[]): boolean => some.length === codes.length && some.every((c) => codes.includes(c));
  if (are(Object.keys(ARROWS))) return "Arrows";
  return (are(WASD) ? WASD : codes).map((c) => (codes.length > 1 && ARROWS[c]) || nameOf(c)).join(codes.length === 2 ? " / " : " ");
};

/** Puts `job` on a key. If another job was there, the two change places, so that nothing is left without one. */
export const give = (keys: Keys, job: KeyJob, code: string): { keys: Keys; other?: KeyJob } => {
  const key = plain(code);
  const other = KEY_JOBS.find((j) => j.job !== job && keys[j.job] === key)?.job;
  return { keys: { ...keys, ...(other && { [other]: keys[job] }), [job]: key }, other };
};

/** Up and down change places. */
export const turnRound = (keys: Keys): Keys => ({ ...keys, noseUp: keys.noseDown, noseDown: keys.noseUp });

/** What was saved, and the usual key for whatever is not in it, if that is still free. */
export const readKeys = (saved: string | null): Keys => {
  let had: Partial<Record<string, unknown>> = {};
  try {
    had = (JSON.parse(saved ?? "null") as typeof had | null) ?? {};
  } catch {
    // Nothing that can be read: the usual ones.
  }
  const taken = new Set<string>();
  const take = (code: unknown): string => {
    if (typeof code !== "string" || !usable(code) || taken.has(plain(code))) return "";
    taken.add(plain(code));
    return plain(code);
  };
  const own = from((j) => take(had[j.job]));
  return from((j) => own[j.job] || take(j.key));
};

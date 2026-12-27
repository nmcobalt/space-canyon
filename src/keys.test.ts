import { describe, expect, it } from "vitest";
import { give, KEY_JOBS, nameOf, namesOf, readKeys, turnRound, usable, USUAL } from "./keys";

const all = (keys: typeof USUAL): string[] => KEY_JOBS.map((j) => keys[j.job]);

describe("the keys of the pilot", () => {
  it("starts with usual ones that can all be used, and none twice", () => {
    expect(readKeys(null)).toEqual(USUAL);
    expect(all(USUAL).every(usable)).toBe(true);
    expect(new Set(all(USUAL)).size).toBe(KEY_JOBS.length);
  });

  it("puts a job on a free key", () => {
    const { keys, other } = give(USUAL, "fire", "KeyJ");
    expect(keys.fire).toBe("KeyJ");
    expect(other).toBeUndefined();
  });

  it("lets two jobs change places if the key was taken", () => {
    const { keys, other } = give(USUAL, "fire", "KeyW");
    expect(other).toBe("noseUp");
    expect(keys).toEqual({ ...USUAL, fire: "KeyW", noseUp: "KeyX" });
    expect(give(USUAL, "fire", "KeyX")).toEqual({ keys: USUAL, other: undefined });
  });

  it("takes both Shift keys for one", () => {
    expect(give(USUAL, "boost", "ShiftRight").keys).toMatchObject({ boost: "ShiftLeft", look: "Space" });
  });

  it("turns up and down round, and back", () => {
    expect(turnRound(USUAL)).toMatchObject({ noseUp: "KeyS", noseDown: "KeyW" });
    expect(turnRound(turnRound(USUAL))).toEqual(USUAL);
  });

  it("leaves out what belongs to the browser and to the menu", () => {
    for (const code of ["Escape", "ControlLeft", "AltLeft", "MetaLeft", "F5", "CapsLock", ""]) expect(usable(code)).toBe(false);
  });

  it("reads what was saved, and mends what makes no sense", () => {
    const own = give(give(USUAL, "fire", "Numpad0").keys, "noseUp", "ArrowUp").keys;
    expect(readKeys(JSON.stringify(own))).toEqual(own);
    expect(readKeys("{")).toEqual(USUAL);
    expect(readKeys('{"fire":5,"boost":"Escape"}')).toEqual(USUAL);
    // From a version that knew fewer jobs: the key it would have is taken, so it has none, and no key has two.
    const old = readKeys('{"fire":"KeyV"}');
    expect(old).toMatchObject({ fire: "KeyV", flare: "" });
    expect(readKeys('{"fire":"KeyJ","flare":"KeyJ"}')).toMatchObject({ fire: "KeyJ", flare: "KeyV" });
  });

  it("calls them what stands on them", () => {
    expect(["KeyW", "Digit4", "Numpad8", "NumpadEnter", "ShiftLeft", "Comma", ""].map((c) => nameOf(c))).toEqual(["W", "4", "Num 8", "Num Enter", "Shift", ",", "None"]);
    expect(nameOf("KeyW", new Map([["KeyW", "z"]]))).toBe("Z");
    expect(nameOf("KeyW", new Map([["KeyW", "ς"]]))).toBe("W");
    expect(namesOf(USUAL, ["noseUp", "noseDown", "left", "right"])).toBe("W A S D");
    expect(namesOf(USUAL, ["slideLeft", "slideRight", "slideUp", "slideDown"])).toBe("Arrows");
    expect(namesOf(USUAL, ["faster", "slower"])).toBe("R / F");
    expect(namesOf(give(USUAL, "faster", "ArrowUp").keys, ["faster", "slower"])).toBe("\u2191 / F");
    expect(namesOf(USUAL, ["slideUp"])).toBe("Up arrow");
  });
});

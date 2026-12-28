/**
 * What the game runs on. `?touch` in the address shows it on a computer as a phone would, `?light` only draws less, and
 * `?light=0` draws everything on a phone too.
 */
const asked = new URLSearchParams(globalThis.location?.search ?? "");

/** Fingers are all there is: a phone or a tablet, not a laptop whose screen can be touched too. */
export const HANDHELD = asked.has("touch") || !!globalThis.matchMedia?.("(hover: none) and (pointer: coarse)").matches;

/** On a small screen and without a real stick all goes slower, and rock costs a quarter, bolts and missiles less than a third. The way itself is easier too: see `easy` in core/course.ts. */
export const PACE = HANDHELD ? 0.68 : 1;
export const BRUISE = HANDHELD ? 0.25 : 1;
export const STING = HANDHELD ? 0.3 : 1;

/** Draw less: such a device has a small card, a small screen and a battery. */
export const LIGHT = asked.has("light") ? asked.get("light") !== "0" : HANDHELD;

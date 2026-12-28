/** The whole screen for the game. Browsers on an iPhone give it to films only: there the game has to go on the Home Screen. */
const page = (): HTMLElement | undefined => globalThis.document?.documentElement;

/** Whether this browser lets a page have it. */
export const fills = (): boolean => !!page()?.requestFullscreen && document.fullscreenEnabled !== false;

/** Whether it has it now, by asking or because it was opened from its icon. */
export const filled = (): boolean =>
  !!document.fullscreenElement || matchMedia("(display-mode: fullscreen), (display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;

/** Takes it, lying on its side, or gives it back. Only right after a finger came down. */
export const whole = async (on: boolean): Promise<void> => {
  if (!fills() || on === filled()) return;
  try {
    if (!on) return await document.exitFullscreen();
    await page()!.requestFullscreen({ navigationUI: "hide" });
    await (screen.orientation as unknown as { lock?: (way: string) => Promise<void> }).lock?.("landscape");
  } catch {
    // It stays as it is.
  }
};

/**
 * The control a sheet was opened from, to give the focus back when it closes. Other browsers focus a clicked button;
 * Safari (also on an iPhone) does not, so there it is the last control pressed.
 */
let pressed: HTMLElement | null = null;

if (typeof document !== "undefined") {
  document.addEventListener("click", ({ target, isTrusted }) => {
    // A click made by a script, e.g. on the hidden file field behind a button, is not a press.
    if (!isTrusted) return;
    pressed = target instanceof Element ? target.closest<HTMLElement>("button, a[href], summary") : null;
  }, true);
}

export function currentOpener(): HTMLElement | null {
  const focused = document.activeElement;
  if (focused instanceof HTMLElement && focused !== document.body) return focused;
  return pressed?.isConnected ? pressed : null;
}

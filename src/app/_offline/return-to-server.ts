const mark = "life-os:powrot";
const firstPauseMs = 30_000;

/** The page asked for, from the server. The saved page's own address has none behind it. */
export function reloadPage() {
  if (window.location.pathname === "/bez-sieci") window.location.replace("/");
  else window.location.reload();
}

/**
 * Leaves the saved page on its own when the server answers. On a connection that lets a short answer through and not a
 * page this would end in a loop, so each next time waits twice as long (30 s, 1 min, 2 min…); the button works at once.
 * Any page from the server starts this over (`OfflineSetup`).
 */
export function returnToServer() {
  try {
    const [last = 0, times = 0] = (sessionStorage.getItem(mark) ?? "").split(" ").map(Number);
    if (times > 0 && Date.now() - last < firstPauseMs * 2 ** (times - 1)) return;
    sessionStorage.setItem(mark, `${Date.now()} ${times + 1}`);
  } catch {
    // Without the mark there is nothing to stop a loop.
    return;
  }
  reloadPage();
}

export function forgetReturns() {
  try {
    sessionStorage.removeItem(mark);
  } catch {
    // Blocked storage.
  }
}

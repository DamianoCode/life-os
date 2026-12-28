import type { Theme } from "@/lib/theme";

/** Shared with `public/sw.js`, which has no other sure way to know the choice: it cannot see the page's cookies. */
const themeCache = "life-os-motyw";
const themeAddress = "/konto/zapisany-motyw";

/** Without a choice nothing is kept. Only the entry goes, not the cache: WebKit loses entries of one made again. */
export async function saveTheme(theme: Theme | null) {
  if (typeof caches === "undefined") return;
  try {
    if (theme) await (await caches.open(themeCache)).put(themeAddress, new Response(theme));
    else if (await caches.has(themeCache)) await (await caches.open(themeCache)).delete(themeAddress);
  } catch {
    // No room or a private window: the offline page follows the system.
  }
}

/*
 * Life OS service worker, written by hand. It does one thing: without a connection it opens one saved page, `/bez-sieci`,
 * under whatever address was asked for. That page has no one's data in its HTML; it reads the saved shopping list on its
 * own (`src/app/_offline/`). With a connection every page comes from the server. Design: docs/rozwoj.md, "Service worker".
 *
 * Not bundled and not typed: plain JavaScript for the browser. How to switch it off: OFFLINE_WORKER=off.
 */
const offlinePage = "/bez-sieci";
/** One cache per saved version of the offline page with its files: this and the time it was saved (ms). */
const offlinePrefix = "life-os-bez-sieci-";
/** The saved list, written and removed only by the app's pages (`saved-list.ts`). */
const listCache = "life-os-lista";
const listAddress = "/zakupy/zapisana-lista";
/** How long `/zakupy` may take to start answering before the saved list opens instead. */
const listTimeoutMs = 4_000;

/** Left to the browser alone, with everything that is not a page: signing in, other programs' addresses, downloads. */
const untouched = ["/logowanie", "/zaproszenie", "/api", "/zdrowie", "/kalendarz/ics", "/konto/eksport"];
/**
 * A link shared from the phone reads itself in only when the browser says that it opened the page on its own
 * (`Sec-Fetch-Site: none`, `autoReadAllowed`). A request passed on by a worker loses that, so these are taken over only
 * when the device knows that it has no network.
 */
const sharedLinks = ["/przepisy/nowy", "/przepisy/udostepnij"];
const isUntouched = (path) => untouched.some((start) => path === start || path.startsWith(`${start}/`))
  || (sharedLinks.includes(path) && self.navigator.onLine);

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    try {
      await saveOfflinePage();
    } catch (error) {
      // A new worker may start with the page its predecessor saved; the first one needs its own.
      if ((await savedVersions()).length === 0) throw error;
    }
    // Does not wait for old tabs to close: it treats the pages of every deployment alike.
    await self.skipWaiting();
  })());
});

self.addEventListener("message", (event) => {
  // The open list asks, so the page is as new as the last visited deployment.
  if (event.data === "zapisz-strone-bez-sieci") event.waitUntil(saveOfflinePage().catch(() => {}));
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (request.mode === "navigate") {
    if (!isUntouched(url.pathname)) event.respondWith(url.pathname === "/zakupy" ? openList(request, url) : openPage(request));
  } else if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/fonts/")) {
    event.respondWith(staticFile(request));
  }
});

/* Room for `push` and `notificationclick`. */

async function openPage(request) {
  try {
    return await fetch(request);
  } catch {
    return offline();
  }
}

/** Network first here too, but a weak signal in a shop must not keep the list waiting when it is on the device. */
async function openList(request, url) {
  const page = openPage(request);
  const timeout = new Promise((resolve) => { setTimeout(resolve, listTimeoutMs, null); });
  const answer = await Promise.race([page, timeout]);
  // 502–504: the proxy answers, the app behind it does not (e.g. during a deployment).
  if (answer && ![502, 503, 504].includes(answer.status)) return answer;
  return await hasList(url) ? offline() : page;
}

async function hasList(url) {
  const saved = await (await (await caches.open(listCache)).match(listAddress))?.json().catch(() => null);
  const household = url.searchParams.get("dom");
  return Boolean(saved) && (!household || household === saved.householdId);
}

async function offline() {
  const [version] = await savedVersions();
  return (version && await (await caches.open(version)).match(offlinePage)) || Response.error();
}

/** Files named by their content, so a saved one is never old. Others go to the network and are not saved. */
async function staticFile(request) {
  return await caches.match(request, { ignoreVary: true }) ?? fetch(request);
}

/** Complete versions, newest first. The page goes into the cache last, so one without it was interrupted. */
async function savedVersions() {
  const names = (await caches.keys()).filter((name) => name.startsWith(offlinePrefix)).sort().reverse();
  const complete = await Promise.all(names.map(async (name) => Boolean(await (await caches.open(name)).match(offlinePage))));
  return names.filter((_, index) => complete[index]);
}

/** The page without its nonce, which differs in every answer. */
async function pageText(response) {
  const nonce = /'nonce-([^']+)'/.exec(response.headers.get("Content-Security-Policy") ?? "")?.[1];
  const html = await response.text();
  return nonce ? html.replaceAll(nonce, "") : html;
}

let saving = null;
const saveOfflinePage = () => saving ??= saveVersion().finally(() => { saving = null; });

/**
 * Saves the offline page of the current deployment with every file it needs, or nothing. The page is saved with its own
 * headers: its scripts carry the nonce of its Content Security Policy. The nonce then repeats, which is safe only
 * because this page holds nothing from users.
 */
async function saveVersion() {
  // No cookies: nothing about the person can get into it.
  const response = await fetch(offlinePage, { cache: "no-store", credentials: "omit", redirect: "error" });
  if (!response.ok) throw new Error(`Offline page: ${response.status}`);
  const versions = await savedVersions();
  const saved = versions.length > 0 ? await (await caches.open(versions[0])).match(offlinePage) : null;
  if (saved && await pageText(saved) === await pageText(response.clone())) return;

  const name = `${offlinePrefix}${Date.now()}`;
  const cache = await caches.open(name);
  try {
    const html = await response.text();
    const files = new Set(html.match(/\/_next\/static\/[^"'\\\s<>)]+/g));
    await cache.addAll([...files]);
    const styles = await Promise.all([...files].filter((file) => file.split("?")[0].endsWith(".css"))
      .map(async (file) => (await cache.match(file)).text()));
    await cache.addAll([...new Set(styles.join("\n").match(/\/fonts\/[\w.-]+/g))]);
    const headers = new Headers(response.headers);
    headers.delete("Content-Encoding");
    headers.delete("Content-Length");
    await cache.put(offlinePage, new Response(html, { headers }));
  } catch (error) {
    await caches.delete(name);
    throw error;
  }
  // The previous version stays for a tab that is just opening with it.
  const kept = [name, versions[0]];
  for (const other of await caches.keys()) if (other.startsWith(offlinePrefix) && !kept.includes(other)) await caches.delete(other);
}

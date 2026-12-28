/*
 * Life OS service worker, written by hand. It does two things. Without a connection it opens one saved page, `/bez-sieci`,
 * under whatever address was asked for. That page has no one's data in its HTML; it reads the saved shopping list on its
 * own (`src/app/_offline/`). With a connection every page comes from the server. And it shows notifications (at the end).
 * Design: docs/rozwoj.md, "Service worker" and "Powiadomienia".
 *
 * Not bundled and not typed: plain JavaScript for the browser. How to switch it off: OFFLINE_WORKER=off.
 */
const offlinePage = "/bez-sieci";
/** One cache per saved version of the offline page with its files: this and the time it was saved (ms). */
const offlinePrefix = "life-os-bez-sieci-";
/** The saved list, written and removed only by the app's pages (`saved-list.ts`). */
const listCache = "life-os-lista";
const listAddress = "/zakupy/zapisana-lista";
/** The theme chosen on this device, written by the app's pages (`saved-theme.ts`); missing when it is the system's. */
const themeCache = "life-os-motyw";
const themeAddress = "/konto/zapisany-motyw";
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
  // Before turning notifications on the page makes sure that this worker, not one from before them, will get them.
  if (event.data === "powiadomienia?") event.ports[0]?.postMessage("tak");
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
  const page = version && await (await caches.open(version)).match(offlinePage);
  if (!page) return Response.error();
  const theme = await (await caches.match(themeAddress, { cacheName: themeCache }))?.text();
  return theme === "light" || theme === "dark" ? new Response(inTheme(await page.text(), theme), { headers: page.headers }) : page;
}

/** The saved page is one for everyone; the theme goes into its HTML only here, so it shows at once and without a script. */
function inTheme(html, theme) {
  return html.replace("<html ", `<html data-theme="${theme}" `)
    // Of the two `theme-color` the chosen one stays, whatever the system says.
    .replace(/<meta name="theme-color"[^>]*>/g, (tag) => (tag.includes(`: ${theme})`) ? tag.replace(/ media="[^"]*"/, "") : ""));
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

  // Always later than the newest one, also when the device has just set its clock back: the name is the order.
  const name = `${offlinePrefix}${Math.max(Date.now(), Number(versions[0]?.slice(offlinePrefix.length) ?? 0) + 1)}`;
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

/*
 * Notifications. The content comes from `src/modules/notifications/message.ts`; fields are only ever added to it, because a phone may
 * have an older worker for a while. Every push must show something: iPhones take the permission away otherwise.
 */
const notificationLook = { lang: "pl", icon: "/ikony/192.png" };

self.addEventListener("push", (event) => {
  // iOS 18.4 and later reads the message itself and offers it here; left alone, it is shown as it is.
  if (!event.data && event.notification) return;
  event.waitUntil(showPush(event.data));
});

async function showPush(data) {
  let content = {};
  try {
    content = data?.json() ?? {};
  } catch {
    // Not ours or damaged: still a notification, without details.
  }
  const { title = "Life OS", body = "Masz przypomnienie.", navigate = "/", tag } = content.notification ?? {};
  const task = content.lifeOs?.task;
  // The same tag replaces a copy that is already there.
  await self.registration.showNotification(title, {
    ...notificationLook, body, tag, data: { navigate, task },
    // Not everywhere (no buttons on an iPhone); a browser without them ignores the list.
    actions: task ? [{ action: "zrobione", title: "Zrobione" }] : [],
  });
}

self.addEventListener("notificationclick", (event) => {
  const { navigate = "/", task } = event.notification.data ?? {};
  event.notification.close();
  event.waitUntil(event.action === "zrobione" && task ? completeTask(task, navigate) : openAddress(navigate));
});

/** An open window that shows this address already, or a new one: a window with something half typed is left alone. */
async function openAddress(navigate) {
  const url = new URL(navigate, self.location.origin);
  if (url.origin !== self.location.origin) return;
  const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  const same = windows.find((client) => client.url === url.href);
  await (same ? same.focus() : self.clients.openWindow(url.href));
}

/** "Zrobione" without opening the app. When it did not work, another notification says so; a tap on it opens the task. */
async function completeTask({ id, day, userId }, navigate) {
  let problem;
  try {
    const response = await fetch("/powiadomienia/zrobione", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ taskId: id, day, userId }),
    });
    if (response.ok) return;
    problem = { 401: "Zaloguj się i oznacz je w aplikacji.", 404: "Zadania już nie ma.", 409: "Zadanie zmieniło się w międzyczasie. Sprawdź je w aplikacji." }[response.status];
  } catch {
    problem = "Brak połączenia. Oznacz je w aplikacji.";
  }
  await self.registration.showNotification("Nie oznaczono jako zrobione", {
    ...notificationLook, body: problem ?? "Spróbuj ponownie w aplikacji.", tag: `zrobione-${id}`, data: { navigate },
  });
}

/** The browser changed its address on its own: the server gets the new one, if the old one was this person's. */
self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil((async () => {
    const old = event.oldSubscription;
    if (!old) return;
    const next = event.newSubscription ?? await self.registration.pushManager.subscribe(old.options);
    const { endpoint, keys } = next.toJSON();
    await fetch("/powiadomienia/subskrypcja", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ op: "on", endpoint, ...keys, replaces: old.endpoint }),
    });
  })().catch(() => {}));
});

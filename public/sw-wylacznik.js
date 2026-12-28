/*
 * The off switch: `src/proxy.ts` serves this file as `/sw.js` when OFFLINE_WORKER=off. A browser that has the worker takes
 * it as a new version on the next visit; it removes everything saved and then itself. Without a `fetch` handler, so from
 * that moment every request goes straight to the server.
 */
self.addEventListener("install", () => { void self.skipWaiting(); });

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name.startsWith("life-os-")) await caches.delete(name);
    await self.registration.unregister();
  })());
});

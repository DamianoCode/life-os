/** Where the browser finds the service worker (`public/sw.js`). */
export const workerPath = "/sw.js";
/** Served instead of it when it is switched off: a worker that removes itself and everything saved. */
export const workerOffPath = "/sw-wylacznik.js";

/** `next dev` has no worker: its files keep their names while they change. `OFFLINE_WORKER=off`: the instance's off switch. */
export const offlineWorkerEnabled = () => process.env.NODE_ENV === "production" && process.env.OFFLINE_WORKER !== "off";

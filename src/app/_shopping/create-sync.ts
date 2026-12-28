import { createChangeQueue, safeStorage } from "@/modules/kitchen/changes/queue";
import { createShoppingSync } from "@/modules/kitchen/changes/sender";

/** UUID v4; `crypto.randomUUID` exists only on HTTPS and localhost, and a home server may be opened by its address. */
export function newId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

/** The shopping queue of this device for one account and household, with its way to the server. */
export function createSync(userId: string, householdId: string, onSaved: () => void) {
  const queue = createChangeQueue({ storage: safeStorage(() => window.localStorage), userId, householdId, newId });
  const lock = `life-os:zakupy:${userId}:${householdId}`;
  return createShoppingSync({
    queue, userId, householdId, onSaved,
    fetch: (path, init) => fetch(path, init),
    online: () => navigator.onLine,
    // Without Web Locks (plain HTTP, old browsers) two tabs may send the same change at once; the server copes with it.
    exclusive: async (task) => {
      if (navigator.locks) await navigator.locks.request(lock, task);
      else await task();
    },
    setTimer: (task, ms) => window.setTimeout(task, ms),
    clearTimer: (timer) => window.clearTimeout(timer as number),
  });
}

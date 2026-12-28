"use client";

import { useRouter } from "next/navigation";
import { startTransition, useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { createChangeQueue, safeStorage } from "@/modules/kitchen/changes/queue";
import { createShoppingSync, emptySyncState } from "@/modules/kitchen/changes/sender";
import { reportConnection, useConnectionLost } from "./connection";
import type { AddChange } from "@/modules/kitchen/changes/protocol";
import { knownItems, overlayChanges, seenItem } from "./shopping-overlay";
import type { ShoppingRowData } from "./shopping-row";

/** UUID v4; `crypto.randomUUID` exists only on HTTPS and localhost, and a home server may be opened by its address. */
function newId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

function createSync(userId: string, householdId: string, onSaved: () => void) {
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

/**
 * The list's rows with the changes waiting on this device, and the ways to change and send them. Tries to send when the
 * list opens, the tab comes back, the connection returns, and after growing pauses. There is no Background Sync on
 * iPhones, so an open page is all it relies on.
 *
 * One account and household per mounted list: give the component a `key` made of both.
 *
 * `readAt`: when the server read `items`; `null` for a list saved on this device, which is never newer than what the
 * server confirmed since. `refresh`: how to read them again, unless the router can.
 */
export function useShoppingSync({ userId, householdId, items, readAt, refresh: ownRefresh }: {
  userId: string; householdId: string; items: readonly ShoppingRowData[]; readAt: string | null; refresh?: () => void;
}) {
  const router = useRouter();
  const refresh = useCallback(() => ownRefresh ? ownRefresh() : startTransition(() => router.refresh()), [router, ownRefresh]);
  const [sync] = useState(() => typeof window === "undefined" ? null : createSync(userId, householdId, refresh));
  const state = useSyncExternalStore(
    useCallback((listener) => sync?.subscribe(listener) ?? (() => {}), [sync]),
    () => sync?.getState() ?? emptySyncState,
    () => emptySyncState,
  );
  const connectionLost = useConnectionLost();
  const fromServer = readAt !== null;

  useEffect(() => {
    if (!sync) return;
    const send = () => { if (document.visibilityState === "visible") void sync.flush(); };
    const onStorage = (event: StorageEvent) => sync.storageChanged(event.key);
    void sync.start({ fromServer });
    window.addEventListener("online", send);
    window.addEventListener("pageshow", send);
    document.addEventListener("visibilitychange", send);
    window.addEventListener("storage", onStorage);
    return () => {
      sync.stop();
      window.removeEventListener("online", send);
      window.removeEventListener("pageshow", send);
      document.removeEventListener("visibilitychange", send);
      window.removeEventListener("storage", onStorage);
    };
  }, [sync, fromServer]);

  // The two watchers of the connection tell each other: a failed save marks the list as possibly old, and the
  // auto-refresh finding the server again sends the queue without waiting for its timer.
  useEffect(() => {
    if (state.trouble === "offline") reportConnection(false);
  }, [state]);
  useEffect(() => {
    if (!connectionLost) void sync?.flush();
  }, [sync, connectionLost]);
  useEffect(() => {
    if (state.recovered > 0) reportConnection(true);
  }, [state.recovered]);

  useEffect(() => {
    if (readAt !== null) sync?.dataArrived(new Map(items.map(({ id, updatedAt }) => [id, updatedAt])), readAt);
  }, [sync, items, readAt]);

  const known = useMemo(() => knownItems(items, state), [items, state]);
  const shown = useMemo(() => overlayChanges(known, state), [known, state]);

  return {
    state, known, shown, connectionLost,
    check(itemId: string, checked: boolean) {
      const item = known.find(({ id }) => id === itemId);
      // An item still waiting to be added: the server will have it unticked.
      const added = shown.find(({ id }) => id === itemId);
      if (item ?? added) void sync?.check(itemId, checked, seenItem(item ?? { ...added!, checked: false }));
    },
    add(added: readonly Pick<AddChange, "name" | "quantity" | "unit">[]) { void sync?.add(added); },
    removeAdded(ids: readonly string[]) { for (const id of ids) void sync?.removeAdded(id); },
    flush: () => { void sync?.flush(); },
    dismissNotices: () => sync?.dismissNotices(),
  };
}

"use client";

import { useEffect } from "react";
import { workerPath } from "@/lib/offline-worker";
import { forgetReturns } from "./return-to-server";
import { keepSavedListOf } from "./saved-list";

/**
 * On every page with the app's frame: registers the service worker and removes a saved shopping list that is not (or no
 * longer) this person's to see: another account signed in on this device, or the membership ended.
 */
export function OfflineSetup({ userId, householdIds, enabled }: { userId: string; householdIds: readonly string[]; enabled: boolean }) {
  const households = householdIds.join(",");

  useEffect(() => {
    forgetReturns();
    void keepSavedListOf(userId, households.split(","));
  }, [userId, households]);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    // Never from the HTTP cache, so a new version or the off switch is noticed on the next visit.
    if (enabled) navigator.serviceWorker.register(workerPath, { updateViaCache: "none" }).catch(() => {});
    else void switchOff();
  }, [enabled]);

  return null;
}

async function switchOff() {
  for (const registration of await navigator.serviceWorker.getRegistrations()) await registration.unregister();
  if (typeof caches === "undefined") return;
  for (const name of await caches.keys()) if (name.startsWith("life-os-")) await caches.delete(name);
}

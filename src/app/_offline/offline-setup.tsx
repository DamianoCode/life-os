"use client";

import { useEffect } from "react";
import { workerPath } from "@/lib/offline-worker";
import { forgetReturns } from "./return-to-server";
import { keepSavedListOf } from "./saved-list";

/**
 * How long a page stays open before the first worker is registered. In WebKit (every iPhone) a page left right after the
 * first `register()` can leave a registration without a worker: every later `register()` and `unregister()` then hangs, in
 * new tabs too, so the device would have neither the list without a connection nor notifications. Right after signing in or
 * opening the app is when a page is left the soonest. Details: docs/rozwoj.md, "Service worker".
 */
const firstWorkerDelayMs = 2_000;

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
    if (!enabled) {
      void switchOff();
      return;
    }
    let timer: number | undefined;
    let left = false;
    // Never from the HTTP cache, so a new version or the off switch is noticed on the next visit.
    const register = () => void navigator.serviceWorker.register(workerPath, { updateViaCache: "none" }).catch(() => {});
    void navigator.serviceWorker.getRegistration().then((registration) => {
      if (left) return;
      if (registration?.active) register();
      else timer = window.setTimeout(register, firstWorkerDelayMs);
    }, () => {});
    return () => {
      left = true;
      window.clearTimeout(timer);
    };
  }, [enabled]);

  return null;
}

async function switchOff() {
  for (const registration of await navigator.serviceWorker.getRegistrations()) await registration.unregister();
  if (typeof caches === "undefined") return;
  for (const name of await caches.keys()) if (name.startsWith("life-os-")) await caches.delete(name);
}

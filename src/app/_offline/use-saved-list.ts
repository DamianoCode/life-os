"use client";

import { useEffect } from "react";
import type { ShoppingRowData } from "../_shopping/shopping-row";
import { saveList } from "./saved-list";

/**
 * Keeps the open list on the device, as the server is known to have it. Only once the worker that can open it is there,
 * and not when the instance has switched it off (`enabled`).
 */
export function useSavedList({ enabled, userId, householdId, householdName, readAt, items }: {
  enabled: boolean; userId: string; householdId: string; householdName: string; readAt: string; items: ShoppingRowData[];
}) {
  useEffect(() => {
    if (!enabled) return;
    let current = true;
    void navigator.serviceWorker?.ready.then(() => {
      if (current) void saveList({ userId, householdId, householdName, readAt, items });
    });
    return () => { current = false; };
  }, [enabled, userId, householdId, householdName, readAt, items]);

  useEffect(() => {
    if (!enabled) return;
    // After a deployment the page that opens without a connection should be the new one too.
    void navigator.serviceWorker?.ready.then(({ active }) => active?.postMessage("zapisz-strone-bez-sieci"));
  }, [enabled]);
}

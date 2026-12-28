"use client";

import { useEffect } from "react";

/**
 * From a notification or the search (`?zadanie=<id>`): unfolds the task, brings it into view and takes the parameter out
 * of the address. `keep`: the task is on the page only because the address asks for it.
 */
export function OpenTask({ id, keep = false }: { id: string; keep?: boolean }) {
  useEffect(() => {
    const details = document.getElementById(`zadanie-${id}`)?.querySelector<HTMLDetailsElement>(".task-row-details");
    if (details) {
      details.open = true;
      details.scrollIntoView({ block: "center" });
      details.querySelector("summary")?.focus({ preventScroll: true });
    }
    if (keep) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("zadanie");
    window.history.replaceState(null, "", url);
  }, [id, keep]);
  return null;
}

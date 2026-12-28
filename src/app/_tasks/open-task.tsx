"use client";

import { useEffect } from "react";

/** From a notification (`?zadanie=<id>`): unfolds the task, brings it into view and takes the parameter out of the address. */
export function OpenTask({ id }: { id: string }) {
  useEffect(() => {
    const details = document.getElementById(`zadanie-${id}`)?.querySelector<HTMLDetailsElement>(".task-row-details");
    if (details) {
      details.open = true;
      details.scrollIntoView({ block: "center" });
      details.querySelector("summary")?.focus({ preventScroll: true });
    }
    const url = new URL(window.location.href);
    url.searchParams.delete("zadanie");
    window.history.replaceState(null, "", url);
  }, [id]);
  return null;
}

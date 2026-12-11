"use client";

import { useEffect } from "react";

/**
 * Takes `wydarzenie=` (and `wystapienie=`) out of the address once the event is gone (just deleted, or a stale link), so a reload
 * or a shared link opens the plain day. Without JavaScript the address simply keeps it.
 */
export function DropEventParam() {
  useEffect(() => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("wydarzenie") && !url.searchParams.has("wystapienie")) return;
    url.searchParams.delete("wydarzenie");
    url.searchParams.delete("wystapienie");
    // `null`, not the current state: Next.js only syncs its router with a replaceState it did not make itself.
    window.history.replaceState(null, "", url);
  }, []);
  return null;
}

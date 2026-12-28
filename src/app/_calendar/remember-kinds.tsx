"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { calendarKinds } from "@/modules/calendar/types";
import { allKindsParam } from "./calendar-url";

const storageKey = "life-os:kalendarz:rodzaje:2";
/** From before recurring bills: nobody chose to hide them there, so such a filter shows them. */
const olderStorageKey = "life-os:kalendarz:rodzaje";

function storedKinds(): string | null {
  const older = window.localStorage.getItem(olderStorageKey);
  return window.localStorage.getItem(storageKey) ?? (older && older !== allKindsParam ? `${older},bill` : older);
}

function isKindsValue(value: string): boolean {
  return value === allKindsParam
    || (value.length > 0 && value.split(",").every((kind) => (calendarKinds as readonly string[]).includes(kind)));
}

/**
 * Remembers the kind filter in this browser, as a convenience on top of `?rodzaje=`: a chosen filter is stored,
 * and an address without one (e.g. the module link) gets the remembered filter back. Storage may be missing
 * or blocked; the page works the same without it.
 */
export function RememberKinds({ current }: { current: string | null }) {
  const router = useRouter();

  useEffect(() => {
    try {
      if (current !== null) {
        if (isKindsValue(current)) window.localStorage.setItem(storageKey, current);
        return;
      }
      const stored = storedKinds();
      if (!stored || stored === allKindsParam || !isKindsValue(stored)) return;
      const params = new URLSearchParams(window.location.search);
      params.set("rodzaje", stored);
      router.replace(`${window.location.pathname}?${params}`, { scroll: false });
    } catch {
      // No storage: the filter lives only in the address.
    }
  }, [current, router]);

  return null;
}

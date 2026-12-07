"use client";

import { useRouter } from "next/navigation";
import { startTransition, useEffect } from "react";

/** Something on the page that a refresh must not interrupt: typing, an open row editor, an open sheet. */
function busy() {
  const active = document.activeElement;
  if (active instanceof HTMLElement && active.matches("input:not([type=checkbox]), textarea, select")) return true;
  return document.querySelector("[data-pause-refresh], details.expense-sheet[open]") !== null;
}

/**
 * Keeps a shared list current while it is on screen: re-reads the page every `seconds` while the tab is visible
 * and nobody is editing, and at once when the tab becomes visible again. Two people in one shop see each
 * other's ticks without reloading. Client state (open rows, the expense suggestion) survives a refresh.
 */
export function AutoRefresh({ seconds = 15 }: { seconds?: number }) {
  const router = useRouter();

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState !== "visible" || busy()) return;
      startTransition(() => router.refresh());
    };
    const timer = window.setInterval(refresh, seconds * 1000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [router, seconds]);

  return null;
}

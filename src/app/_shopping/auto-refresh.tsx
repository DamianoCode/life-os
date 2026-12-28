"use client";

import { useRouter } from "next/navigation";
import { startTransition, useEffect } from "react";
import { serverAnswers } from "./connection";

/** Something on the page that a refresh must not interrupt: typing, an open row editor, an open sheet. */
function busy() {
  const active = document.activeElement;
  if (active instanceof HTMLElement && active.matches("input:not([type=checkbox]), textarea, select")) return true;
  return document.querySelector("[data-pause-refresh], details.expense-sheet[open]") !== null;
}

/**
 * Keeps a shared list current while it is on screen: re-reads the page every `seconds` while the tab is visible
 * and nobody is editing, and at once when the tab becomes visible or the connection comes back. Two people in one shop
 * see each other's ticks without reloading. Client state (open rows, the expense draft) survives a refresh.
 *
 * Asks first whether the server answers: `router.refresh()` without a connection falls back to loading the whole page,
 * which would replace the list with the browser's error page.
 */
export function AutoRefresh({ seconds = 15 }: { seconds?: number }) {
  const router = useRouter();

  useEffect(() => {
    let asking = false;
    const refresh = async () => {
      if (asking || document.visibilityState !== "visible" || busy()) return;
      asking = true;
      const works = await serverAnswers();
      asking = false;
      // Asked again: the person may have started typing or left meanwhile.
      if (works && document.visibilityState === "visible" && !busy()) startTransition(() => router.refresh());
    };
    const lose = () => void serverAnswers();
    const timer = window.setInterval(refresh, seconds * 1000);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("online", refresh);
    window.addEventListener("offline", lose);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("online", refresh);
      window.removeEventListener("offline", lose);
    };
  }, [router, seconds]);

  return null;
}

"use client";

import { useSyncExternalStore } from "react";

/**
 * Whether the server answers, as the last request told it. `navigator.onLine` is not asked: it says "online" on a shop's
 * Wi-Fi without internet.
 */
let lost = false;
const listeners = new Set<() => void>();

export function reportConnection(works: boolean) {
  if (lost === !works) return;
  lost = !works;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

let offlinePage = false;

/** This is the saved page the service worker opened, not the address's own: it has no server behind its forms. */
export function openedOffline() {
  offlinePage = true;
  reportConnection(false);
}

export const isOpenedOffline = () => offlinePage;

export const useConnectionLost = () => useSyncExternalStore(subscribe, () => lost, () => false);

const probeTimeoutMs = 6_000;

/** Asks the server's liveness address (no session, no database) and remembers the answer. */
export async function serverAnswers(): Promise<boolean> {
  const timeout = new AbortController();
  const timer = window.setTimeout(() => timeout.abort(), probeTimeoutMs);
  let works = false;
  try {
    works = (await fetch("/zdrowie/proces", { cache: "no-store", redirect: "error", signal: timeout.signal })).ok;
  } catch {
    // No connection.
  } finally {
    window.clearTimeout(timer);
  }
  reportConnection(works);
  return works;
}

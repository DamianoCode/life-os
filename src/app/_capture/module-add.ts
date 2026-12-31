"use client";

import { useEffect, useSyncExternalStore } from "react";

/**
 * What the phone's "Dodaj" does on this screen: the module's own form says so while it is on the page. A module store,
 * because the bar and the form sit in different trees. Nothing here (also before hydration): "Dodaj cokolwiek".
 */
export type ModuleAdd = {
  /** The name for screen readers; it has to start with "Dodaj", the word seen in the bar. */
  label: string;
} & ({ href: string; open?: undefined } | { open: () => void; href?: undefined });

let current: ModuleAdd | null = null;
const listeners = new Set<() => void>();

function set(next: ModuleAdd | null) {
  current = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Offers the module's form while the caller is mounted. `open` has to be stable; without a label nothing is offered. */
export function useModuleAdd(label: string | null, target: string | (() => void)) {
  useEffect(() => {
    if (label === null) return;
    const mine: ModuleAdd = typeof target === "string" ? { label, href: target } : { label, open: target };
    set(mine);
    return () => { if (current === mine) set(null); };
  }, [label, target]);
}

export const useCurrentModuleAdd = () => useSyncExternalStore(subscribe, () => current, () => null);

/** For a form on a page of its own. */
export function ModuleAddLink({ label, href }: { label: string; href: string }) {
  useModuleAdd(label, href);
  return null;
}

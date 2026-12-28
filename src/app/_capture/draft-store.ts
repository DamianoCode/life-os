"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";
import { captureDraftKey, emptyDraft, parseDraft, writeDraft, type CaptureDraft } from "@/modules/capture/draft";
import { safeStorage, type KeyValueStorage } from "@/modules/kitchen/changes/queue";

let storage: KeyValueStorage | null = null;
/** One for the page, so a blocked `localStorage` still gives every "Dodaj" on it the same memory. */
export const captureStorage = () => storage ??= safeStorage(() => window.localStorage);

const listeners = new Set<() => void>();
const parsed = new Map<string, { stored: string | null; draft: CaptureDraft }>();

function readDraft(key: string): CaptureDraft {
  const stored = captureStorage().getItem(key);
  const known = parsed.get(key);
  if (known?.stored === stored) return known.draft;
  const draft = parseDraft(stored);
  parsed.set(key, { stored, draft });
  return draft;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

/** The account's draft in this household, shared by the Pulpit's field, the sheet and other tabs. */
export function useCaptureDraft(userId: string, householdId?: string) {
  const key = captureDraftKey(userId, householdId);
  const draft = useSyncExternalStore(subscribe, () => readDraft(key), () => emptyDraft);
  const update = useCallback((change: (draft: CaptureDraft) => CaptureDraft) => {
    writeDraft(captureStorage(), key, change(readDraft(key)));
    for (const listener of listeners) listener();
  }, [key]);
  return useMemo(() => ({ draft, update }), [draft, update]);
}

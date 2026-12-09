"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type DraftKind = "plan" | "expense" | "pool-contribution";

/**
 * A form's unsaved values. With `persist` (the default) they live in `sessionStorage`, so they survive
 * closing the sheet and reloading the page. Without it they live only as long as the form is mounted,
 * e.g. the shopping list's expense suggestion, which is gone after a reload anyway.
 */
export function useFormDraft(kind: DraftKind, userId: string, householdId: string, month: string, { persist = true } = {}) {
  const key = persist ? "life-os:budget-draft:" + JSON.stringify([kind, userId, householdId, month]) : null;
  const [values, setValues] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!key) return;
    try {
      const saved: unknown = JSON.parse(sessionStorage.getItem(key) ?? "{}");
      if (saved && typeof saved === "object" && !Array.isArray(saved)) {
        setValues(Object.fromEntries(Object.entries(saved).filter(([, value]) => typeof value === "string")));
      }
    } catch {
      // The form still works when browser storage is unavailable.
    }
  }, [key]);

  const save = useCallback((next: Record<string, string>) => {
    setValues(next);
    if (!key) return;
    try {
      if (Object.keys(next).length > 0) sessionStorage.setItem(key, JSON.stringify(next));
      else sessionStorage.removeItem(key);
    } catch {
      // Keep the draft in this view even when browser storage is unavailable.
    }
  }, [key]);

  return { values, save };
}

export function useFieldErrorFocus(fieldErrors: Record<string, string | undefined> | undefined, pending: boolean) {
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (fieldErrors && !pending) {
      formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    }
  }, [fieldErrors, pending]);

  return formRef;
}

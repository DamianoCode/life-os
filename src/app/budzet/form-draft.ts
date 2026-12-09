"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export function useFormDraft(kind: "plan" | "expense" | "shopping-expense" | "pool-contribution", userId: string, householdId: string, month: string) {
  const key = "life-os:budget-draft:" + JSON.stringify([kind, userId, householdId, month]);
  const [values, setValues] = useState<Record<string, string>>({});

  useEffect(() => {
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

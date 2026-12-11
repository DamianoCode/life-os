"use client";

import { useEffect, useRef, useState } from "react";
import type { ReceiptFormValues } from "@/modules/budget/receipt/form-fields";
import { applyReceipt } from "./receipt-fill";
import { prepareReceiptUpload } from "./receipt-image";

/** Route Handler that reads a receipt (`src/app/budzet/paragon/route.ts`). */
export const receiptReadPath = "/budzet/paragon";
const genericFailure = "Nie udało się odczytać paragonu. Wpisz dane ręcznie.";

type Draft = Record<string, string>;
type ReadBody = { ok: true; values: ReceiptFormValues; warnings: string[]; today: string } | { ok: false; error?: string };
/** A successful answer of the read route, with whatever else that route sends (e.g. the shopping list's `lines`). */
export type ReceiptReadBody = Extract<ReadBody, { ok: true }> & Record<string, unknown>;
/** Changes what a read puts into the form, e.g. the shopping list's expense keeps its category. */
export type ReceiptAdapter = (values: ReceiptFormValues, warnings: string[]) => { values: ReceiptFormValues; warnings: string[] };

/**
 * Reading one receipt into a form draft: shrinking the photo, the request, the announcements and
 * where focus goes afterwards. The form decides what "the first field to fill" is (`focusFilled`).
 */
export function useReceiptReader({ householdId, values, save, requestKey, focusFilled, adapt, path = receiptReadPath, onRead }: {
  householdId: string;
  values: Draft;
  save: (next: Draft) => void;
  requestKey: string;
  focusFilled: () => void;
  adapt?: ReceiptAdapter;
  /** The read route; the budget's `/budzet/paragon` unless a form reads more, e.g. the shopping list's lines. */
  path?: string;
  /** Told about each successful answer after the form is filled; a returned text replaces the announcement. */
  onRead?: (body: ReceiptReadBody) => string | void;
}) {
  const pickerRef = useRef<HTMLButtonElement>(null);
  const [reading, setReading] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [focus, setFocus] = useState<{ count: number; target: "fields" | "picker" }>({ count: 0, target: "fields" });
  const focusHandled = useRef(0);
  const focusFilledRef = useRef(focusFilled);
  // The read in flight; aborted when the form goes away (e.g. the shopping list's expense sheet, once no bought item is left),
  // so a late answer neither fills a draft nobody sees nor redirects the page.
  const inFlight = useRef<AbortController | null>(null);

  useEffect(() => () => inFlight.current?.abort(), []);

  useEffect(() => {
    focusFilledRef.current = focusFilled;
  });

  // Waits until the fields are enabled again: a disabled control cannot take focus.
  useEffect(() => {
    if (reading || focus.count === focusHandled.current) return;
    focusHandled.current = focus.count;
    // After an error the button was disabled while reading, so focus would otherwise be lost.
    if (focus.target === "picker") pickerRef.current?.focus();
    else focusFilledRef.current();
  }, [focus, reading]);

  function fail(message: string) {
    setStatus("");
    setError(message);
    setFocus(({ count }) => ({ count: count + 1, target: "picker" }));
  }

  async function read(chosen: File) {
    inFlight.current?.abort();
    const request = new AbortController();
    inFlight.current = request;
    const current = () => !request.signal.aborted;
    setError("");
    setStatus("Odczytuję paragon…");
    setReading(true);
    try {
      const prepared = await prepareReceiptUpload(chosen);
      if (!current()) return;
      if ("error" in prepared) return fail(prepared.error);
      const data = new FormData();
      data.set("householdId", householdId);
      data.set("file", prepared.file);
      let response: Response;
      try {
        response = await fetch(path, { method: "POST", body: data, signal: request.signal });
      } catch {
        return current() ? fail(genericFailure) : undefined;
      }
      if (!current()) return;
      if (response.status === 401) {
        // The session expired while the form was open.
        window.location.assign("/logowanie");
        return;
      }
      const body = await response.json().catch(() => null) as ReadBody | null;
      if (!current()) return;
      if (!body?.ok) return fail(body?.error || genericFailure);
      const read = adapt ? adapt(body.values, body.warnings) : body;
      save(applyReceipt(values, read.values, read.warnings, requestKey, body.today));
      const announced = onRead?.(body as ReceiptReadBody);
      setStatus(announced || (read.warnings.length > 0
        ? "Wypełniono pola z paragonu. Sprawdź je i uwagi przed zapisem."
        : "Wypełniono pola z paragonu. Sprawdź je przed zapisem."));
      setFocus(({ count }) => ({ count: count + 1, target: "fields" }));
    } finally {
      if (inFlight.current === request) {
        inFlight.current = null;
        setReading(false);
      }
    }
  }

  return { pickerRef, reading, status, error, clearError: () => setError(""), read };
}

export type ReceiptReader = ReturnType<typeof useReceiptReader>;

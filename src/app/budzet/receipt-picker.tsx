"use client";

import { useId, useRef } from "react";
import { receiptMaxBytes, receiptMediaTypes } from "@/modules/budget/receipt/limits";
import type { ReceiptReader } from "./use-receipt-reader";

const imageTypes = receiptMediaTypes.filter((type) => type !== "application/pdf");

/**
 * "Ze zdjęcia": opens the system picker (camera or gallery on a phone, no `capture`) and hands the
 * file to the reader; "Przerwij odczyt" stops a read in flight. Render it only after hydration: without JavaScript it
 * could not work.
 */
export function ReceiptPicker({ reader, pdf, disabled }: { reader: ReceiptReader; pdf: boolean; disabled: boolean }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const hintId = useId();
  const megabytes = receiptMaxBytes / 1024 / 1024;
  return (
    <div className="receipt-picker">
      <button ref={reader.pickerRef} type="button" className="secondary" disabled={reader.reading || disabled} aria-describedby={hintId}
        onClick={() => fileRef.current?.click()}>
        {reader.reading ? "Odczytuję paragon…" : "Ze zdjęcia"}
      </button>
      {reader.reading && <button type="button" className="quiet" onClick={reader.cancel}>Przerwij odczyt</button>}
      <span id={hintId} className="expense-hint">
        {pdf ? `Zdjęcie paragonu albo PDF do ${megabytes} MB.` : `Zdjęcie paragonu do ${megabytes} MB.`} Wypełni pola do sprawdzenia, nic nie zapisze.
      </span>
      <input ref={fileRef} type="file" accept={(pdf ? receiptMediaTypes : imageTypes).join(",")} className="sr-only" tabIndex={-1}
        aria-hidden="true" onChange={(event) => {
          const chosen = event.target.files?.[0];
          // Lets the same file be chosen again after an error.
          event.target.value = "";
          if (chosen) void reader.read(chosen);
        }} />
      {reader.error && <p role="alert" className="form-error">{reader.error}</p>}
    </div>
  );
}

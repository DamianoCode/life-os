"use client";

import { forwardRef, type FormEvent } from "react";
import { captureTextMaxLength } from "@/modules/capture/types";

/**
 * The one field: a text area, so a phone's keyboard can dictate into it and a list can be pasted. Enter sends,
 * Shift+Enter starts a new line.
 */
export const CaptureComposer = forwardRef<HTMLTextAreaElement, {
  id: string;
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  describedBy?: string;
  /** Lines shown at the start. */
  rows: number;
  invalid?: boolean;
  placeholder?: string;
  label: string;
}>(function CaptureComposer({ id, value, onChange, onSubmit, describedBy, rows, invalid, placeholder = "np. jutro 17 dentysta, kup mleko i chleb", label }, ref) {
  return (
    <form className="capture-composer" action="/dodaj" method="get" aria-label={label} onSubmit={(event: FormEvent) => {
      event.preventDefault();
      onSubmit();
    }}>
      {/* No name: without JavaScript the text must not end up in an address. */}
      <textarea ref={ref} id={id} rows={rows} value={value} maxLength={captureTextMaxLength} aria-label="Co dodać?" aria-describedby={describedBy}
        aria-invalid={invalid || undefined} placeholder={placeholder} enterKeyHint="go" autoComplete="off"
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
          event.preventDefault();
          event.currentTarget.form?.requestSubmit();
        }} />
      <button className="primary">Dalej</button>
    </form>
  );
});

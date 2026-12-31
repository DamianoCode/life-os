"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { FormMessage } from "@/app/forms";
import { addPantryTextAction } from "@/modules/pantry/actions";
import { pantryLocations } from "@/modules/pantry/vocabulary";
import { pantryLocationLabels } from "./pantry-text";

/**
 * "jajka 10" or "ryż 2 opak. po 500 g" and Enter, like the shopping list's quick add, with an optional expiry date and place under the field.
 * The text keeps focus for the next product; date and place are cleared after a successful add. Pasting several
 * lines switches to a text area where each line is its own product (they share the date and place).
 * A plain form posting a server action, so it works before hydration too.
 */
export function PantryQuickAdd({ householdId }: { householdId: string }) {
  const [state, action, pending] = useActionState(addPantryTextAction, {});
  const [pasted, setPasted] = useState<string | null>(null);
  const [expiresOn, setExpiresOn] = useState("");
  const [location, setLocation] = useState("");
  const fieldRef = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const submitted = useRef("");
  const answered = useRef(state);
  const refocus = useRef(false);

  useEffect(() => {
    if (state === answered.current) return;
    answered.current = state;
    if (state.error && fieldRef.current) fieldRef.current.value = submitted.current;
    refocus.current = true;
    if (!state.error) {
      // A date or place left over from the last product would silently land on the next one.
      setExpiresOn("");
      setLocation("");
      if (pasted !== null) setPasted(null);
    }
  }, [state, pasted]);

  useEffect(() => {
    if (!refocus.current || (pasted !== null && !state.error)) return;
    refocus.current = false;
    fieldRef.current?.focus();
  });

  useEffect(() => {
    const field = fieldRef.current;
    if (pasted === null || !field || field.tagName !== "TEXTAREA") return;
    field.focus();
    field.setSelectionRange(field.value.length, field.value.length);
  }, [pasted]);

  const fieldProps = {
    ref: fieldRef,
    name: "text",
    required: true,
    autoComplete: "off",
    "aria-label": "Dodaj do zapasów",
    "aria-describedby": pasted !== null ? "pantry-quick-add-hint" : undefined,
  };

  return (
    <form action={action} className="shopping-quick-add pantry-quick-add" aria-label="Szybkie dodawanie do zapasów"
      onSubmit={(event) => { submitted.current = String(new FormData(event.currentTarget).get("text") ?? ""); }}>
      <input type="hidden" name="householdId" value={householdId} />
      <div className="shopping-quick-add-row">
        {pasted === null ? (
          <input {...fieldProps} maxLength={2000} placeholder="np. ryż 2 opak. po 500 g" enterKeyHint="enter" onPaste={(event) => {
            const text = event.clipboardData.getData("text");
            if (!/\r?\n/.test(text.trim())) return;
            event.preventDefault();
            const input = event.currentTarget;
            const before = input.value.slice(0, input.selectionStart ?? input.value.length);
            const after = input.value.slice(input.selectionEnd ?? input.value.length);
            setPasted(`${before}${text.trim()}${after}`);
          }} />
        ) : (
          <textarea {...fieldProps} defaultValue={pasted} rows={Math.min(8, pasted.split("\n").length + 1)} maxLength={4000}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }} />
        )}
        <button className="primary" disabled={pending} aria-label={pending ? "Dodawanie…" : "Dodaj"}>
          <svg className="icon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"
            fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
          <span className="shopping-quick-add-label">Dodaj</span>
        </button>
      </div>
      <div className="pantry-quick-add-extra">
        <label><span>Termin <span className="optional">(opcjonalnie)</span></span>
          <input type="date" name="expiresOn" value={expiresOn} min="2000-01-01" max="2100-12-31"
            onChange={(event) => setExpiresOn(event.target.value)} />
        </label>
        <label>Miejsce
          <select name="location" value={location} onChange={(event) => setLocation(event.target.value)}>
            <option value="">dobierz samo</option>
            {pantryLocations.map((id) => <option key={id} value={id}>{pantryLocationLabels[id]}</option>)}
          </select>
        </label>
      </div>
      {pasted !== null && (
        <p id="pantry-quick-add-hint" className="shopping-quick-add-hint">
          Każda linia to osobny produkt. Enter dodaje wszystkie, Shift+Enter zaczyna nową linię.{" "}
          <button type="button" className="recipe-scaled-reset" onClick={() => setPasted(null)}>Wróć do jednego pola</button>
        </p>
      )}
      <FormMessage state={state} />
    </form>
  );
}

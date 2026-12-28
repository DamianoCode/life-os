"use client";

import { useEffect, useRef, useState } from "react";
import { FormMessage } from "@/app/forms";
import { addShoppingTextAction, type FormState } from "@/modules/kitchen/shopping-actions";
import { addTextError, parseShoppingTextForm } from "@/modules/kitchen/shopping-form";
import { connectionError, useOnlineAction } from "./use-online-action";

type AddedItems = Extract<ReturnType<typeof parseShoppingTextForm>, { success: true }>["data"]["items"];

/**
 * One field at the top of the list: "mleko 2 l" and Enter. The field keeps focus, so the next item can follow
 * straight away. Pasting several lines switches to a text area where each line is its own item.
 * A plain form posting a server action, so it works before hydration too. On the list itself `onAdd` takes over: the
 * items go through its queue, so they show at once and do not need a connection.
 */
export function QuickAdd({ householdId, onAdd }: { householdId: string; onAdd?: (items: AddedItems) => void }) {
  const [posted, action, pending] = useOnlineAction(addShoppingTextAction, {}, () => ({ error: connectionError }));
  const [queued, setQueued] = useState<FormState | null>(null);
  const state = queued ?? posted;
  const [pasted, setPasted] = useState<string | null>(null);
  const fieldRef = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const submitted = useRef("");
  const answered = useRef(state);
  const refocus = useRef(false);

  useEffect(() => {
    if (state === answered.current) return;
    answered.current = state;
    if (state.error && fieldRef.current) fieldRef.current.value = submitted.current;
    // After an answer the field takes focus again, so the keyboard stays up for the next item. A pasted list
    // goes back to the single-line field first, so the focus waits for that render.
    refocus.current = true;
    if (!state.error && pasted !== null) setPasted(null);
  }, [state, pasted]);

  useEffect(() => {
    if (!refocus.current || (pasted !== null && !state.error)) return;
    refocus.current = false;
    fieldRef.current?.focus();
  });

  useEffect(() => {
    // A paste switched to the text area: keep typing at its end.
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
    "aria-label": "Dodaj do listy",
    "aria-describedby": pasted !== null ? "shopping-quick-add-hint" : undefined,
  };

  return (
    <form action={action} className="shopping-quick-add" aria-label="Dodaj do listy zakupów"
      onSubmit={(event) => {
        const form = new FormData(event.currentTarget);
        submitted.current = String(form.get("text") ?? "");
        if (!onAdd) return;
        event.preventDefault();
        const input = parseShoppingTextForm(form);
        setQueued(input.success ? { notice: "Dodano do listy." } : { error: addTextError });
        if (!input.success) return;
        event.currentTarget.reset();
        onAdd(input.data.items);
      }}>
      <input type="hidden" name="householdId" value={householdId} />
      <div className="shopping-quick-add-row">
        {pasted === null ? (
          <input {...fieldProps} maxLength={2000} placeholder="np. mleko 2 l" enterKeyHint="enter" onPaste={(event) => {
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
      {pasted !== null && (
        <p id="shopping-quick-add-hint" className="shopping-quick-add-hint">
          Każda linia to osobna pozycja. Enter dodaje wszystkie, Shift+Enter zaczyna nową linię.{" "}
          <button type="button" className="recipe-scaled-reset" onClick={() => setPasted(null)}>Wróć do jednego pola</button>
        </p>
      )}
      <FormMessage state={state} />
    </form>
  );
}

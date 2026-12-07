"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { FormMessage } from "@/app/forms";
import { addExpenseAction } from "@/modules/budget/expense-action";
import { categoryCodes, categoryLabels, formatAmount, lastDayOfMonth, parseAmount, type CategoryCode } from "@/modules/budget/plan";
import type { SavingsGoal } from "@/modules/budget/savings";
import { useFieldErrorFocus, useFormDraft } from "./form-draft";

type Payer = { userId: string; name: string };
const fieldLabels = {
  title: "Opis wydatku",
  amount: "Kwota w PLN",
  category: "Kategoria",
  expenseDate: "Data zakupu",
  source: "Źródło płatności",
  payerId: "Płatnik",
  goalId: "Cel oszczędzania",
} as const;
type ExpenseField = keyof typeof fieldLabels;

export function ExpenseForm({ householdId, month, requestKey, payers, currentUserId, today, goals, defaultCategory, defaultTitle }: {
  householdId: string;
  month: string;
  requestKey: string;
  payers: Payer[];
  currentUserId: string;
  today: string;
  goals: SavingsGoal[];
  /** Prefilled category and description, e.g. when the shopping list suggests the expense. Empty when left out. */
  defaultCategory?: CategoryCode;
  defaultTitle?: string;
}) {
  const [state, action, pending] = useActionState(addExpenseAction, { requestKey });
  const [resetConflict, setResetConflict] = useState<typeof state>();
  const sheetRef = useRef<HTMLDetailsElement>(null);
  const { values, save } = useFormDraft("expense", currentUserId, householdId, month);
  const [draftReady, setDraftReady] = useState(false);
  const formRef = useFieldErrorFocus(state.fieldErrors, pending);
  const current = today.startsWith(month);
  const defaults = {
    title: defaultTitle ?? "", amount: "", category: defaultCategory ?? "", source: "private", payerId: currentUserId, goalId: "", expenseDate: current ? today : "",
  };
  const source = values.source ?? defaults.source;
  const draftRequestKey = values.requestKey ?? state.requestKey;
  const hasChanges = Object.keys(defaults).some((field) => values[field] !== undefined);
  const hasConflict = state.conflict && resetConflict !== state;

  // Marks the form as hydrated with its draft restored. The form stays enabled in server HTML so it works
  // without JavaScript; tests wait for data-ready before typing, because restoring the draft would overwrite earlier input.
  useEffect(() => setDraftReady(true), []);

  useEffect(() => {
    if (state.notice) save({});
  }, [state, save]);

  function close() {
    if (!sheetRef.current) return;
    sheetRef.current.open = false;
    sheetRef.current.querySelector("summary")?.focus({ preventScroll: true });
  }

  function fieldMessage(field: ExpenseField) {
    if (field === "amount" && (parseAmount(values.amount ?? defaults.amount) ?? 0n) > 0n) return undefined;
    return state.fieldErrors?.[field];
  }

  function fieldProps(field: ExpenseField) {
    let value = values[field] ?? defaults[field];
    const message = fieldMessage(field);
    if (field === "payerId" && !payers.some(({ userId }) => userId === value)) value = "";
    if (field === "goalId" && !goals.some(({ id }) => id === value)) value = "";
    return {
      name: field,
      value,
      required: true,
      "aria-label": fieldLabels[field],
      "aria-invalid": message ? true as const : undefined,
      "aria-describedby": message ? `expense-error-${field}` : undefined,
      onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
        const next = { ...values, requestKey: draftRequestKey, [field]: event.target.value };
        if (event.target.value === defaults[field]) delete next[field];
        save(Object.keys(defaults).some((name) => next[name] !== undefined) ? next : {});
      },
    };
  }

  function fieldError(field: ExpenseField) {
    const message = fieldMessage(field);
    return message && <span id={`expense-error-${field}`} className="form-error expense-field-error">{message}</span>;
  }

  return (
    <details ref={sheetRef} className="expense-entry expense-sheet" onKeyDown={(event) => {
      if (event.key === "Escape" && sheetRef.current?.open) {
        event.preventDefault();
        close();
      }
    }}>
      <summary className="primary">
        {hasChanges ? <><span className="expense-draft-closed">Wróć do szkicu wydatku</span><span className="expense-draft-open">Szkic wydatku</span></> : "Dodaj wydatek"}
      </summary>
      <div className="sheet-backdrop" aria-hidden="true" onClick={close} />
      <form ref={formRef} className="form-panel field-stack" action={action} aria-label="Dodaj wydatek" data-ready={draftReady ? "true" : undefined}>
        <div className="sheet-header">
          <span className="sheet-handle" aria-hidden="true" />
          <h2>Nowy wydatek</h2>
          <button type="button" className="quiet sheet-close" onClick={close}>Zamknij</button>
        </div>
        <input type="hidden" name="householdId" value={householdId} />
        <input type="hidden" name="month" value={month} />
        <input type="hidden" name="requestKey" value={draftRequestKey} />
        <fieldset className="field-stack expense-fields" disabled={pending}>
          <label className="expense-amount-field">{fieldLabels.amount}
            <span className="expense-amount-input"><input inputMode="decimal" maxLength={15} placeholder="0,00" {...fieldProps("amount")} /><span aria-hidden="true">zł</span></span>
            {fieldError("amount")}
          </label>
          <label>{fieldLabels.title}<input maxLength={160} {...fieldProps("title")} />{fieldError("title")}</label>
          <label>{fieldLabels.category}
            <select {...fieldProps("category")}>
              <option value="" disabled>Wybierz kategorię</option>
              {categoryCodes.map((code) => <option key={code} value={code}>{categoryLabels[code]}</option>)}
            </select>
            {fieldError("category")}
          </label>
          <label>{fieldLabels.expenseDate}
            <input type="date" min={`${month}-01`} max={current ? today : lastDayOfMonth(month)} {...fieldProps("expenseDate")} />
            {fieldError("expenseDate")}
          </label>
          <label>{fieldLabels.source}
            <select {...fieldProps("source")}>
              <option value="private">Prywatnie przez domownika</option>
              <option value="pool">Ze wspólnej puli</option>
              {(goals.length > 0 || source === "goal") && <option value="goal">Z rezerwacji na cel</option>}
            </select>
            {fieldError("source")}
          </label>
          {source === "goal" && (
            <label>{fieldLabels.goalId}
              <select {...fieldProps("goalId")}>
                <option value="">Wybierz cel</option>
                {goals.map(({ id, title, reservedMinor }) => (
                  <option key={id} value={id}>{title} · {formatAmount(reservedMinor)}</option>
                ))}
              </select>
              {fieldError("goalId")}
            </label>
          )}
          {source === "private" && (
            <label>{fieldLabels.payerId}
              <select key={payers.map(({ userId }) => userId).join(",")} {...fieldProps("payerId")}>
                <option value="">Wybierz płatnika</option>
                {payers.map(({ userId, name }) => (
                  <option key={userId} value={userId}>{name}{userId === currentUserId ? " (Ty)" : ""}</option>
                ))}
              </select>
              {fieldError("payerId")}
            </label>
          )}
        </fieldset>
        <FormMessage state={hasChanges ? { error: state.error } : state} />
        {hasConflict && (
          <>
            <p className="form-error" role="alert">Ten wpis został już zapisany z innymi danymi. Sprawdź historię wydatków przed dodaniem kolejnego.</p>
            <button type="button" className="secondary" onClick={() => {
              save({});
              setResetConflict(state);
            }}>Rozpocznij nowy wpis</button>
          </>
        )}
        <button className="primary" disabled={pending || hasConflict}>{pending ? "Zapisywanie…" : "Zapisz wydatek"}</button>
      </form>
    </details>
  );
}

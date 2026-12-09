"use client";

import Link from "next/link";
import { useActionState, useEffect, useId, useRef, useState, useTransition } from "react";
import { FormMessage } from "@/app/forms";
import { addExpenseAction } from "@/modules/budget/expense-action";
import { categoryCodes, categoryLabels, formatAmount, formatMonth, lastDayOfMonth, parseAmount, type CategoryCode } from "@/modules/budget/plan";
import { readReceiptAction } from "@/modules/budget/receipt-action";
import { receiptMaxBytes, receiptMediaTypes } from "@/modules/budget/receipt/limits";
import type { SavingsGoal } from "@/modules/budget/savings";
import { useFieldErrorFocus, useFormDraft } from "./form-draft";
import { applyReceipt, expenseTargetMonth, fromReceipt, receiptFilledFields, receiptWarnings, unmarkReceiptField } from "./receipt-fill";
import { prepareReceiptUpload } from "./receipt-image";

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
const receiptAccept = receiptMediaTypes.join(",");
const receiptFailure = "Nie udało się odczytać paragonu. Wpisz dane ręcznie.";

export function ExpenseForm({
  householdId, month, requestKey, payers, currentUserId, today, goals, availableMinor, defaultCategory, defaultTitle, receiptEnabled = false,
}: {
  householdId: string;
  month: string;
  requestKey: string;
  payers: Payer[];
  currentUserId: string;
  today: string;
  goals: SavingsGoal[];
  availableMinor: bigint;
  /** Prefilled category and description, e.g. when the shopping list suggests the expense. Empty when left out. */
  defaultCategory?: CategoryCode;
  defaultTitle?: string;
  /** Offers "Ze zdjęcia" when the server has a receipt reader configured (`receiptExtractionEnabled()`). */
  receiptEnabled?: boolean;
}) {
  const [state, action, pending] = useActionState(addExpenseAction, { requestKey });
  const [resetConflict, setResetConflict] = useState<typeof state>();
  const sheetRef = useRef<HTMLDetailsElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const headingId = useId();
  const poolHintId = useId();
  const receiptHintId = useId();
  const targetMonthId = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const pickerRef = useRef<HTMLButtonElement>(null);
  const submitRef = useRef<HTMLButtonElement>(null);
  const [reading, startReading] = useTransition();
  const [receiptStatus, setReceiptStatus] = useState("");
  const [receiptError, setReceiptError] = useState("");
  const [focusRequest, setFocusRequest] = useState<{ count: number; target: "fields" | "picker" }>({ count: 0, target: "fields" });
  const focusHandled = useRef(0);
  const { values, save } = useFormDraft("expense", currentUserId, householdId, month);
  const [draftReady, setDraftReady] = useState(false);
  const formRef = useFieldErrorFocus(state.fieldErrors, pending);
  const current = today.startsWith(month);
  const defaults = {
    title: defaultTitle ?? "", amount: "", category: defaultCategory ?? "", source: "private", payerId: currentUserId, goalId: "", expenseDate: current ? today : "",
  };
  const source = values.source ?? defaults.source;
  const sourceDescription = [state.fieldErrors?.source && "expense-error-source", source === "pool" && poolHintId].filter(Boolean).join(" ");
  const draftRequestKey = values.requestKey ?? state.requestKey;
  const hasChanges = Object.keys(defaults).some((field) => values[field] !== undefined);
  const hasConflict = state.conflict && resetConflict !== state;
  const receipt = fromReceipt(values);
  const markedFields = receiptFilledFields(values);
  const warnings = receiptWarnings(values);
  const expenseDate = values.expenseDate ?? defaults.expenseDate;
  const targetMonth = expenseTargetMonth({ openedMonth: month, expenseDate, receipt, today });
  const savedElsewhere = !hasChanges && state.notice && state.month && state.month !== month ? state.month : undefined;

  // Marks the form as hydrated with its draft restored. The form stays enabled in server HTML so it works
  // without JavaScript; tests wait for data-ready before typing, because restoring the draft would overwrite earlier input.
  useEffect(() => setDraftReady(true), []);

  useEffect(() => {
    if (!state.notice) return;
    save({});
    setReceiptError("");
  }, [state, save]);

  // After a read, focus the first field that is still empty, or the save button when all are filled.
  useEffect(() => {
    // Waits until the fieldset is enabled again: a disabled field cannot take focus.
    if (reading || focusRequest.count === focusHandled.current) return;
    focusHandled.current = focusRequest.count;
    // After an error the button was disabled while reading, so focus would otherwise be lost.
    if (focusRequest.target === "picker") {
      pickerRef.current?.focus();
      return;
    }
    const form = formRef.current;
    const empty = [...form?.querySelectorAll<HTMLInputElement | HTMLSelectElement>(".expense-fields :is(input, select)") ?? []]
      .find((field) => !field.value);
    (empty ?? submitRef.current)?.focus();
  }, [focusRequest, reading, formRef]);

  function chooseReceipt(event: React.ChangeEvent<HTMLInputElement>) {
    const chosen = event.target.files?.[0];
    // Lets the same file be chosen again after an error.
    event.target.value = "";
    if (!chosen) return;
    setReceiptError("");
    setReceiptStatus("Odczytuję paragon…");
    startReading(async () => {
      const prepared = await prepareReceiptUpload(chosen);
      if ("error" in prepared) {
        setReceiptStatus("");
        setReceiptError(prepared.error);
        setFocusRequest(({ count }) => ({ count: count + 1, target: "picker" }));
        return;
      }
      const data = new FormData();
      data.set("householdId", householdId);
      data.set("file", prepared.file);
      let response: Awaited<ReturnType<typeof readReceiptAction>>;
      try {
        response = await readReceiptAction(data);
      } catch {
        response = { ok: false, error: receiptFailure };
      }
      if (!response.ok) {
        setReceiptStatus("");
        setReceiptError(response.error);
        setFocusRequest(({ count }) => ({ count: count + 1, target: "picker" }));
        return;
      }
      save(applyReceipt(values, response.values, response.warnings, draftRequestKey));
      setReceiptStatus(response.warnings.length > 0
        ? "Wypełniono pola z paragonu. Sprawdź je i uwagi przed zapisem."
        : "Wypełniono pola z paragonu. Sprawdź je przed zapisem.");
      setFocusRequest(({ count }) => ({ count: count + 1, target: "fields" }));
    });
  }

  function close() {
    const sheet = sheetRef.current;
    const dialog = dialogRef.current;
    if (!sheet || !dialog) return;
    sheet.open = false;
    dialog.close();
    // Keep an open, non-modal dialog behind closed details for the HTML-only entry point.
    dialog.open = true;
    openerRef.current?.focus({ preventScroll: true });
    openerRef.current = null;
  }

  function fieldMessage(field: ExpenseField) {
    if (field === "amount" && (parseAmount(values.amount ?? defaults.amount) ?? 0n) > 0n) return undefined;
    return state.fieldErrors?.[field];
  }

  function receiptMark(field: ExpenseField) {
    return (markedFields as string[]).includes(field)
      && <span id={`expense-receipt-${field}`} className="receipt-mark">z paragonu — sprawdź</span>;
  }

  function fieldProps(field: ExpenseField) {
    let value = values[field] ?? defaults[field];
    const message = fieldMessage(field);
    const describedBy = [
      message && `expense-error-${field}`,
      (markedFields as string[]).includes(field) && `expense-receipt-${field}`,
      field === "expenseDate" && targetMonth !== month && targetMonthId,
    ].filter(Boolean).join(" ");
    if (field === "payerId" && !payers.some(({ userId }) => userId === value)) value = "";
    if (field === "goalId" && !goals.some(({ id }) => id === value)) value = "";
    return {
      name: field,
      value,
      required: true,
      "aria-label": fieldLabels[field],
      "aria-invalid": message ? true as const : undefined,
      "aria-describedby": describedBy || undefined,
      onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
        const next = { ...unmarkReceiptField(values, field), requestKey: draftRequestKey, [field]: event.target.value };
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
    <details ref={sheetRef} className="expense-entry expense-sheet expense-modal-entry" onToggle={(event) => {
      const dialog = dialogRef.current;
      if (!event.currentTarget.open || !dialog || dialog.matches(":modal")) return;
      const focused = document.activeElement;
      openerRef.current = focused instanceof HTMLElement && focused !== document.body
        ? focused : event.currentTarget.querySelector("summary");
      dialog.close();
      dialog.showModal();
      dialog.querySelector<HTMLInputElement>('input[name="amount"]')?.focus({ preventScroll: true });
    }}>
      <summary className="primary" onClick={(event) => event.currentTarget.focus({ preventScroll: true })}>
        {hasChanges ? <><span className="expense-draft-closed">Wróć do szkicu wydatku</span><span className="expense-draft-open">Szkic wydatku</span></> : "Dodaj wydatek"}
      </summary>
      <dialog ref={dialogRef} open className="expense-dialog" aria-labelledby={headingId}
        onCancel={(event) => { event.preventDefault(); close(); }}
        onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
        <form ref={formRef} className="form-panel field-stack" action={action} aria-label="Dodaj wydatek" data-ready={draftReady ? "true" : undefined}
          aria-busy={reading || undefined}>
          <div className="sheet-header">
            <span className="sheet-handle" aria-hidden="true" />
            <h2 id={headingId}>Nowy wydatek</h2>
            <button type="button" className="quiet sheet-close" onClick={close}>Zamknij</button>
          </div>
          <input type="hidden" name="householdId" value={householdId} />
          <input type="hidden" name="month" value={targetMonth} />
          <input type="hidden" name="requestKey" value={draftRequestKey} />
          {/* Needs JavaScript: rendered only after hydration, so the HTML-only form stays as it was. */}
          {receiptEnabled && draftReady && (
            <div className="receipt-picker">
              <button ref={pickerRef} type="button" className="secondary" disabled={reading || pending} aria-describedby={receiptHintId}
                onClick={() => fileRef.current?.click()}>
                {reading ? "Odczytuję paragon…" : "Ze zdjęcia"}
              </button>
              <span id={receiptHintId} className="expense-hint">
                Zdjęcie paragonu albo PDF do {receiptMaxBytes / 1024 / 1024} MB. Wypełni pola do sprawdzenia, nic nie zapisze.
              </span>
              <input ref={fileRef} type="file" accept={receiptAccept} className="sr-only" tabIndex={-1} aria-hidden="true"
                onChange={chooseReceipt} />
              {/* aria-live, not role="status": the save message keeps the only status role in the form. */}
              <p aria-live="polite" className="sr-only">{receiptStatus}</p>
              {receiptError && <p role="alert" className="form-error">{receiptError}</p>}
            </div>
          )}
          <fieldset className="field-stack expense-fields" disabled={pending || reading}>
            <label className="expense-amount-field">{fieldLabels.amount}{receiptMark("amount")}
              <span className="expense-amount-input"><input inputMode="decimal" maxLength={15} placeholder="0,00" {...fieldProps("amount")} /><span aria-hidden="true">zł</span></span>
              {fieldError("amount")}
            </label>
            <label>{fieldLabels.title}{receiptMark("title")}<input maxLength={160} {...fieldProps("title")} />{fieldError("title")}</label>
            <label>{fieldLabels.category}{receiptMark("category")}
              <select {...fieldProps("category")}>
                <option value="" disabled>Wybierz kategorię</option>
                {categoryCodes.map((code) => <option key={code} value={code}>{categoryLabels[code]}</option>)}
              </select>
              {fieldError("category")}
            </label>
            <label>{fieldLabels.expenseDate}{receiptMark("expenseDate")}
              {/* A receipt may come from another month: the date then picks the month (see expenseTargetMonth). */}
              <input type="date" min={receipt ? undefined : `${month}-01`} max={receipt || current ? today : lastDayOfMonth(month)}
                {...fieldProps("expenseDate")} />
              {fieldError("expenseDate")}
            </label>
            {targetMonth !== month && (
              <p className="expense-hint" id={targetMonthId}>Wydatek trafi do: <strong>{formatMonth(targetMonth)}</strong></p>
            )}
            <label>{fieldLabels.source}
              <select {...fieldProps("source")} aria-describedby={sourceDescription || undefined}>
                <option value="private">Prywatnie przez domownika</option>
                <option value="pool">Ze wspólnej puli</option>
                {(goals.length > 0 || source === "goal") && <option value="goal">Z rezerwacji na cel</option>}
              </select>
              {fieldError("source")}
            </label>
            {source === "pool" && (
              <p className="expense-hint" id={poolHintId}>Dostępne we wspólnej puli: <strong>{formatAmount(availableMinor)}</strong></p>
            )}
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
          {warnings.length > 0 && (
            <div className="receipt-warnings">
              <p>Sprawdź przed zapisem:</p>
              <ul>{warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>
            </div>
          )}
          <FormMessage state={hasChanges ? { error: state.error } : state} />
          {savedElsewhere && (
            <p className="form-notice">
              Wydatek trafił do miesiąca {formatMonth(savedElsewhere)}.{" "}
              <Link href={`/budzet?dom=${encodeURIComponent(householdId)}&miesiac=${savedElsewhere}&widok=wydatki`}>
                Pokaż {formatMonth(savedElsewhere)}
              </Link>
            </p>
          )}
          {hasConflict && (
            <>
              <p className="form-error" role="alert">Ten wpis został już zapisany z innymi danymi. Sprawdź historię wydatków przed dodaniem kolejnego.</p>
              <button type="button" className="secondary" onClick={() => {
                save({});
                setResetConflict(state);
              }}>Rozpocznij nowy wpis</button>
            </>
          )}
          <button ref={submitRef} className="primary" disabled={pending || reading || hasConflict}>{pending ? "Zapisywanie…" : "Zapisz wydatek"}</button>
        </form>
      </dialog>
    </details>
  );
}

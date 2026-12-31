"use client";

import Link from "next/link";
import { useActionState, useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { CaptureSwitch } from "@/app/_capture/capture-trigger";
import { useModuleAdd } from "@/app/_capture/module-add";
import { FormMessage } from "@/app/forms";
import { addExpenseAction } from "@/modules/budget/expense-action";
import type { ExpenseState } from "@/modules/budget/expense-input";
import { categoryCodes, categoryLabels, formatAmount, formatMonth, lastDayOfMonth, parseAmount, type CategoryCode } from "@/modules/budget/plan";
import type { SavingsGoal } from "@/modules/budget/savings";
import { useFieldErrorFocus, useFormDraft } from "./form-draft";
import { expenseTargetMonth, fromReceipt, latestToday, receiptFilledFields, receiptWarnings, unmarkReceiptField } from "./receipt-fill";
import { ReceiptPicker } from "./receipt-picker";
import { useReceiptReader, type ReceiptAdapter, type ReceiptReadMode } from "./use-receipt-reader";
import { currentOpener } from "../opener";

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

export function ExpenseForm({
  householdId, month, requestKey, payers, currentUserId, today, goals, availableMinor, defaultCategory, defaultTitle, receipt = null, adaptReceipt, draftScope = "budget",
  receiptRead,
  action: saveAction = addExpenseAction, actionState, onSaved, openLabel = "Dodaj wydatek", heading = "Nowy wydatek", blocked, onOpenChange, children,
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
  /** Offers "Ze zdjęcia" when the server has a receipt reader (`receiptFormOptions()`); `pdf` when it reads PDF files. */
  receipt?: { pdf: boolean } | null;
  /** Changes what a receipt fills in, e.g. the shopping list's expense keeps its category and description. */
  adaptReceipt?: ReceiptAdapter;
  /**
   * What only the shopping list's sheet needs from receipt reading:
   * - `pending`: a receipt chosen outside "Ze zdjęcia" ("Mam paragon", "Dopasuj z paragonu"), read as soon as the form is
   *   ready through `path` with `onRead` (the lines); `onPendingTaken` is told when the read starts, so it is read once.
   *   "Ze zdjęcia" itself stays the budget's read.
   * - `openerHidden`: hides the button that opens the sheet, e.g. while the list has nothing bought to settle yet.
   */
  receiptRead?: ReceiptReadMode & { pending?: File | null; onPendingTaken?: () => void; openerHidden?: boolean };
  /**
   * Where the draft lives. Budget and Pulpit share one draft per month in `sessionStorage`; the shopping
   * list's "Zapisz wydatek" keeps its own only in memory, so it lives and dies with that sheet and
   * never meets a receipt read in the budget.
   */
  draftScope?: "budget" | "shopping";
  /**
   * The server action that saves the form; `addExpenseAction` unless the form saves more than the expense, e.g.
   * the shopping list's "Zapisz wydatek", which also settles the chosen items (`children`).
   */
  action?: (state: ExpenseState, form: FormData) => Promise<ExpenseState>;
  /**
   * The form's action state, when its owner needs the answers too, e.g. the shopping list shows a refused save above
   * the list (also without JavaScript, when the sheet comes back closed). Replaces `action`. An answer that came before
   * this form was mounted is not shown in it: a new sheet starts clean.
   */
  actionState?: readonly [ExpenseState, (form: FormData) => void, boolean];
  /** Told after each saved expense, once the form is clean again. */
  onSaved?: () => void;
  /** The button that opens the sheet, while there is no draft. */
  openLabel?: string;
  heading?: string;
  /** Why the form cannot be saved yet, shown above the save button, which stays disabled. */
  blocked?: string;
  /** Told when the sheet opens or closes. */
  onOpenChange?: (open: boolean) => void;
  /**
   * More fields of the same form, after the expense fields, e.g. the shopping items the expense settles.
   * Rendered in a fieldset that is disabled while saving; start them with a `<legend>`. A controlled checkbox should
   * carry `data-controlled={String(checked)}`, so it survives React's form reset after an answer.
   */
  children?: ReactNode;
}) {
  const ownState = useActionState(saveAction, { requestKey });
  const [rawState, action, pending] = actionState ?? ownState;
  const [mountState] = useState(rawState);
  const fresh = rawState !== mountState;
  const state: ExpenseState = fresh ? rawState : { requestKey: rawState.requestKey };
  const [resetConflict, setResetConflict] = useState<ExpenseState>();
  const sheetRef = useRef<HTMLDetailsElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const headingId = useId();
  const poolHintId = useId();
  const targetMonthId = useId();
  const warningsId = useId();
  const blockedId = useId();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const { values, save } = useFormDraft("expense", currentUserId, householdId, month, { persist: draftScope === "budget" });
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
  // The budget's own form is what "Dodaj" in the phone's bar opens; the shopping list's is not.
  const ownScreen = draftScope === "budget";
  useModuleAdd(ownScreen ? hasChanges ? "Dodaj wydatek, wróć do szkicu" : "Dodaj wydatek" : null,
    useCallback(() => { if (sheetRef.current) sheetRef.current.open = true; }, []));
  const hasConflict = state.conflict && resetConflict !== state;
  const fromReceiptDraft = fromReceipt(values);
  const marked = new Set<string>(receiptFilledFields(values));
  const warnings = receiptWarnings(values);
  const expenseDate = values.expenseDate ?? defaults.expenseDate;
  // After a read past midnight the server's day is newer than the page's.
  const readToday = latestToday(today, values);
  const targetMonth = expenseTargetMonth({ openedMonth: month, expenseDate, receipt: fromReceiptDraft, today: readToday });
  const reader = useReceiptReader({
    householdId, values, save, requestKey: draftRequestKey, adapt: adaptReceipt,
    // The first field still empty; when all are filled, the sheet's heading, so on a phone the review starts
    // at the top with "Ze zdjęcia" in view. Warnings are read out with the save button (aria-describedby).
    focusFilled: () => {
      const fields = formRef.current?.querySelectorAll<HTMLInputElement | HTMLSelectElement>(".expense-fields :is(input, select)");
      ([...fields ?? []].find((field) => field.required && !field.value) ?? titleRef.current)?.focus();
    },
  });
  const reading = reader.reading;
  const savedElsewhere = !hasChanges && state.notice && state.month && state.month !== month ? state.month : undefined;

  // Marks the form as hydrated with its draft restored. The form stays enabled in server HTML so it works
  // without JavaScript; tests wait for data-ready before typing, because restoring the draft would overwrite earlier input.
  useEffect(() => setDraftReady(true), []);

  useLayoutEffect(() => {
    // React resets a form after each of its actions, also one that answered with an error. A controlled select then
    // shows its first option (and a controlled checkbox its first state) while React still holds the chosen value,
    // so a retry would send something else or be stopped by the browser as an empty required field. Put them back.
    const fields = formRef.current?.querySelectorAll<HTMLInputElement | HTMLSelectElement>("[data-controlled]") ?? [];
    for (const field of fields) {
      const value = field.dataset.controlled ?? "";
      if (field.type === "checkbox") field.checked = value === "true";
      else field.value = value;
    }
  }, [rawState, formRef]);

  const pendingReceipt = receiptRead?.pending ?? null;
  useEffect(() => {
    if (!pendingReceipt || !draftReady) return;
    receiptRead?.onPendingTaken?.();
    void reader.read(pendingReceipt, { path: receiptRead?.path, onRead: receiptRead?.onRead });
    // reader.read is a new function each render; the effect runs once per chosen file.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingReceipt, draftReady]);

  useEffect(() => {
    if (!fresh || !rawState.notice) return;
    save({});
    reader.clearError();
    onSaved?.();
    // reader.clearError only sets state; the effect runs once per saved expense.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rawState, save]);

  function close() {
    const sheet = sheetRef.current;
    const dialog = dialogRef.current;
    if (!sheet || !dialog) return;
    // A read still in flight would fill the draft behind the closed sheet: stopped, the draft keeps the last finished read.
    if (reader.reading) reader.cancel();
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
    return marked.has(field)
      && <span id={`expense-receipt-${field}`} className="receipt-mark">z paragonu — sprawdź</span>;
  }

  function fieldProps(field: ExpenseField) {
    let value = values[field] ?? defaults[field];
    const message = fieldMessage(field);
    const describedBy = [
      message && `expense-error-${field}`,
      marked.has(field) && `expense-receipt-${field}`,
      field === "expenseDate" && targetMonth !== month && targetMonthId,
    ].filter(Boolean).join(" ");
    if (field === "payerId" && !payers.some(({ userId }) => userId === value)) value = "";
    if (field === "goalId" && !goals.some(({ id }) => id === value)) value = "";
    return {
      name: field,
      value,
      // Restored after React's form reset (above): selects need it, inputs get back the value React already holds.
      "data-controlled": value,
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
      onOpenChange?.(event.currentTarget.open);
      const dialog = dialogRef.current;
      if (!event.currentTarget.open || !dialog || dialog.matches(":modal")) return;
      openerRef.current = currentOpener() ?? event.currentTarget.querySelector("summary");
      dialog.close();
      dialog.showModal();
      dialog.querySelector<HTMLInputElement>('input[name="amount"]')?.focus({ preventScroll: true });
    }}>
      <summary className="primary" hidden={receiptRead?.openerHidden || undefined} onClick={(event) => event.currentTarget.focus({ preventScroll: true })}>
        {hasChanges ? <><span className="expense-draft-closed">Wróć do szkicu wydatku</span><span className="expense-draft-open">Szkic wydatku</span></> : openLabel}
      </summary>
      <dialog ref={dialogRef} open className="expense-dialog" aria-labelledby={headingId}
        onCancel={(event) => { event.preventDefault(); close(); }}
        onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
        {/* Outside the form, which is aria-busy while reading: screen readers may hold back changes inside it. */}
        {receipt && <p aria-live="polite" className="sr-only">{reader.status}</p>}
        <form ref={formRef} className="form-panel field-stack" action={action} aria-label="Dodaj wydatek" data-ready={draftReady ? "true" : undefined}
          aria-busy={reading || undefined}>
          <div className="sheet-header">
            <span className="sheet-handle" aria-hidden="true" />
            <h2 id={headingId} ref={titleRef} tabIndex={-1}>{heading}</h2>
            <button type="button" className="quiet sheet-close" onClick={close}>Zamknij</button>
          </div>
          {ownScreen && <CaptureSwitch householdId={householdId} beforeOpen={close} />}
          <input type="hidden" name="householdId" value={householdId} />
          <input type="hidden" name="month" value={targetMonth} />
          <input type="hidden" name="requestKey" value={draftRequestKey} />
          {/* Needs JavaScript: rendered only after hydration, so the HTML-only form stays as it was. */}
          {receipt && draftReady && <ReceiptPicker reader={reader} pdf={receipt.pdf} disabled={pending} />}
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
              <input type="date" min={fromReceiptDraft ? undefined : `${month}-01`} max={fromReceiptDraft ? readToday : current ? today : lastDayOfMonth(month)}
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
          {children && <fieldset className="field-stack expense-extra" disabled={pending || reading}>{children}</fieldset>}
          {warnings.length > 0 && (
            <div className="receipt-warnings" id={warningsId}>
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
          {blocked && <p id={blockedId} className="expense-hint expense-blocked">{blocked}</p>}
          <button className="primary" disabled={pending || reading || hasConflict || Boolean(blocked)}
            aria-describedby={[warnings.length > 0 && warningsId, blocked && blockedId].filter(Boolean).join(" ") || undefined}>
            {pending ? "Zapisywanie…" : "Zapisz wydatek"}
          </button>
        </form>
      </dialog>
    </details>
  );
}

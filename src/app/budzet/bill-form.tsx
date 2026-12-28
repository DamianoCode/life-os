"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { FormMessage } from "@/app/forms";
import { endBillAction, saveBillAction, type BillFormState } from "@/modules/budget/bills/actions";
import { billIntervals, billNoteMaxLength, monthEndDay, sourceValue, type BillField, type BillFieldErrors, type BillFormValues } from "@/modules/budget/bills/input";
import { versionAt, type Bill, type BillTerm } from "@/modules/budget/bills/schedule";
import { categoryCodes, categoryLabels, inputAmount, lastDayOfMonth } from "@/modules/budget/plan";
import { connectionError, useOnlineAction } from "../_shopping/use-online-action";
import { useHydrated } from "../use-hydrated";
import { dueLabel, intervalLabels } from "./bill-text";
import { BillSheet } from "./bill-sheet";

export type Payer = { userId: string; name: string };

const offline = (state: BillFormState): BillFormState => ({ ...state, notice: undefined, fieldErrors: undefined, error: connectionError });

/** A labelled field with its error; `render` gets what ties the control to it. */
export function Field({ field, label, optional, hint, errors, children }: {
  field: BillField;
  label: string;
  optional?: boolean;
  hint?: ReactNode;
  errors?: BillFieldErrors;
  children: (props: { name: string; "aria-invalid"?: true; "aria-describedby"?: string }) => ReactNode;
}) {
  const id = useId();
  const error = errors?.[field];
  return (
    <div className="bill-field">
      <label>{label}{optional && <span className="optional"> (opcjonalnie)</span>}
        {children({
          name: field, "aria-invalid": error ? true : undefined,
          "aria-describedby": [error && `${id}-error`, hint && `${id}-hint`].filter(Boolean).join(" ") || undefined,
        })}
      </label>
      {hint && <p id={`${id}-hint`} className="expense-hint">{hint}</p>}
      {error && <p id={`${id}-error`} className="form-error expense-field-error">{error}</p>}
    </div>
  );
}

/** A day on which a shorter month ends: only then "always the last day" is a question. */
const isShortMonthEnd = (day: string) => /^\d{4}-\d{2}-\d{2}$/.test(day) && day === lastDayOfMonth(day.slice(0, 7)) && !day.endsWith("-31");

function BillFields({ values, errors, payers, former, editing }: {
  values: BillFormValues;
  errors?: BillFieldErrors;
  payers: Payer[];
  /** The bill's payer who has left the household. */
  former: string | null;
  editing?: { terms: BillTerm[]; today: string };
}) {
  const [first, setFirst] = useState(values.first ?? "");
  const [variable, setVariable] = useState(values.variable === "yes");
  const askMonthEnd = !useHydrated() || isShortMonthEnd(first);
  const scheduled = !editing || editing.terms.length > 0;
  const amount = scheduled && (
    <>
      <Field field="amount" label={variable ? "Szacowana kwota (PLN)" : "Kwota opłaty (PLN)"} errors={errors}>
        {(props) => <span className="expense-amount-input"><input {...props} inputMode="decimal" maxLength={15} placeholder="0,00" required
          defaultValue={values.amount} data-autofocus={editing ? true : undefined} /><span aria-hidden="true">zł</span></span>}
      </Field>
      <label className="bill-check">
        <input type="checkbox" name="variable" value="yes" defaultChecked={variable} onChange={(event) => setVariable(event.target.checked)} />
        <span>Kwota jest za każdym razem inna<small>Np. prąd. Przy płaceniu wpiszesz kwotę z rachunku.</small></span>
      </label>
      <div className="bill-field-row">
        <Field field="interval" label="Jak często" errors={errors}>
          {(props) => <select {...props} defaultValue={values.interval}>
            {billIntervals.map((months) => <option key={months} value={months}>{intervalLabels[months]}</option>)}
          </select>}
        </Field>
        <Field field="first" label={editing ? "Nowy dzień" : "Najbliższy termin"} optional={Boolean(editing)} errors={errors}>
          {(props) => <input {...props} type="date" min="2000-01-01" max="2100-12-31" required={!editing} defaultValue={values.first}
            onChange={(event) => setFirst(event.target.value)} />}
        </Field>
      </div>
      {editing && <p className="expense-hint bill-row-hint">Nowy dzień to pierwszy termin po zmianie. Zostaw puste, jeśli dzień się nie zmienia.</p>}
      {askMonthEnd && (
        <label className="bill-check">
          <input type="checkbox" name="monthEnd" defaultChecked={values.monthEnd === "on"} />
          <span>Zawsze ostatniego dnia miesiąca</span>
        </label>
      )}
    </>
  );
  return (
    <>
      <Field field="name" label="Nazwa" errors={errors}>
        {(props) => <input {...props} maxLength={160} required placeholder="np. Czynsz" defaultValue={values.name} data-autofocus={editing ? undefined : true} />}
      </Field>
      {editing && scheduled && (
        <Field field="fromMonth" label="Kwota i termin: zmiana od" errors={errors}
          hint="Wcześniejsze terminy i zapłacone rachunki się nie zmienią.">
          {(props) => <select {...props} defaultValue={values.fromMonth}>
            {editing.terms.map(({ month, dueOn }) => (
              <option key={month} value={month}>{dueLabel(dueOn, editing.today)}{dueOn < editing.today ? " (po terminie)" : ""}</option>
            ))}
          </select>}
        </Field>
      )}
      {amount}
      <Field field="category" label="Kategoria budżetu" errors={errors}>
        {(props) => <select {...props} required defaultValue={values.category}>
          <option value="" disabled>Wybierz kategorię</option>
          {categoryCodes.map((code) => <option key={code} value={code}>{categoryLabels[code]}</option>)}
        </select>}
      </Field>
      <Field field="payer" label="Kto zwykle płaci" errors={errors}>
        {(props) => <select {...props} required defaultValue={values.payer}>
          <option value="pool">Ze wspólnej puli</option>
          {payers.map(({ userId, name }) => <option key={userId} value={sourceValue(userId)}>{name}</option>)}
          {former && <option value={sourceValue(former)}>Były domownik</option>}
        </select>}
      </Field>
      <Field field="lastDay" label="Ostatni dzień umowy" optional errors={errors} hint="Terminy po tym dniu się nie pojawią.">
        {(props) => <input {...props} type="date" min="2000-01-01" max="2100-12-31" defaultValue={values.lastDay} />}
      </Field>
      <Field field="note" label="Notatka" optional errors={errors}>
        {(props) => <textarea {...props} rows={2} maxLength={billNoteMaxLength} placeholder="np. numer klienta" defaultValue={values.note} />}
      </Field>
    </>
  );
}

/** "Dodaj opłatę", or with `edit` the change of one. */
export function BillForm({ householdId, requestKey, payers, today, edit }: {
  householdId: string;
  requestKey: string;
  payers: Payer[];
  today: string;
  edit?: { bill: Bill; terms: BillTerm[] };
}) {
  const [state, action, pending] = useOnlineAction(saveBillAction, { requestKey, attempt: 0 }, offline);
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.fieldErrors) formRef.current?.querySelector<HTMLElement>("[aria-invalid]")?.focus();
  }, [state]);

  const bill = edit?.bill;
  const term = edit?.terms.find(({ dueOn }) => dueOn >= today) ?? edit?.terms[0];
  const version = bill && versionAt(bill, term?.month ?? today.slice(0, 7));
  const saved: BillFormValues = bill && version ? {
    name: bill.name, amount: inputAmount(version.amountMinor), variable: version.variable ? "yes" : "", category: bill.category,
    payer: sourceValue(bill.payerId), interval: String(version.intervalMonths), fromMonth: term?.month, first: "",
    monthEnd: version.dueDay === monthEndDay ? "on" : "", lastDay: bill.lastDay ?? "", note: bill.note ?? "",
  } : { category: "", payer: "pool", interval: "1", first: today };
  const former = bill?.payerId && !payers.some(({ userId }) => userId === bill.payerId) ? bill.payerId : null;

  return (
    <>
      <BillSheet opener={bill ? "Zmień" : "Dodaj opłatę"} openerClass={bill ? "quiet" : "primary"} openerLabel={bill && `Zmień: ${bill.name}`}
        title={bill ? "Zmień opłatę" : "Nowa opłata"} openInitially={Boolean(state.error || state.fieldErrors)}
        closeOn={state.notice ? state.attempt : undefined}>
        <form ref={formRef} action={action} className="field-stack" aria-label={bill ? `Zmień opłatę ${bill.name}` : "Dodaj opłatę"}>
          <input type="hidden" name="householdId" value={householdId} />
          <input type="hidden" name="requestKey" value={state.requestKey} />
          {bill && <><input type="hidden" name="billId" value={bill.id} /><input type="hidden" name="revision" value={bill.revision} /></>}
          {/* Drawn anew with every answer, so a refused form keeps what was typed and a saved one starts clean. */}
          <fieldset key={`${state.attempt}:${bill?.revision ?? 0}`} className="field-stack expense-fields" disabled={pending}>
            <BillFields values={state.values ?? saved} errors={state.fieldErrors} payers={payers} former={former}
              editing={edit && { terms: edit.terms, today }} />
          </fieldset>
          <FormMessage state={{ error: state.error }} />
          <button className="primary" disabled={pending}>{pending ? "Zapisywanie…" : bill ? "Zapisz zmiany" : "Zapisz opłatę"}</button>
        </form>
      </BillSheet>
      {state.notice && <FormMessage state={{ notice: state.notice }} />}
    </>
  );
}

/** "Zakończ" with a day, or "Cofnij zakończenie" for a bill that has one. */
export function EndBill({ householdId, bill, today }: { householdId: string; bill: Pick<Bill, "id" | "name" | "revision" | "lastDay">; today: string }) {
  const [state, action, pending] = useOnlineAction(endBillAction, { requestKey: "", attempt: 0 }, offline);
  const scope = (
    <>
      <input type="hidden" name="householdId" value={householdId} />
      <input type="hidden" name="billId" value={bill.id} />
      <input type="hidden" name="revision" value={bill.revision} />
    </>
  );
  return (
    <>
      {bill.lastDay !== null ? (
        <form action={action}>
          {scope}
          <button className="quiet" name="intent" value="resume" disabled={pending} aria-label={`Cofnij zakończenie: ${bill.name}`}>Cofnij zakończenie</button>
        </form>
      ) : (
        <BillSheet opener="Zakończ" openerClass="quiet" openerLabel={`Zakończ: ${bill.name}`} title="Zakończ opłatę" subtitle={bill.name}
          openInitially={Boolean(state.error || state.fieldErrors)}>
          <form action={action} className="field-stack" aria-label={`Zakończ opłatę ${bill.name}`}>
            {scope}
            <p className="expense-hint">Terminy po wybranym dniu znikną. Zaległe zostaną do zapłaty, a historia i wydatki się nie zmienią.</p>
            <Field key={state.attempt} field="lastDay" label="Ostatni dzień" errors={state.fieldErrors}>
              {(props) => <input {...props} type="date" required min="2000-01-01" max="2100-12-31" defaultValue={state.values?.lastDay || today} />}
            </Field>
            <FormMessage state={{ error: state.error }} />
            <button className="primary" disabled={pending}>{pending ? "Zapisywanie…" : "Zakończ opłatę"}</button>
          </form>
        </BillSheet>
      )}
      {(state.notice || (bill.lastDay !== null && state.error)) && <FormMessage state={state} />}
    </>
  );
}

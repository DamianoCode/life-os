"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { useRowsOver } from "@/app/_pulpit/fit-rows";
import { FormMessage } from "@/app/forms";
import { settleBillAction, type SettleState } from "@/modules/budget/bills/actions";
import { sourceValue } from "@/modules/budget/bills/input";
import type { BillTerm } from "@/modules/budget/bills/schedule";
import type { LinkableExpense } from "@/modules/budget/bills/service";
import { formatAmount, inputAmount, type CategoryCode } from "@/modules/budget/plan";
import type { SavingsGoal } from "@/modules/budget/savings";
import { connectionError, useOnlineAction } from "../_shopping/use-online-action";
import { CategoryChip, StrokeIcon } from "../icons";
import { Field, type Payer } from "./bill-form";
import { BillSheet } from "./bill-sheet";
import { billAmount, dueLabel } from "./bill-text";

export type TermRow = {
  bill: { id: string; name: string; category: CategoryCode; payerId: string | null; lastPaidMinor: bigint | null };
  term: BillTerm;
  /** One key per row and page load: a repeated tap is the same payment. */
  requestKey: string;
};

type PaymentOptions = { payers: Payer[]; goals: SavingsGoal[]; availableMinor: bigint; linkable: LinkableExpense[] };

/**
 * Terms by due day, each with its actions. A row stays in its place when it is paid, with the answer under it, so the list
 * does not jump under the finger. One action state serves the whole list; `answer.term` says which row it belongs to.
 */
export function BillTerms({ householdId, rows, today, payers, options }: {
  householdId: string;
  rows: TermRow[];
  today: string;
  payers: Payer[];
  /** What the payment sheets offer. Without it (the Pulpit's card) an amount to type in leads to the budget. */
  options?: PaymentOptions;
}) {
  const [answer, action, pending] = useOnlineAction<SettleState>(settleBillAction, { attempt: 0 },
    (state) => ({ attempt: state.attempt + 1, error: connectionError }));
  const listRef = useRef<HTMLUListElement>(null);
  const over = useRowsOver();
  useEffect(() => {
    // The tapped button is gone after a payment: the focus goes to the answer, not to the top of the page.
    if (answer.attempt > 0 && answer.term && !answer.fieldErrors) {
      listRef.current?.querySelector<HTMLElement>(".bill-answer")?.focus({ preventScroll: true });
    }
  }, [answer]);
  const known = rows.some(({ bill, term }) => answer.term === `${bill.id}:${term.month}`);
  const dom = encodeURIComponent(householdId);

  return (
    <>
      {!known && (answer.error || answer.notice) && <FormMessage state={answer} />}
      <ul className="bill-terms" ref={listRef} aria-busy={pending || undefined}>
        {rows.map(({ bill, term, requestKey }, index) => {
          const key = `${bill.id}:${term.month}`;
          const own = answer.term === key ? answer : undefined;
          const { settlement } = term;
          const overdue = settlement === null && term.dueOn < today;
          const label = `${bill.name}, ${dueLabel(term.dueOn, today)}`;
          const scope = (
            <>
              <input type="hidden" name="householdId" value={householdId} />
              <input type="hidden" name="billId" value={bill.id} />
              <input type="hidden" name="month" value={term.month} />
              <input type="hidden" name="requestKey" value={requestKey} />
            </>
          );
          const payerName = bill.payerId === null ? "wspólna pula" : payers.find(({ userId }) => userId === bill.payerId)?.name ?? "były domownik";
          const sheetProps = { bill, term, today, own, action, pending, scope, options };
          const button = (intent: string, text: string) => (
            <form action={action}>{scope}
              <button className="quiet" name="intent" value={intent} disabled={pending} aria-label={`${text}: ${label}`}>{text}</button>
            </form>
          );
          return (
            <li key={key} id={`oplata-${bill.id}-${term.month}`} data-state={settlement?.status ?? (overdue ? "overdue" : "open")} data-over={over(index)}>
              <div className="bill-term">
                {settlement?.status === "paid"
                  ? <span className="bill-paid-mark" aria-hidden="true"><StrokeIcon size={18}><path d="m6 12.5 4 4 8-9" /></StrokeIcon></span>
                  : <CategoryChip category={bill.category} />}
                <div className="bill-term-text">
                  <p className="bill-term-name">{bill.name}</p>
                  <p className="expense-hint">
                    {settlement?.status === "paid" ? <>Zapłacone {dueLabel(settlement.paidOn, today)}{" · "}{settlement.payerName ?? "wspólna pula"}</>
                      : settlement ? <>Pominięte{" · "}termin {dueLabel(term.dueOn, today)}</>
                      : <><span className={overdue ? "bill-overdue" : undefined}>{dueLabel(term.dueOn, today)}{overdue && ", po terminie"}</span>{" · "}{payerName}</>}
                  </p>
                </div>
                <p className="bill-term-amount">{billAmount(term.amountMinor, term.estimated)}</p>
              </div>
              <div className="bill-term-actions">
                {settlement === null ? (
                  <>
                    {!term.estimated ? (
                      <form action={action}>
                        {scope}
                        <input type="hidden" name="expected" value={inputAmount(term.amountMinor)} />
                        <button className="primary" name="intent" value="usual" disabled={pending} aria-label={`Zapłacone: ${label}`}>Zapłacone</button>
                      </form>
                    ) : options ? <PaySheet {...sheetProps} opener="Zapłacone" openerClass="primary" label={label} />
                      : <Link className="secondary bill-type-amount" aria-label={`Wpisz kwotę: ${label}`}
                        href={`/budzet?dom=${dom}&miesiac=${term.dueOn > today ? term.dueOn.slice(0, 7) : today.slice(0, 7)}&widok=oplaty#oplata-${bill.id}-${term.month}`}>Wpisz kwotę</Link>}
                    {options && (
                      <BillSheet opener="Więcej" openerClass="quiet" openerLabel={`Więcej: ${label}`} title={bill.name}
                        subtitle={`Termin ${dueLabel(term.dueOn, today)} · ${billAmount(term.amountMinor, term.estimated)}`}
                        openInitially={Boolean(own?.fieldErrors && (own.fieldErrors.expenseId || !term.estimated))}>
                        {!term.estimated && <PaymentForm {...sheetProps} heading="Zapłać inaczej" />}
                        <LinkForm {...sheetProps} />
                        <form action={action} className="field-stack bill-sheet-section">
                          {scope}
                          <h3>Bez płacenia</h3>
                          <p className="expense-hint">Termin zniknie z listy do zapłaty, a wydatek nie powstanie. Można to cofnąć.</p>
                          <button className="secondary" name="intent" value="skip" disabled={pending}>Pomiń ten termin</button>
                        </form>
                      </BillSheet>
                    )}
                  </>
                ) : settlement.status === "skipped" ? button("reopen", "Cofnij pominięcie") : (
                  <>
                    {/* A full load: the budget keeps its open section across its own soft navigations. */}
                    <a className="quiet" aria-label={`Zobacz wydatek: ${label}`}
                      href={`/budzet?dom=${dom}&miesiac=${settlement.paidOn.slice(0, 7)}&widok=wydatki#wydatek-${settlement.expenseId}`}>Zobacz wydatek</a>
                    {settlement.linked && button("reopen", "Odłącz")}
                  </>
                )}
              </div>
              {own && (own.notice || own.error) && (
                <div className="bill-answer" tabIndex={-1} data-tone={own.error ? "error" : "ok"}>
                  <FormMessage state={own} />
                  {own.expense && settlement?.status === "paid" && settlement.expenseId === own.expense.id && (
                    <form action={action}>
                      {scope}
                      <input type="hidden" name="expenseId" value={own.expense.id} />
                      <button className="quiet" name="intent" value="undo" disabled={pending} aria-label={`Cofnij zapłatę: ${label}`}>Cofnij</button>
                    </form>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}

type SheetProps = {
  bill: TermRow["bill"];
  term: BillTerm;
  today: string;
  own: SettleState | undefined;
  action: (form: FormData) => void;
  pending: boolean;
  scope: React.ReactNode;
  options?: PaymentOptions;
};

function PaySheet({ opener, openerClass, label, ...props }: SheetProps & { opener: string; openerClass: "primary" | "secondary"; label: string }) {
  return (
    <BillSheet opener={opener} openerClass={openerClass} openerLabel={`${opener}: ${label}`} title={props.bill.name}
      subtitle={`Termin ${dueLabel(props.term.dueOn, props.today)}`} openInitially={Boolean(props.own?.fieldErrors && !props.own.fieldErrors.expenseId)}>
      <PaymentForm {...props} />
    </BillSheet>
  );
}

/** Any amount, day and source, filled in with the bill's own. */
function PaymentForm({ bill, term, today, own, action, pending, scope, options, heading }: SheetProps & { heading?: string }) {
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (own?.fieldErrors) formRef.current?.querySelector<HTMLElement>("[aria-invalid]")?.focus();
  }, [own]);
  if (!options) return null;
  const { payers, goals, availableMinor } = options;
  const values = own?.values ?? {};
  const errors = own?.fieldErrors;
  const usual = bill.payerId === null || payers.some(({ userId }) => userId === bill.payerId) ? sourceValue(bill.payerId) : "";
  return (
    <form ref={formRef} action={action} className="field-stack bill-sheet-section" aria-label={`Zapłać: ${bill.name}`}>
      {scope}
      {heading && <h3>{heading}</h3>}
      <fieldset key={own?.attempt ?? 0} className="field-stack expense-fields" disabled={pending}>
        <Field field="amount" label="Zapłacona kwota (PLN)" errors={errors}
          hint={bill.lastPaidMinor !== null ? `Ostatnio: ${formatAmount(bill.lastPaidMinor)}` : term.estimated ? "To szacunek. Wpisz kwotę z rachunku." : undefined}>
          {(props) => <span className="expense-amount-input"><input {...props} inputMode="decimal" maxLength={15} required data-autofocus
            defaultValue={values.amount ?? inputAmount(term.amountMinor)} /><span aria-hidden="true">zł</span></span>}
        </Field>
        <Field field="expenseDate" label="Data zapłaty" errors={errors}>
          {(props) => <input {...props} type="date" min="2000-01-01" max={today} required defaultValue={values.expenseDate ?? today} />}
        </Field>
        <Field field="payer" label="Źródło płatności" errors={errors} hint={`We wspólnej puli jest dostępne ${formatAmount(availableMinor)}.`}>
          {(props) => <select {...props} required defaultValue={values.payer ?? usual}>
            <option value="" disabled>Wybierz źródło płatności</option>
            <option value="pool">Ze wspólnej puli</option>
            {payers.map(({ userId, name }) => <option key={userId} value={sourceValue(userId)}>Prywatnie: {name}</option>)}
            {goals.map(({ id, title, reservedMinor }) => <option key={id} value={`goal:${id}`}>Z celu: {title} · {formatAmount(reservedMinor)}</option>)}
          </select>}
        </Field>
      </fieldset>
      <FormMessage state={{ error: own?.error }} />
      <button className="primary" name="intent" value="pay" disabled={pending}>{pending ? "Zapisywanie…" : "Zapisz zapłatę"}</button>
    </form>
  );
}

/** "Ktoś już wpisał ten wydatek": attaches a purchase from the budget, likely ones first. */
function LinkForm({ bill, own, action, pending, scope, options }: SheetProps) {
  if (!options) return null;
  const likely = ({ category }: LinkableExpense) => category === bill.category ? 0 : 1;
  const expenses = [...options.linkable].sort((left, right) => likely(left) - likely(right));
  return (
    <form action={action} className="field-stack bill-sheet-section" aria-label={`Dołącz wydatek: ${bill.name}`}>
      {scope}
      <h3>Wydatek jest już w Budżecie</h3>
      {expenses.length === 0 ? <p className="expense-hint">Nie ma ostatnich wydatków, które można dołączyć.</p> : (
        <>
          <Field key={own?.attempt ?? 0} field="expenseId" label="Wybierz wydatek" errors={own?.fieldErrors}>
            {(props) => <select {...props} required defaultValue="">
              <option value="" disabled>Wybierz z listy</option>
              {expenses.map(({ id, title, amountMinor, expenseDate }) => (
                <option key={id} value={id}>{`${formatAmount(amountMinor)} · ${title} · ${expenseDate.slice(8)}.${expenseDate.slice(5, 7)}`}</option>
              ))}
            </select>}
          </Field>
          <button className="secondary" name="intent" value="link" disabled={pending}>Dołącz do terminu</button>
        </>
      )}
    </form>
  );
}

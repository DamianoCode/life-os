import { randomUUID } from "node:crypto";
import { addDays } from "@/lib/iso-day";
import { dayText } from "@/modules/budget/bills/day-text";
import {
  isFinished, leftToPay, monthRows, nextOpenTerms, paidTerms, versionAt, type Bill, type BillTermRow,
} from "@/modules/budget/bills/schedule";
import type { LinkableExpense } from "@/modules/budget/bills/service";
import { categoryLabels, formatAmount, formatMonth } from "@/modules/budget/plan";
import type { SavingsGoal } from "@/modules/budget/savings";
import { CategoryChip } from "../icons";
import { Money } from "../money";
import { BillForm, EndBill, type Payer } from "./bill-form";
import { BillTerms, type TermRow } from "./bill-terms";
import { billAmount, changeLabel, dueLabel, rhythmLabel } from "./bill-text";

/** What the list of terms needs of each row, with a fresh key for its payment. */
export const termRows = (rows: readonly BillTermRow[]): TermRow[] => rows.map(({ bill, term }) => ({
  bill: { id: bill.id, name: bill.name, category: bill.category, payerId: bill.payerId, lastPaidMinor: paidTerms(bill)[0]?.amountMinor ?? null },
  term, requestKey: randomUUID(),
}));

/** Purchases this old may still belong to an open term: a month before the earliest one. */
export function linkableFrom(bills: readonly Bill[], month: string, today: string) {
  const days = monthRows(bills, month, today).filter(({ term }) => term.settlement === null).map(({ term }) => term.dueOn);
  return days.length === 0 ? null : addDays([...days, today].sort()[0], -31);
}

/** "W tym miesiącu zostało do zapłaty 1 540,00 zł", with what of it is late from earlier months. */
export function BillsTotal({ rows, month, today }: { rows: readonly BillTermRow[]; month: string; today: string }) {
  const left = leftToPay(rows, month);
  const current = month === today.slice(0, 7);
  if (rows.length === 0) return <p className="expense-hint">{current ? "W tym miesiącu nie ma żadnych opłat." : `${formatMonth(month)}: brak opłat.`}</p>;
  if (left.count === 0) return <p className="bills-total">{current ? "W tym miesiącu wszystko zapłacone." : `${formatMonth(month)}: wszystko zapłacone.`}</p>;
  return (
    <div className="bills-total">
      <p>{current ? "W tym miesiącu zostało do zapłaty" : `${formatMonth(month)}: zostało do zapłaty`}{" "}
        <strong>{billAmount(left.totalMinor, left.estimated)}</strong></p>
      {left.earlierMinor > 0n && <p className="bill-overdue">W tym zaległe z wcześniejszych miesięcy: {formatAmount(left.earlierMinor)}</p>}
    </div>
  );
}

function BillCard({ bill, householdId, payers, today }: { bill: Bill; householdId: string; payers: Payer[]; today: string }) {
  const terms = nextOpenTerms(bill, today, 12);
  const finished = isFinished(bill, today);
  const next = terms.find(({ dueOn }) => dueOn >= today);
  const version = versionAt(bill, next?.month ?? terms.at(-1)?.month ?? today.slice(0, 7));
  const planned = bill.versions.filter(({ fromMonth }) => fromMonth > version.fromMonth);
  const history = paidTerms(bill);
  const [last] = history;
  const change = last && changeLabel(last.changeMinor);
  const payer = bill.payerId === null ? "wspólna pula" : payers.find(({ userId }) => userId === bill.payerId)?.name ?? "były domownik";
  return (
    <li className="bill-card" aria-labelledby={`bill-${bill.id}`}>
      <div className="bill-term">
        <CategoryChip category={bill.category} />
        <div className="bill-term-text">
          <h3 id={`bill-${bill.id}`}>{bill.name}</h3>
          <p className="expense-hint">{rhythmLabel(version)}{" · "}{categoryLabels[bill.category]}{" · "}{payer}</p>
        </div>
        <p className="bill-term-amount">{billAmount(version.amountMinor, version.variable)}</p>
      </div>
      <div className="bill-card-facts">
        {next && <p>Następny termin: <strong>{dueLabel(next.dueOn, today)}</strong></p>}
        {planned.map((item) => <p key={item.fromMonth}>Od {formatMonth(item.firstMonth)}: {billAmount(item.amountMinor, item.variable)}, {rhythmLabel(item)}</p>)}
        {bill.lastDay && <p>{finished ? "Zakończona" : "Ostatni dzień:"} {dayText(bill.lastDay, today.slice(0, 4))}</p>}
        {last && <p>Ostatnio {formatAmount(last.amountMinor)}{change && <>, {change}</>}</p>}
        {bill.note && <p className="bill-note">{bill.note}</p>}
      </div>
      {history.length > 0 && (
        <details className="bill-history">
          <summary>Zapłacone rachunki</summary>
          <ul>
            {history.slice(0, 12).map((item) => (
              <li key={item.month}>
                <span>{dayText(item.paidOn, today.slice(0, 4))}<small>{item.payerName ?? "wspólna pula"}</small></span>
                <span><Money amount={item.amountMinor} />{item.changeMinor !== null && item.changeMinor !== 0n && <small>{changeLabel(item.changeMinor)}</small>}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
      <div className="bill-term-actions">
        <BillForm householdId={householdId} requestKey={randomUUID()} payers={payers} today={today} edit={{ bill, terms }} />
        <EndBill householdId={householdId} bill={{ id: bill.id, name: bill.name, revision: bill.revision, lastDay: bill.lastDay }} today={today} />
      </div>
    </li>
  );
}

/** The budget's "Opłaty": what is due in the chosen month, then every bill with its schedule and history. */
export function BillsView({ householdId, bills, month, today, payers, goals, availableMinor, linkable }: {
  householdId: string;
  bills: Bill[];
  month: string;
  today: string;
  payers: Payer[];
  goals: SavingsGoal[];
  availableMinor: bigint;
  linkable: LinkableExpense[];
}) {
  const rows = monthRows(bills, month, today);
  const active = bills.filter((bill) => !isFinished(bill, today));
  const finished = bills.filter((bill) => isFinished(bill, today));
  const card = (bill: Bill) => <BillCard key={bill.id} bill={bill} householdId={householdId} payers={payers} today={today} />;
  return (
    <div className="bills-view" data-tab="oplaty">
      <section className="panel" aria-labelledby="bills-heading">
        <div className="bills-heading">
          <h2 id="bills-heading" tabIndex={-1}>Stałe opłaty</h2>
          <BillForm householdId={householdId} requestKey={randomUUID()} payers={payers} today={today} />
        </div>
        {bills.length === 0 ? (
          <p className="expense-hint">Dodaj czynsz, prąd albo subskrypcje. Zobaczysz, co i kiedy trzeba zapłacić, a „Zapłacone” od razu zapisze wydatek.</p>
        ) : (
          <>
            <BillsTotal rows={rows} month={month} today={today} />
            <BillTerms key={month} householdId={householdId} rows={termRows(rows)} today={today} payers={payers}
              options={{ payers, goals, availableMinor, linkable }} />
          </>
        )}
      </section>
      {active.length > 0 && (
        <section className="panel" aria-labelledby="bills-all-heading">
          <h2 id="bills-all-heading">Wszystkie opłaty</h2>
          <ul className="bill-cards">{active.map(card)}</ul>
        </section>
      )}
      {finished.length > 0 && (
        <details className="panel bills-finished">
          <summary>Zakończone ({finished.length})</summary>
          <ul className="bill-cards">{finished.map(card)}</ul>
        </details>
      )}
    </div>
  );
}

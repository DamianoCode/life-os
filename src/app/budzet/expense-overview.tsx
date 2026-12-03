import { randomUUID } from "node:crypto";
import Link from "next/link";
import type { ExpenseAdjustmentRow } from "@/modules/budget/expenses";
import type { BudgetPlan } from "@/modules/budget/service";
import { categoryLabels, formatAmount, formatMonth } from "@/modules/budget/plan";
import { ExpenseAdjustmentForm } from "./expense-adjustment-form";

const dayFormat = new Intl.DateTimeFormat("pl-PL", { day: "numeric", month: "long", timeZone: "UTC" });
const fullDayFormat = new Intl.DateTimeFormat("pl-PL", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

function Difference({ amount }: { amount: bigint }) {
  return <span className={amount > 0n ? "expense-over-limit" : undefined}>
    {amount > 0n ? "+" : ""}{formatAmount(amount)}
  </span>;
}

function Day({ date, withYear = false }: { date: string; withYear?: boolean }) {
  return <time dateTime={date}>{(withYear ? fullDayFormat : dayFormat).format(new Date(date))}</time>;
}

export function getExpenseComparison({ expenses, monthAdjustments, limits }: Pick<BudgetPlan, "expenses" | "monthAdjustments" | "limits">) {
  const totalsByCategory = new Map<string, bigint>();
  const add = (category: string, amount: bigint) => totalsByCategory.set(category, (totalsByCategory.get(category) ?? 0n) + amount);
  for (const expense of expenses) add(expense.category, expense.amountMinor);
  for (const adjustment of monthAdjustments) add(adjustment.category, -adjustment.amountMinor);
  const comparison = limits.map(({ category, amount }) => ({
    category, limit: amount, spent: totalsByCategory.get(category) ?? 0n,
  }));
  const totalSpent = comparison.reduce((total, item) => total + item.spent, 0n);
  const totalLimit = comparison.reduce((total, item) => total + item.limit, 0n);
  const totalAdjusted = monthAdjustments.reduce((total, item) => total + item.amountMinor, 0n);
  return { comparison, totalSpent, totalLimit, totalAdjusted };
}

export const expenseAnchor = (expenseId: string) => `wydatek-${expenseId}`;

function sourceLabel(payerName: string | null) {
  return payerName ?? "Ze wspólnej puli";
}

function AdjustmentNotes({ expense, month }: { expense: BudgetPlan["expenses"][number]; month: string }) {
  const refunds = expense.adjustments.filter(({ kind }) => kind === "refund");
  const cancellation = expense.adjustments.find(({ kind }) => kind === "cancellation");
  const refunded = refunds.reduce((total, item) => total + item.amountMinor, 0n);
  if (!cancellation && refunds.length === 0) return null;

  return (
    <ul className="expense-adjustments">
      {refunds.map((refund) => (
        <li key={refund.id}>
          Zwrot {formatAmount(refund.amountMinor)} · <Day date={refund.date} withYear={refund.date.slice(0, 7) !== month} />
          {refund.date.slice(0, 7) !== month && <> · liczony w budżecie: {formatMonth(refund.date.slice(0, 7))}</>}
        </li>
      ))}
      {cancellation ? (
        <li className="expense-adjustment-state">
          Anulowano jako błędny wpis{cancellation.reason && <> · Powód: {cancellation.reason}</>}
        </li>
      ) : (
        <li className="expense-adjustment-state">
          {refunded >= expense.amountMinor
            ? "Zwrócono w całości"
            : `Zwrócono ${formatAmount(refunded)} z ${formatAmount(expense.amountMinor)} · do zwrotu pozostaje ${formatAmount(expense.amountMinor - refunded)}`}
        </li>
      )}
    </ul>
  );
}

function EarlierPurchaseRefund({ adjustment, householdId }: { adjustment: ExpenseAdjustmentRow; householdId: string }) {
  const purchaseMonth = adjustment.expenseDate.slice(0, 7);
  const href = `/budzet?dom=${encodeURIComponent(householdId)}&miesiac=${purchaseMonth}#${expenseAnchor(adjustment.expenseId)}`;
  return (
    <li>
      <div className="expense-item">
        <div>
          <p>Zwrot: {adjustment.title}</p>
          <p className="expense-hint">
            <Day date={adjustment.date} />{" · "}{categoryLabels[adjustment.category]}{" · "}{sourceLabel(adjustment.payerName)}
          </p>
          <p className="expense-hint">
            <Link className="expense-origin-link" href={href}>
              Zakup z <Day date={adjustment.expenseDate} withYear /> w budżecie na {formatMonth(purchaseMonth)}
            </Link>
          </p>
        </div>
        <span>{formatAmount(-adjustment.amountMinor)}</span>
      </div>
    </li>
  );
}

export function ExpenseOverview({ householdId, month, today, expenses, monthAdjustments, revision, totals }:
  Pick<BudgetPlan, "expenses" | "monthAdjustments" | "revision"> & {
    householdId: string;
    month: string;
    today: string;
    totals: ReturnType<typeof getExpenseComparison>;
  }) {
  const { comparison, totalSpent, totalLimit, totalAdjusted } = totals;
  // Events for purchases from this month are already shown on the purchase row. Cancellations take effect
  // on the purchase date, so only refunds can reach this month from an earlier purchase.
  const earlierPurchaseRefunds = monthAdjustments.filter(({ kind, expenseDate }) => kind === "refund" && !expenseDate.startsWith(month));
  return (
    <div className="expense-overview">
      <section aria-labelledby="expense-comparison">
        <h2 id="expense-comparison">Wydatki a plan</h2>
        <div className="expense-table-wrap" role="region" aria-label="Porównanie limitów i wydatków" tabIndex={0}>
          <table className="expense-table">
            <thead>
              <tr><th scope="col">Kategoria</th><th scope="col">Limit</th><th scope="col">Wydatki netto</th><th scope="col">Różnica</th></tr>
            </thead>
            <tbody>
              {comparison.map(({ category, limit, spent }) => (
                <tr key={category}>
                  <th scope="row">{categoryLabels[category]}</th>
                  <td>{revision ? formatAmount(limit) : "—"}</td>
                  <td>{formatAmount(spent)}</td>
                  <td>{revision ? <Difference amount={spent - limit} /> : "—"}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">Razem</th>
                <td>{revision ? formatAmount(totalLimit) : "—"}</td>
                <td>{formatAmount(totalSpent)}</td>
                <td>{revision ? <Difference amount={totalSpent - totalLimit} /> : "—"}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="expense-hint">
          Wydatki netto to zakupy z tego miesiąca pomniejszone o zwroty otrzymane w tym miesiącu.
          Anulowany błędny wpis nie liczy się w miesiącu zakupu.
          {totalAdjusted > 0n && ` Zwroty i anulowania w tym miesiącu: ${formatAmount(-totalAdjusted)}.`}
          {revision > 0 && " Różnica = wydatki netto − limit. Znak plus oznacza przekroczony limit."}
        </p>
      </section>
      <section aria-labelledby="expense-history">
        <h2 id="expense-history">Wydatki miesiąca</h2>
        {expenses.length === 0 && earlierPurchaseRefunds.length === 0 && (
          <p className="empty">W tym miesiącu nie zapisano jeszcze wydatków.</p>
        )}
        {expenses.length > 0 && (
          <ul className="expense-list">
            {expenses.map((expense) => {
              const canceled = expense.adjustments.some(({ kind }) => kind === "cancellation");
              const refunded = expense.adjustments.reduce((total, item) => total + (item.kind === "refund" ? item.amountMinor : 0n), 0n);
              const remaining = canceled ? 0n : expense.amountMinor - refunded;
              return (
                <li key={expense.id} id={expenseAnchor(expense.id)} className={canceled ? "expense-canceled" : undefined}>
                  <div className="expense-item">
                    <div>
                      <p><span>{expense.title}</span>{canceled && <span className="expense-badge">Anulowany</span>}</p>
                      <p className="expense-hint">
                        <Day date={expense.expenseDate} />
                        {" · "}{categoryLabels[expense.category]}{" · "}{sourceLabel(expense.payerName)}
                      </p>
                    </div>
                    <span>{formatAmount(expense.amountMinor)}</span>
                  </div>
                  <AdjustmentNotes expense={expense} month={month} />
                  <ExpenseAdjustmentForm key={expense.id} householdId={householdId} expenseId={expense.id} title={expense.title}
                    expenseDate={expense.expenseDate} payerName={expense.payerName} remainingMinor={remaining} today={today}
                    canRefund={remaining > 0n} canCancel={!canceled && expense.adjustments.length === 0}
                    refundKey={randomUUID()} cancelKey={randomUUID()} />
                </li>
              );
            })}
          </ul>
        )}
        {earlierPurchaseRefunds.length > 0 && (
          <>
            <h3 className="expense-subheading">Zwroty za wcześniejsze zakupy</h3>
            <ul className="expense-list">
              {earlierPurchaseRefunds.map((adjustment) => (
                <EarlierPurchaseRefund key={adjustment.id} adjustment={adjustment} householdId={householdId} />
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}

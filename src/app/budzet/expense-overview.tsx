import { randomUUID } from "node:crypto";
import Link from "next/link";
import type { getExpenseComparison } from "@/modules/budget/comparison";
import type { ExpenseAdjustmentRow } from "@/modules/budget/expenses";
import type { BudgetPlan } from "@/modules/budget/service";
import type { ExpenseTrendMonth } from "@/modules/budget/trend";
import { categoryLabels, formatAmount, formatMonth, type CategoryCode } from "@/modules/budget/plan";
import { CategoryChip } from "../icons";
import { PersonBadge, type Person } from "../person";
import { Money } from "../money";
import { barShare } from "@/modules/budget/summary";
import { ExpenseAdjustmentForm } from "./expense-adjustment-form";
import { ExpenseRow } from "./expense-row";
import { isCanceled, matchesFilter, matchesRefundFilter, netAmount, type ExpenseFilter } from "./expense-filter";
export { parseExpenseFilter, type ExpenseFilter } from "./expense-filter";
import { ExpenseTrend } from "./expense-trend";

const dayFormat = new Intl.DateTimeFormat("pl-PL", { day: "numeric", month: "long", timeZone: "UTC" });
const fullDayFormat = new Intl.DateTimeFormat("pl-PL", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

function Difference({ amount }: { amount: bigint }) {
  return <span className={amount > 0n ? "expense-over-limit" : undefined}>
    {amount > 0n ? "+" : ""}{formatAmount(amount)}
  </span>;
}

/** Share of the limit at which a category is shown as close to its limit. */
const nearLimitPercent = 85;

function CategoryProgress({ category, limit, spent, hasPlan }: { category: CategoryCode; limit: bigint; spent: bigint; hasPlan: boolean }) {
  const label = categoryLabels[category];
  const remaining = limit - spent;
  const share = barShare(spent, limit);
  const tone = !hasPlan ? "none" : remaining < 0n ? "over" : remaining === 0n && limit > 0n ? "full"
    : limit > 0n && share >= nearLimitPercent ? "near" : "ok";
  return (
    <li className={`category-row category-${tone}`} data-category={category}>
      <CategoryChip category={category} />
      <div className="category-row-head">
        <span className="category-name">{label}</span>
        <span className="category-state">
          {tone === "none" ? <>wydano <strong><Money amount={spent} /></strong></>
            : tone === "over" ? <>ponad limit o <strong><Money amount={-remaining} /></strong></>
            : tone === "full" ? <>limit wykorzystany</>
            : <>{tone === "near" ? "blisko limitu · " : ""}zostało <strong><Money amount={remaining} /></strong></>}
        </span>
      </div>
      {hasPlan && (
        <div className="category-bar">
          {tone === "over"
            ? <><span style={{ width: `${barShare(limit, spent)}%` }} /><span className="category-bar-over" /></>
            : <span style={{ width: `${share}%` }} />}
        </div>
      )}
      {hasPlan && <p className="category-scale">{formatAmount(spent)} z {formatAmount(limit)}</p>}
    </li>
  );
}

function Day({ date, withYear = false }: { date: string; withYear?: boolean }) {
  return <time dateTime={date}>{(withYear ? fullDayFormat : dayFormat).format(new Date(date))}</time>;
}

export const expenseAnchor = (expenseId: string) => `wydatek-${expenseId}`;

function sourceLabel(payerName: string | null, goalTitle: string | null = null) {
  return payerName ?? (goalTitle ? `Z celu: ${goalTitle}` : "Ze wspólnej puli");
}

const weekdayFormat = new Intl.DateTimeFormat("pl-PL", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

function PayerAvatar({ payerName, payerId, goalTitle, people }: {
  payerName: string | null;
  payerId: string | null;
  goalTitle: string | null;
  people: Person[];
}) {
  if (payerName) return <PersonBadge people={people} userId={payerId} name={payerName} size="sm" />;
  return (
    <span className="payer-avatar payer-avatar-pool" aria-hidden="true">
      <svg viewBox="0 0 20 20" width="18" height="18" focusable="false">
        {goalTitle
          ? <path d="M6.5 3.5h7M6 5.5h8c.6 1.2 2 2 2 4v5.5c0 1-.8 1.8-1.8 1.8H5.8c-1 0-1.8-.8-1.8-1.8V9.5c0-2 1.4-2.8 2-4z M4.5 12h11"
            fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          : <path d="M3.5 9 10 3.5 16.5 9M5.5 7.5v8.5h9V7.5M8.5 16v-4h3v4"
            fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />}
      </svg>
    </span>
  );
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

/** Every category against its limit; the visual list is for sighted readers, the table for screen readers. */
export function CategoryComparison({ totals, revision }: { totals: ReturnType<typeof getExpenseComparison>; revision: number }) {
  const { comparison, totalSpent, totalLimit, totalAdjusted } = totals;
  return (
      <section className="panel category-panel" aria-labelledby="expense-comparison">
        <div className="panel-heading">
          <h2 id="expense-comparison" tabIndex={-1}>Wydatki a plan</h2>
          <span>{revision ? `${formatAmount(totalSpent)} z ${formatAmount(totalLimit)}` : "bez planu"}</span>
        </div>
        <ul className="category-list" aria-hidden="true">
          {comparison.map(({ category, limit, spent }) => (
            <CategoryProgress key={category} category={category} limit={limit} spent={spent} hasPlan={revision > 0} />
          ))}
        </ul>
        <div className="sr-only"><table>
          <caption>Porównanie limitów i wydatków. Różnica to wydatki netto minus limit; znak plus oznacza przekroczony limit.</caption>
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
        </table></div>
        {totalAdjusted > 0n && (
          <p className="expense-hint category-hint">
            Wydatki netto to zakupy minus zwroty otrzymane w tym miesiącu. Zwroty i anulowania: {formatAmount(-totalAdjusted)}.
          </p>
        )}
      </section>
  );
}

export function ExpenseHistory({ householdId, month, today, expenses, monthAdjustments, trend, payers, filter }:
  Pick<BudgetPlan, "expenses" | "monthAdjustments"> & {
    householdId: string;
    month: string;
    today: string;
    trend: ExpenseTrendMonth[];
    /** Names of current members, in a stable order that picks each person's avatar colour. */
    payers: Person[];
    filter: ExpenseFilter;
  }) {
  // Events for purchases from this month are already shown on the purchase row. Cancellations take effect
  // on the purchase date, so only refunds can reach this month from an earlier purchase.
  const earlierPurchaseRefunds = monthAdjustments.filter(({ kind, expenseDate }) => kind === "refund" && !expenseDate.startsWith(month))
    .filter((refund) => matchesRefundFilter(refund, filter));
  const filterHref = (value?: string) =>
    `/budzet?dom=${encodeURIComponent(householdId)}&miesiac=${month}${value ? `&platnik=${encodeURIComponent(value)}` : ""}#expense-history`;
  // Members first, then former members who still appear as payers this month; colours follow this order.
  const people: Person[] = [...payers];
  for (const { payerId, payerName } of [...expenses, ...monthAdjustments]) {
    if (payerId && payerName && !people.some(({ userId }) => userId === payerId)) people.push({ userId: payerId, name: payerName });
  }
  // Counts leave out entries cancelled as mistakes; the rows stay listed with their "Anulowany" badge.
  const count = (target: ExpenseFilter) => expenses.filter((expense) => !isCanceled(expense) && matchesFilter(expense, target)).length;
  const filters = [
    { key: "all", label: "Wszystkie", href: filterHref(), count: count({ kind: "all" }), current: filter.kind === "all" },
    ...people.map(({ userId, name }) => ({
      key: `payer:${userId}`, label: name, person: userId, href: filterHref(`osoba:${userId}`),
      count: count({ kind: "payer", id: userId }), current: filter.kind === "payer" && filter.id === userId,
    })),
    { key: "pool", label: "Wspólna pula", href: filterHref("pula"), count: count({ kind: "pool" }), current: filter.kind === "pool" },
    { key: "goal", label: "Z celów", href: filterHref("cel"), count: count({ kind: "goal" }), current: filter.kind === "goal" },
  ].filter(({ count, key, current }) => key === "all" || current || count > 0);
  const visible = expenses.filter((expense) => matchesFilter(expense, filter));
  const days: { date: string; items: typeof expenses; total: bigint }[] = [];
  for (const expense of visible) {
    const last = days.at(-1);
    const day = last?.date === expense.expenseDate ? last : { date: expense.expenseDate, items: [], total: 0n };
    if (day !== last) days.push(day);
    day.items.push(expense);
    day.total += netAmount(expense);
  }
  return (
    <div className="expense-overview" data-tab="wydatki">
      <section className="panel ledger-panel" aria-labelledby="expense-history">
        <h2 id="expense-history">Wydatki miesiąca</h2>
        {expenses.length > 0 && (
          <nav className="expense-filters" aria-label="Kto zapłacił">
            {filters.map(({ key, label, href, count, current, ...rest }) => (
              <Link key={key} href={href} aria-current={current ? "true" : undefined} scroll={false}>
                {"person" in rest && <PersonBadge people={people} userId={rest.person} name={label} size="sm" />}
                {label}<span>{count}</span>
              </Link>
            ))}
          </nav>
        )}
        {expenses.length === 0 && earlierPurchaseRefunds.length === 0 && (
          <p className="empty">W tym miesiącu nie zapisano jeszcze wydatków.</p>
        )}
        {expenses.length > 0 && visible.length === 0 && <p className="empty">Brak wydatków dla tego filtra.</p>}
        {days.map(({ date, items, total }) => (
          <div key={date} className="expense-day">
            <h3 className="expense-day-heading">
              <time dateTime={date}>{weekdayFormat.format(new Date(date))}</time>
              <span><span className="sr-only">Suma dnia: </span><Money amount={total} /></span>
            </h3>
            <ul className="expense-list">
              {items.map((expense) => {
                const canceled = isCanceled(expense);
                const refunded = expense.adjustments.reduce((total, item) => total + (item.kind === "refund" ? item.amountMinor : 0n), 0n);
                const remaining = canceled ? 0n : expense.amountMinor - refunded;
                return (
                  <li key={expense.id} id={expenseAnchor(expense.id)} className={canceled ? "expense-canceled" : undefined}>
                    <ExpenseRow id={expense.id} summary={<>
                        <span className="expense-glyph">
                          <CategoryChip category={expense.category} />
                          <PayerAvatar payerName={expense.payerName} payerId={expense.payerId} goalTitle={expense.goalTitle} people={people} />
                        </span>
                        <span className="expense-row-text">
                          <span className="expense-row-title"><span>{expense.title}</span>{canceled && <span className="expense-badge">Anulowany</span>}</span>
                          <span className="expense-hint">{categoryLabels[expense.category]}{" · "}{sourceLabel(expense.payerName, expense.goalTitle)}</span>
                        </span>
                        <span className="expense-row-amount"><Money amount={expense.amountMinor} /></span>
                        <svg className="icon expense-row-chevron" viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false">
                          <path d="M5.5 8 10 12.5 14.5 8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      </>}>
                      <div className="expense-row-panel">
                        <p className="expense-hint">Zakup z <Day date={expense.expenseDate} withYear /></p>
                        <ExpenseAdjustmentForm key={expense.id} householdId={householdId} expenseId={expense.id} title={expense.title}
                          expenseDate={expense.expenseDate} payerName={expense.payerName} remainingMinor={remaining} today={today}
                          canRefund={remaining > 0n} canCancel={!canceled && expense.adjustments.length === 0}
                          refundKey={randomUUID()} cancelKey={randomUUID()} />
                      </div>
                    </ExpenseRow>
                    <AdjustmentNotes expense={expense} month={month} />
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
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
      <aside className="panel trend-panel"><ExpenseTrend key={householdId} householdId={householdId} months={trend} currentMonth={today.slice(0, 7)} /></aside>
    </div>
  );
}

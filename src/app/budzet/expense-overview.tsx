import type { BudgetPlan } from "@/modules/budget/service";
import { categoryLabels, formatAmount } from "@/modules/budget/plan";

const dayFormat = new Intl.DateTimeFormat("pl-PL", { day: "numeric", month: "long", timeZone: "UTC" });

function Difference({ amount }: { amount: bigint }) {
  return <span className={amount > 0n ? "expense-over-limit" : undefined}>
    {amount > 0n ? "+" : ""}{formatAmount(amount)}
  </span>;
}

export function getExpenseComparison({ expenses, limits }: Pick<BudgetPlan, "expenses" | "limits">) {
  const totalsByCategory = new Map<string, bigint>();
  for (const expense of expenses) {
    totalsByCategory.set(expense.category, (totalsByCategory.get(expense.category) ?? 0n) + expense.amountMinor);
  }
  const comparison = limits.map(({ category, amount }) => ({
    category, limit: amount, spent: totalsByCategory.get(category) ?? 0n,
  }));
  const totalSpent = comparison.reduce((total, item) => total + item.spent, 0n);
  const totalLimit = comparison.reduce((total, item) => total + item.limit, 0n);
  return { comparison, totalSpent, totalLimit };
}

export function ExpenseOverview({ expenses, revision, totals }: Pick<BudgetPlan, "expenses" | "revision"> & {
  totals: ReturnType<typeof getExpenseComparison>;
}) {
  const { comparison, totalSpent, totalLimit } = totals;
  return (
    <div className="expense-overview">
      <section aria-labelledby="expense-comparison">
        <h2 id="expense-comparison">Wydatki a plan</h2>
        <div className="expense-table-wrap" role="region" aria-label="Porównanie limitów i wydatków" tabIndex={0}>
          <table className="expense-table">
            <thead>
              <tr><th scope="col">Kategoria</th><th scope="col">Limit</th><th scope="col">Wydano</th><th scope="col">Różnica</th></tr>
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
        {revision > 0 && <p className="expense-hint">Różnica = wydatki − limit. Znak plus oznacza przekroczony limit.</p>}
      </section>
      <section aria-labelledby="expense-history">
        <h2 id="expense-history">Wydatki miesiąca</h2>
        {expenses.length === 0 ? <p className="empty">W tym miesiącu nie zapisano jeszcze wydatków.</p> : (
          <ul className="expense-list">
            {expenses.map((expense) => (
              <li key={expense.id}>
                <div>
                  <p>{expense.title}</p>
                  <p className="expense-hint">
                    <time dateTime={expense.expenseDate}>{dayFormat.format(new Date(expense.expenseDate))}</time>
                    {" · "}{categoryLabels[expense.category]}{" · "}{expense.payerName ?? "Ze wspólnej puli"}
                  </p>
                </div>
                <span>{formatAmount(expense.amountMinor)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

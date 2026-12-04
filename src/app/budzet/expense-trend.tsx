"use client";

import Link from "next/link";
import { useState } from "react";
import { categoryCodes, categoryLabels, formatMonth, monthSchema, type CategoryCode } from "@/modules/budget/plan";
import type { ExpenseTrendMonth } from "@/modules/budget/trend";
import { Money } from "../money";

const shortMonth = new Intl.DateTimeFormat("pl-PL", { month: "short", timeZone: "UTC" });

function percentage(value: bigint, range: bigint) {
  return range === 0n ? 0 : Number(value * 10_000n / range) / 100;
}

export function ExpenseTrend({ householdId, months, currentMonth }: {
  householdId: string;
  months: ExpenseTrendMonth[];
  currentMonth: string;
}) {
  const [category, setCategory] = useState<CategoryCode | "all">("all");
  const points = months.map(({ month, categories }) => {
    const amounts = Object.values(categories);
    const amount = category === "all"
      ? amounts.length ? amounts.reduce((sum, item) => sum + item, 0n) : undefined
      : categories[category];
    return { month, amount };
  });
  const max = points.reduce((top, { amount }) => amount !== undefined && amount > top ? amount : top, 0n);
  const min = points.reduce((bottom, { amount }) => amount !== undefined && amount < bottom ? amount : bottom, 0n);
  const range = max - min;
  // Both signs use the same scale. The zero line moves with the visible range.
  const zero = range === 0n ? 100 : percentage(max, range);

  return (
    <section aria-labelledby="expense-trend">
      <div className="expense-trend-heading field-stack">
        <h2 id="expense-trend">Trend wydatków netto</h2>
        <label>
          Kategoria trendu
          <select value={category} onChange={(event) => setCategory(event.target.value as CategoryCode | "all")}>
            <option value="all">Razem</option>
            {categoryCodes.map((code) => <option key={code} value={code}>{categoryLabels[code]}</option>)}
          </select>
        </label>
      </div>
      <div className="expense-trend-chart" aria-hidden="true">
        <span className="expense-trend-zero" style={{ top: `${zero}%` }}>0</span>
        {points.map(({ month, amount }) => {
          const value = amount ?? 0n;
          const positive = value >= 0n;
          const barHeight = percentage(positive ? value : -value, range);
          return (
            <div className="expense-trend-column" key={month}>
              {amount !== undefined && (
                <span className={positive ? "expense-trend-bar" : "expense-trend-bar expense-trend-bar-negative"}
                  style={{ top: `${positive ? zero - barHeight : zero}%`, height: `${barHeight}%` }} />
              )}
              <span className="expense-trend-month">{shortMonth.format(new Date(`${month}-01T00:00:00Z`))}</span>
            </div>
          );
        })}
      </div>
      <table className="expense-table">
        <caption className="sr-only">Trend wydatków netto — {category === "all" ? "Razem" : categoryLabels[category]}</caption>
        <thead><tr><th scope="col">Miesiąc</th><th scope="col">Wydatki netto</th></tr></thead>
        <tbody>
          {points.map(({ month, amount }) => (
            <tr key={month}>
              <th scope="row">
                {monthSchema.safeParse(month).success ? (
                  <Link className="section-link" prefetch={false} href={`/budzet?dom=${encodeURIComponent(householdId)}&miesiac=${month}#expense-comparison`}>
                    {formatMonth(month)}
                  </Link>
                ) : formatMonth(month)}
                {month === currentMonth && <span className="expense-trend-current">W trakcie</span>}
              </th>
              <td>{amount === undefined ? "Brak zapisów" : <Money amount={amount} />}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

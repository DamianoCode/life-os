import { sql } from "drizzle-orm";
import { asUser } from "../../db/database";
import { validateCalendarRange } from "../calendar/range";
import type { CalendarItem } from "../calendar/types";
import { BudgetAccessError } from "./access";

export async function listExpenseCalendarItems(
  userId: string, householdId: string, from: string, to: string,
): Promise<Extract<CalendarItem, { kind: "expenses" }>[]> {
  validateCalendarRange(from, to);
  const rows = await asUser(userId, async (tx) => {
    const access = await tx.execute<{ member: boolean }>(sql`select public.is_household_member(${householdId}) as member`);
    if (!access.rows[0]?.member) throw new BudgetAccessError();

    // The existing adjustment reader enforces membership without exposing ledger tables to life_app.
    const result = await tx.execute<{ date: string; totalMinor: string; count: number }>(sql`
      with cancellations as materialized (
        select adjustment.expense_id
        from generate_series(
          date_trunc('month', ${from}::date::timestamp),
          date_trunc('month', ${to}::date::timestamp),
          interval '1 month'
        ) as month(start)
        cross join lateral public.read_household_expense_adjustments(${householdId}, month.start::date) as adjustment
        where adjustment.kind = 'cancellation'
      )
      select to_char(expense.expense_date, 'YYYY-MM-DD') as date,
        sum(expense.amount_minor)::text as "totalMinor", count(*)::int as count
      from public.expenses as expense
      where expense.household_id = ${householdId}
        and expense.expense_date between ${from}::date and ${to}::date
        and not exists (select 1 from cancellations where cancellations.expense_id = expense.id)
      group by expense.expense_date
      order by expense.expense_date
    `);
    return result.rows;
  }, { accessMode: "read only" });

  const dom = encodeURIComponent(householdId);
  return rows.map(({ date, totalMinor, count }) => ({
    kind: "expenses", id: `expenses:${date}`, date, time: null, title: "Wydatki", private: false,
    href: `/budzet?dom=${dom}&miesiac=${date.slice(0, 7)}&widok=wydatki`, totalMinor, count,
  }));
}

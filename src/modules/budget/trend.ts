import { sql } from "drizzle-orm";
import { asUser, type AppTransaction } from "../../db/database";
import { monthSchema, type CategoryCode } from "./plan";
import { BudgetAccessError } from "./access";
import { expenseTrendMonths, expenseTrendRange } from "./trend-period";

export { expenseTrendMonths, trendLength } from "./trend-period";

/** Missing category: no operations in that month. `0n`: operations that net to zero. */
export type ExpenseTrendMonth = { month: string; categories: Partial<Record<CategoryCode, bigint>> };

export type ExpenseTrendScope = { householdId: string; month: string; currentMonth: string };

type TrendRow = { member: boolean; month: string | null; category: CategoryCode | null; amountMinor: string | null };

/** Reads the trend inside the caller's transaction, e.g. the budget's read-only repeatable-read snapshot. */
export async function readExpenseTrendInTransaction(
  tx: AppTransaction, { householdId, month, currentMonth }: ExpenseTrendScope,
): Promise<ExpenseTrendMonth[]> {
  if (!monthSchema.safeParse(month).success || !monthSchema.safeParse(currentMonth).success) {
    throw new RangeError("Invalid trend month");
  }
  const months = expenseTrendMonths(month, currentMonth);
  const { from, until } = expenseTrendRange(months);

  const { rows } = await tx.execute<TrendRow>(sql`
    select access.member, trend.month, trend.category, trend.amount_minor::text as "amountMinor"
    from (select public.is_household_member(${householdId}) as member) as access
    left join lateral public.read_household_expense_trend(${householdId}, ${from}::date, ${until}::date) as trend
      on access.member
  `);
  if (!rows[0]?.member) throw new BudgetAccessError();

  const trend = months.map((key): ExpenseTrendMonth => ({ month: key, categories: {} }));
  const byMonth = new Map(trend.map((entry) => [entry.month, entry.categories]));
  for (const row of rows) {
    if (row.month === null || row.category === null || row.amountMinor === null) continue;
    const categories = byMonth.get(row.month);
    if (!categories) throw new Error(`Trend row outside of the requested period: ${row.month}`);
    categories[row.category] = BigInt(row.amountMinor);
  }
  return trend;
}

export function readExpenseTrend(userId: string, scope: ExpenseTrendScope): Promise<ExpenseTrendMonth[]> {
  return asUser(userId, (tx) => readExpenseTrendInTransaction(tx, scope), { accessMode: "read only" });
}

import { and, desc, eq, gte, lt, sql } from "drizzle-orm";
import { asUser, type AppTransaction } from "../../db/database";
import { expenses } from "../../db/expense-schema";
import type { CategoryCode } from "./plan";

export type ExpenseCommand = {
  householdId: string;
  requestKey: string;
  title: string;
  category: CategoryCode;
  amountMinor: bigint;
  expenseDate: string;
} & (
  | { source?: "private"; payerId: string; goalId?: never }
  | { source: "pool"; payerId?: never; goalId?: never }
  // Spends the goal's reservation and the pool cash in one transaction; a retry never releases twice.
  | { source: "goal"; goalId: string; payerId?: never }
);

export type ExpenseResult = "saved" | "conflict" | "forbidden" | "payer_unavailable" | "insufficient_pool_balance" | "invalid"
  | "insufficient_goal_reservation" | "goal_not_found";

type ExpenseAdjustmentCommand = {
  householdId: string;
  expenseId: string;
  requestKey: string;
} & (
  { kind: "refund"; amountMinor: bigint; date: string; reason?: never }
  | { kind: "cancellation"; reason: string; amountMinor?: never; date?: never }
);

type ExpenseAdjustmentResult = "saved" | "conflict" | "forbidden" | "not_found" | "invalid" | "invalid_date"
  | "already_cancelled" | "has_refunds" | "refund_limit";

export async function recordExpense(userId: string, expense: ExpenseCommand) {
  return asUser(userId, (tx) => recordExpenseInTx(tx, expense));
}

/**
 * `record_household_expense` inside the caller's transaction (which set the user), e.g. together with settling
 * shopping list items. All its rules apply unchanged: membership, pool and goal balances, payer, idempotency.
 */
export async function recordExpenseInTx(tx: AppTransaction, expense: ExpenseCommand): Promise<ExpenseResult> {
  const { rows } = await tx.execute<{ result: ExpenseResult }>(sql`
    select public.record_household_expense(
      ${expense.householdId}, ${expense.requestKey}::uuid, ${expense.title},
      ${expense.category}::public.budget_category, ${expense.amountMinor}::bigint,
      ${expense.expenseDate}::date, ${expense.source ?? "private"}, ${expense.payerId ?? null},
      ${expense.goalId ?? null}::uuid
    ) as result
  `);
  const result = rows[0]?.result;
  if (!result) throw new Error("Missing expense command result");
  return result;
}

/** The expense the current user's purchase with this idempotency key created, or `null` before it exists. */
export async function purchaseExpenseId(tx: AppTransaction, householdId: string, requestKey: string): Promise<string | null> {
  const { rows } = await tx.execute<{ id: string | null }>(sql`
    select public.household_purchase_expense_id(${householdId}, ${requestKey}::uuid) as id
  `);
  return rows[0]?.id ?? null;
}

export type ExpenseLabel = { title: string; amountMinor: bigint; cancelled: boolean };

/**
 * Description, purchase amount and whether the purchase was cancelled, for expenses other modules point at (e.g. the
 * shopping list's settled items). Refunds do not change it: the amount is the purchase amount.
 */
export async function readExpenseLabels(tx: AppTransaction, householdId: string, expenseIds: readonly string[]) {
  const labels = new Map<string, ExpenseLabel>();
  if (expenseIds.length === 0) return labels;
  const { rows } = await tx.execute<{ expense_id: string; title: string; amount_minor: string; cancelled: boolean }>(sql`
    select expense_id, title, amount_minor, cancelled
    from public.read_household_expense_labels(${householdId}, ${`{${[...new Set(expenseIds)].join(",")}}`}::uuid[])
  `);
  for (const row of rows) labels.set(row.expense_id, { title: row.title, amountMinor: BigInt(row.amount_minor), cancelled: row.cancelled });
  return labels;
}

export type PurchaseFacts = { title: string; day: string; cancelled: boolean };

/** Title, day and whether it was cancelled, for expenses whose receipt prices are kept. A refund changes none of them. */
export async function readPurchases(tx: AppTransaction, householdId: string, expenseIds: readonly string[]): Promise<Map<string, PurchaseFacts>> {
  if (expenseIds.length === 0) return new Map();
  const { rows } = await tx.execute<{ id: string } & PurchaseFacts>(sql`
    select x.id, x.title, to_char(x.expense_date, 'YYYY-MM-DD') as day, l.cancelled
    from public.read_household_expense_labels(${householdId}, ${`{${[...new Set(expenseIds)].join(",")}}`}::uuid[]) as l
    join public.expenses as x on x.household_id = ${householdId} and x.id = l.expense_id
  `);
  return new Map(rows.map(({ id, title, day, cancelled }) => [id, { title, day, cancelled }]));
}

/** Who paid each private purchase, by user id; pool and goal purchases have no entry. */
async function readPayerIds(tx: AppTransaction, householdId: string, expenseIds: string[]) {
  if (expenseIds.length === 0) return new Map<string, string>();
  const { rows } = await tx.execute<{ expense_id: string; payer_user_id: string }>(sql`
    select expense_id, payer_user_id
    from public.read_household_expense_payers(${householdId}, ${`{${expenseIds.join(",")}}`}::uuid[])
  `);
  return new Map(rows.map(({ expense_id, payer_user_id }) => [expense_id, payer_user_id]));
}

export async function listMonthExpenses(tx: AppTransaction, householdId: string, month: string) {
  const start = `${month}-01`;
  const rows = await tx.select({
    id: expenses.id,
    category: expenses.category,
    title: expenses.title,
    amountMinor: expenses.amountMinor,
    expenseDate: expenses.expenseDate,
    payerName: expenses.payerName,
  }).from(expenses).where(and(
    eq(expenses.householdId, householdId),
    gte(expenses.expenseDate, start),
    lt(expenses.expenseDate, sql`(${start}::date + interval '1 month')::date`),
  )).orderBy(desc(expenses.expenseDate), desc(expenses.id));
  // A purchase without a payer was paid from the pool, either from its available part or from a goal reservation.
  const { rows: goals } = await tx.execute<{ expense_id: string; goal_title: string }>(sql`
    select expense_id, goal_title
    from public.read_household_expense_goals(${householdId}, ${start}::date, (${start}::date + interval '1 month')::date)
  `);
  const goalTitles = new Map(goals.map(({ expense_id, goal_title }) => [expense_id, goal_title]));
  const payerIds = await readPayerIds(tx, householdId, rows.map(({ id }) => id));
  return rows.map((row) => ({ ...row, payerId: payerIds.get(row.id) ?? null, goalTitle: goalTitles.get(row.id) ?? null }));
}

export type ExpenseRow = Awaited<ReturnType<typeof listMonthExpenses>>[number];

export async function recordExpenseAdjustment(userId: string, adjustment: ExpenseAdjustmentCommand) {
  return asUser(userId, async (tx) => {
    const { rows } = await tx.execute<{ result: ExpenseAdjustmentResult }>(sql`
      select public.record_household_expense_adjustment(
        ${adjustment.householdId}, ${adjustment.expenseId}::uuid, ${adjustment.requestKey}::uuid, ${adjustment.kind},
        ${adjustment.amountMinor ?? null}::bigint, ${adjustment.date ?? null}::date, ${adjustment.reason ?? null}
      ) as result
    `);
    const result = rows[0]?.result;
    if (!result) throw new Error("Missing expense adjustment result");
    return result;
  }, { isolationLevel: "read committed" });
}

export type ExpenseAdjustmentRow = Pick<ExpenseRow, "id" | "title" | "expenseDate" | "payerName" | "payerId" | "category" | "amountMinor"> & {
  expenseId: string;
  kind: "refund" | "cancellation";
  date: string;
  reason: string | null;
};

export async function listExpenseAdjustments(tx: AppTransaction, householdId: string, month: string) {
  const { rows } = await tx.execute<Omit<ExpenseAdjustmentRow, "amountMinor" | "payerId"> & { amountMinor: string }>(sql`
    select id, expense_id as "expenseId", title, expense_date as "expenseDate", payer_name as "payerName",
           category, kind, adjustment_date as date, amount_minor as "amountMinor", reason
    from public.read_household_expense_adjustments(${householdId}, ${`${month}-01`}::date)
  `);
  const payerIds = await readPayerIds(tx, householdId, [...new Set(rows.map(({ expenseId }) => expenseId))]);
  return rows.map(({ amountMinor, ...row }) => ({ ...row, payerId: payerIds.get(row.expenseId) ?? null, amountMinor: BigInt(amountMinor) }));
}

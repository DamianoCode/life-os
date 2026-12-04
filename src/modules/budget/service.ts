import { and, eq, sql } from "drizzle-orm";
import { asUser, type AppTransaction } from "../../db/database";
import { budgetLines, budgetMonths, monthlyContributionPlans } from "../../db/budget-schema";
import { listExpenseAdjustments, listMonthExpenses, type ExpenseAdjustmentRow } from "./expenses";
import { categoryCodes, type CategoryCode } from "./plan";
import { readHouseholdPool } from "./pool";
import { BudgetAccessError } from "./access";
import { readExpenseTrendInTransaction } from "./trend";
import { readSavingsGoals } from "./savings";

export { BudgetAccessError } from "./access";
export class BudgetConflictError extends Error {}

type Member = { userId: string; name: string };
type PlanScope = { householdId: string; month: string };
type PlanChanges = PlanScope & {
  revision: number;
  limits: Record<CategoryCode, bigint>;
  contributions: Map<string, bigint>;
};

async function getMembers(tx: AppTransaction, householdId: string) {
  const { rows } = await tx.execute<Member>(sql`
    select user_id as "userId", name from public.budget_household_members(${householdId})
    order by name, user_id
  `);
  if (rows.length === 0) throw new BudgetAccessError();
  return rows;
}

export function readBudgetPlan(userId: string, { householdId, month, currentMonth }: PlanScope & { currentMonth?: string }) {
  return asUser(userId, async (tx) => {
    const members = await getMembers(tx, householdId);
    const date = `${month}-01`;
    const [plan] = await tx.select({ revision: budgetMonths.revision }).from(budgetMonths)
      .where(and(eq(budgetMonths.householdId, householdId), eq(budgetMonths.month, date)));
    const lines = await tx.select().from(budgetLines)
      .where(and(eq(budgetLines.householdId, householdId), eq(budgetLines.month, date)));
    const savedContributions = await tx.select().from(monthlyContributionPlans)
      .where(and(eq(monthlyContributionPlans.householdId, householdId), eq(monthlyContributionPlans.month, date)))
      .orderBy(monthlyContributionPlans.participantName, monthlyContributionPlans.participantUserId);
    const expenses = await listMonthExpenses(tx, householdId, month);
    const adjustments = await listExpenseAdjustments(tx, householdId, month);
    const adjustmentsByExpense = new Map<string, ExpenseAdjustmentRow[]>();
    for (const adjustment of adjustments) {
      const entries = adjustmentsByExpense.get(adjustment.expenseId);
      if (entries) entries.push(adjustment);
      else adjustmentsByExpense.set(adjustment.expenseId, [adjustment]);
    }
    const pool = await readHouseholdPool(tx, householdId, month);
    if (!pool) throw new BudgetAccessError();
    const trend = currentMonth ? await readExpenseTrendInTransaction(tx, { householdId, month, currentMonth }) : null;
    const savings = await readSavingsGoals(tx, householdId, month);

    return {
      revision: plan?.revision ?? 0,
      limits: categoryCodes.map((category) => ({
        category, amount: lines.find((line) => line.category === category)?.plannedMinor ?? 0n,
      })),
      contributions: members.map((member) => ({
        ...member, amount: savedContributions.find((row) => row.participantUserId === member.userId)?.plannedMinor ?? 0n,
      })),
      formerContributions: savedContributions.filter((row) => !members.some((member) => member.userId === row.participantUserId)),
      expenses: expenses.map((expense) => ({ ...expense, adjustments: adjustmentsByExpense.get(expense.id) ?? [] })),
      monthAdjustments: adjustments.filter((adjustment) => adjustment.date.slice(0, 7) === month),
      pool,
      trend,
      savings,
    };
  }, { isolationLevel: "repeatable read", accessMode: "read only" });
}

export function saveBudgetPlan(userId: string, input: PlanChanges) {
  return asUser(userId, async (tx) => {
    const { householdId, month, revision, contributions, limits } = input;
    const members = await getMembers(tx, householdId);
    if (members.length !== contributions.size || members.some((member) => !contributions.has(member.userId))) {
      throw new BudgetConflictError();
    }

    const scope = { householdId, month: `${month}-01` };
    const [saved] = revision === 0
      ? await tx.insert(budgetMonths).values(scope).onConflictDoNothing().returning({ revision: budgetMonths.revision })
      : await tx.update(budgetMonths).set({ revision: sql`${budgetMonths.revision} + 1` })
        .where(and(
          eq(budgetMonths.householdId, scope.householdId),
          eq(budgetMonths.month, scope.month),
          eq(budgetMonths.revision, revision),
        )).returning({ revision: budgetMonths.revision });
    if (!saved) throw new BudgetConflictError();

    await tx.insert(budgetLines).values(categoryCodes.map((category) => ({
      ...scope, category, plannedMinor: limits[category],
    }))).onConflictDoUpdate({
      target: [budgetLines.householdId, budgetLines.month, budgetLines.category],
      set: { plannedMinor: sql`excluded.planned_minor` },
    });

    await tx.insert(monthlyContributionPlans).values(members.map(({ userId, name }) => ({
      ...scope, participantUserId: userId, participantName: name, plannedMinor: contributions.get(userId)!,
    }))).onConflictDoUpdate({
      target: [monthlyContributionPlans.householdId, monthlyContributionPlans.month, monthlyContributionPlans.participantUserId],
      set: { participantName: sql`excluded.participant_name`, plannedMinor: sql`excluded.planned_minor` },
    });
  });
}

export type BudgetPlan = Awaited<ReturnType<typeof readBudgetPlan>>;

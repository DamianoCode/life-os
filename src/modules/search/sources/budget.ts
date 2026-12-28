import { sql } from "drizzle-orm";
import { billAmount, dueLabel, rhythmLabel } from "../../../app/budzet/bill-text";
import { taskDateLabel } from "../../../app/_tasks/task-dates";
import { isFinished, nextOpenTerms, versionAt } from "../../budget/bills/schedule";
import { readBills } from "../../budget/bills/service";
import { readExpenseLabels } from "../../budget/expenses";
import { categoryLabels, formatAmount, type CategoryCode } from "../../budget/plan";
import { readSavingsGoals } from "../../budget/savings";
import { mark, markAmount, score, snippet } from "../query";
import { best, type SearchSource } from "../source";
import { matches, rankOf } from "../sql";
import { foundHref } from "../types";

type ExpenseRow = { id: string; title: string; category: CategoryCode; amount_minor: string; day: string; payer_name: string | null; rank: number; total: number };

/** Description and amount. */
export const expenseSource: SearchSource = {
  kind: "expense",
  householdOnly: true,
  async find({ tx, householdId, query, limit, today }) {
    const { rows } = await tx.execute<ExpenseRow>(sql`
      select e.id, e.title, e.category, e.amount_minor::text, e.expense_date::text as day, e.payer_name,
        ${rankOf(query, sql`e.title`, sql`e.amount_minor`)} as rank, count(*) over ()::int as total
      from public.expenses e where e.household_id = ${householdId} and ${matches(query, sql`e.title`, sql`e.amount_minor`)}
      order by rank, e.expense_date desc, e.id desc limit ${limit}
    `);
    const labels = await readExpenseLabels(tx, householdId!, rows.map(({ id }) => id));
    return {
      total: rows[0]?.total ?? 0,
      hits: rows.map((row) => {
        const amount = BigInt(row.amount_minor);
        return {
          rank: row.rank, id: row.id, title: mark(query, row.title), amount: markAmount(query, amount, formatAmount(amount)),
          details: [
            taskDateLabel(row.day, today), categoryLabels[row.category], ...(row.payer_name ? [row.payer_name] : []),
            ...(labels.get(row.id)?.cancelled ? ["anulowany"] : []),
          ],
          href: foundHref("/budzet", { dom: householdId!, miesiac: row.day.slice(0, 7), widok: "wydatki" }, `wydatek-${row.id}`),
        };
      }),
    };
  },
};

/** Recurring bills: name, note and the present amount. */
export const billSource: SearchSource = {
  kind: "bill",
  householdOnly: true,
  async find({ tx, householdId, query, titlesOnly, limit, today }) {
    const bills = (await readBills(tx, householdId!)).map((bill) => {
      const [next] = nextOpenTerms(bill, today, 1);
      return { bill, next, version: versionAt(bill, next?.month ?? today.slice(0, 7)), finished: isFinished(bill, today) };
    }).sort((left, right) => Number(left.finished) - Number(right.finished));
    return best(bills, ({ bill, version }) => score(query, bill.name, titlesOnly ? [] : [bill.note], version.amountMinor), limit,
      ({ bill, next, version, finished }, rank) => ({
        rank, id: bill.id, title: mark(query, bill.name), snippet: snippet(query, bill.name, [bill.note]),
        amount: markAmount(query, version.amountMinor, billAmount(version.amountMinor, version.variable)),
        details: [rhythmLabel(version), finished ? "zakończona" : `termin: ${dueLabel(next.dueOn, today)}`],
        href: foundHref("/budzet", { dom: householdId!, widok: "oplaty" }, `bill-${bill.id}`),
      }));
  },
};

/** Savings goals: name and target. */
export const goalSource: SearchSource = {
  kind: "goal",
  householdOnly: true,
  async find({ tx, householdId, query, limit, today }) {
    const goals = await readSavingsGoals(tx, householdId!, today.slice(0, 7));
    return best(goals, ({ title, targetMinor }) => score(query, title, [], targetMinor), limit, (goal, rank) => ({
      rank, id: goal.id, title: mark(query, goal.title), amount: markAmount(query, goal.targetMinor, formatAmount(goal.targetMinor)),
      details: [`odłożone: ${formatAmount(goal.reservedMinor)}`],
      href: foundHref("/budzet", { dom: householdId!, widok: "cele" }, `savings-${goal.id}`),
    }));
  },
};

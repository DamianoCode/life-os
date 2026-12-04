import "dotenv/config";
import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { appPool, asUser } from "../../src/db/database";
import { expenses } from "../../src/db/expense-schema";
import { auth } from "../../src/lib/auth";
import { getExpenseComparison } from "../../src/modules/budget/comparison";
import { recordExpense, recordExpenseAdjustment } from "../../src/modules/budget/expenses";
import type { CategoryCode } from "../../src/modules/budget/plan";
import { BudgetAccessError, readBudgetPlan } from "../../src/modules/budget/service";
import { readExpenseTrend } from "../../src/modules/budget/trend";

async function account(name: string) {
  const email = `${randomUUID()}@example.test`;
  const result = await auth.api.signUpEmail({
    body: { name, email, password: randomUUID() },
    returnHeaders: true,
  });
  const headers = new Headers({ cookie: result.headers.getSetCookie().map((entry) => entry.split(";")[0]).join("; ") });
  const session = await auth.api.getSession({ headers });
  if (!session) throw new Error("Missing session after signup");
  return { headers, email, id: session.user.id };
}

type Account = Awaited<ReturnType<typeof account>>;

async function createHousehold(owner: Account) {
  const result = await auth.api.createOrganization({
    headers: owner.headers, body: { name: "Dom z trendem", slug: randomUUID() },
  });
  if (!result) throw new Error("Household not created");
  return result.id;
}

async function purchase(actor: Account, householdId: string, category: CategoryCode, expenseDate: string, amountMinor: bigint) {
  const title = `Zakup ${randomUUID()}`;
  await expect(recordExpense(actor.id, {
    householdId, requestKey: randomUUID(), title, category, amountMinor, expenseDate, payerId: actor.id,
  })).resolves.toBe("saved");
  const [saved] = await asUser(actor.id, (tx) => tx.select({ id: expenses.id }).from(expenses)
    .where(and(eq(expenses.householdId, householdId), eq(expenses.title, title))));
  return saved.id;
}

async function refund(actor: Account, householdId: string, expenseId: string, date: string, amountMinor: bigint) {
  await expect(recordExpenseAdjustment(actor.id, {
    householdId, expenseId, requestKey: randomUUID(), kind: "refund", amountMinor, date,
  })).resolves.toBe("saved");
}

describe("six-month net expense trend", () => {
  let owner: Account;
  let member: Account;
  let outsider: Account;
  let home: string;
  let otherHome: string;

  beforeAll(async () => {
    owner = await account("Iga trend");
    member = await account("Olek trend");
    outsider = await account("Gość trend");
    home = await createHousehold(owner);
    otherHome = await createHousehold(outsider);
    await auth.api.addMember({ body: { organizationId: home, userId: member.id, role: "member" } });

    // Purchase before the period, refunded inside it: only the refund belongs to the trend.
    const july = await purchase(owner, home, "food", "2025-07-15", 5_000n);
    await refund(owner, home, july, "2025-08-02", 1_000n);
    // A fully cancelled purchase nets to zero in its purchase month.
    const cancelled = await purchase(owner, home, "bills", "2025-10-10", 3_000n);
    await expect(recordExpenseAdjustment(owner.id, {
      householdId: home, expenseId: cancelled, requestKey: randomUUID(), kind: "cancellation", reason: "Pomyłka",
    })).resolves.toBe("saved");
    // README case: 120 zł in November, 40 zł refunded in December.
    const november = await purchase(member, home, "food", "2025-11-20", 12_000n);
    await refund(owner, home, november, "2025-12-05", 4_000n);
    // The last December day stays in December, the first January purchase opens January.
    await purchase(member, home, "housing", "2025-12-31", 7_000n);
    const january = await purchase(owner, home, "transport", "2026-01-01", 2_500n);
    await refund(member, home, january, "2026-02-01", 2_500n);

    await purchase(outsider, otherHome, "food", "2025-11-20", 99_900n);
  }, 30_000);

  afterAll(() => appPool.end());

  it("counts purchases, refunds and cancellations in their months across the year boundary", async () => {
    await expect(readExpenseTrend(member.id, { householdId: home, month: "2026-01", currentMonth: "2026-12" })).resolves.toEqual([
      { month: "2025-08", categories: { food: -1_000n } },
      { month: "2025-09", categories: {} },
      { month: "2025-10", categories: { bills: 0n } },
      { month: "2025-11", categories: { food: 12_000n } },
      { month: "2025-12", categories: { food: -4_000n, housing: 7_000n } },
      { month: "2026-01", categories: { transport: 2_500n } },
    ]);
  });

  it("ends a future plan's trend on the current month", async () => {
    const trend = await readExpenseTrend(owner.id, { householdId: home, month: "2027-05", currentMonth: "2026-02" });
    expect(trend.map(({ month }) => month)).toEqual(["2025-09", "2025-10", "2025-11", "2025-12", "2026-01", "2026-02"]);
    expect(trend.at(-1)).toEqual({ month: "2026-02", categories: { transport: -2_500n } });
  });

  it("matches the month view for every month and category", async () => {
    const trend = [
      ...await readExpenseTrend(owner.id, { householdId: home, month: "2025-12", currentMonth: "2026-12" }),
      ...(await readExpenseTrend(owner.id, { householdId: home, month: "2026-06", currentMonth: "2026-12" })),
    ];
    expect(trend).toHaveLength(12);
    for (const { month, categories } of trend) {
      const { comparison } = getExpenseComparison(await readBudgetPlan(owner.id, { householdId: home, month }));
      for (const { category, spent } of comparison) {
        expect({ month, category, amount: categories[category] ?? 0n }).toEqual({ month, category, amount: spent });
      }
    }
  }, 30_000);

  it("rejects outsiders and former members in the service and in PostgreSQL", async () => {
    const scope = { householdId: home, month: "2026-01", currentMonth: "2026-12" };
    await expect(readExpenseTrend(outsider.id, scope)).rejects.toBeInstanceOf(BudgetAccessError);
    await expect(readExpenseTrend(owner.id, { ...scope, householdId: randomUUID() })).rejects.toBeInstanceOf(BudgetAccessError);
    expect(await asUser(outsider.id, async (tx) => (await tx.execute(sql`
      select * from public.read_household_expense_trend(${home}, '2025-01-01'::date, '2027-01-01'::date)
    `)).rows)).toEqual([]);
    expect((await readExpenseTrend(outsider.id, { ...scope, householdId: otherHome })).find(({ month }) => month === "2025-11"))
      .toEqual({ month: "2025-11", categories: { food: 99_900n } });

    await auth.api.removeMember({ headers: owner.headers, body: { organizationId: home, memberIdOrEmail: member.email } });
    await expect(readExpenseTrend(member.id, scope)).rejects.toBeInstanceOf(BudgetAccessError);
    await expect(readExpenseTrend(owner.id, scope)).resolves.toHaveLength(6);
  });
});

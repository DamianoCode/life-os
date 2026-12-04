import "dotenv/config";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { appPool, asUser } from "../../src/db/database";
import { expenses } from "../../src/db/expense-schema";
import { auth } from "../../src/lib/auth";
import { requiredEnv } from "../../src/lib/env";
import { recordExpense, recordExpenseAdjustment } from "../../src/modules/budget/expenses";
import { readHouseholdPool, recordPoolContribution } from "../../src/modules/budget/pool";
import { readSavingsGoals, saveSavingsGoal } from "../../src/modules/budget/savings";

async function account(name: string) {
  const email = `${randomUUID()}@example.test`;
  const result = await auth.api.signUpEmail({ body: { name, email, password: randomUUID() }, returnHeaders: true });
  const headers = new Headers({ cookie: result.headers.getSetCookie().map((entry) => entry.split(";")[0]).join("; ") });
  const session = await auth.api.getSession({ headers });
  if (!session) throw new Error("Missing session after signup");
  return { headers, email, id: session.user.id };
}

type Account = Awaited<ReturnType<typeof account>>;

async function createHousehold(owner: Account) {
  const result = await auth.api.createOrganization({ headers: owner.headers, body: { name: "Dom z celem", slug: randomUUID() } });
  if (!result) throw new Error("Household not created");
  return result.id;
}

const inspection = new Pool({ connectionString: requiredEnv("MIGRATION_DATABASE_URL"), max: 1 });

/** Ledger invariants: pool reserve = sum of goal reserves = sum of signed goal events, and balance >= reserve. */
async function ledger(householdId: string) {
  const { rows: [row] } = await inspection.query<{ balance: string; reserved: string; goals: string; events: string }>(`
    select a.balance_minor::text as balance, a.reserved_minor::text as reserved,
      (select coalesce(sum(reserved_minor), 0)::text from savings_goals where household_id = $1) as goals,
      (select coalesce(sum(amount_minor), 0)::text from savings_goal_events where household_id = $1) as events
    from ledger_accounts a where a.household_id = $1 and a.account_key = 'shared_cash'
  `, [householdId]);
  expect(row.goals).toBe(row.reserved);
  expect(row.events).toBe(row.reserved);
  return { balance: BigInt(row.balance), reserved: BigInt(row.reserved) };
}

describe("savings goals reserved in the shared pool", () => {
  let owner: Account;
  let member: Account;
  let outsider: Account;
  let home: string;
  let otherHome: string;
  let goalId: string;
  let otherGoalId: string;

  const goals = (user: Account, householdId = home, month = "2026-12") =>
    asUser(user.id, (tx) => readSavingsGoals(tx, householdId, month));
  const reserve = (user: Account, amountMinor: bigint, kind: "reserve" | "release" = "reserve", requestKey = randomUUID()) =>
    saveSavingsGoal(user.id, { householdId: home, requestKey, kind, goalId, amountMinor });
  const purchase = (user: Account, amountMinor: bigint, source: { source: "pool" } | { source: "goal"; goalId: string }, requestKey = randomUUID()) =>
    recordExpense(user.id, {
      householdId: home, requestKey, title: `Zakup ${requestKey}`, category: "other", amountMinor, expenseDate: "2026-11-15", ...source,
    });

  beforeAll(async () => {
    owner = await account("Iga cel");
    member = await account("Olek cel");
    outsider = await account("Gość cel");
    home = await createHousehold(owner);
    otherHome = await createHousehold(outsider);
    await auth.api.addMember({ body: { organizationId: home, userId: member.id, role: "member" } });
    await expect(recordPoolContribution(member.id, {
      householdId: home, requestKey: randomUUID(), amountMinor: 10_000n, contributionDate: "2026-11-01", contributorId: member.id,
    })).resolves.toBe("saved");
  }, 30_000);

  afterAll(async () => {
    await inspection.end();
    await appPool.end();
  });

  it("creates goals idempotently and scoped to the household", async () => {
    const create = { householdId: home, requestKey: randomUUID(), kind: "create" as const, title: " Wakacje ", targetMinor: 500_000n };
    expect(await Promise.all([saveSavingsGoal(owner.id, create), saveSavingsGoal(owner.id, create)])).toEqual(["saved", "saved"]);
    await expect(saveSavingsGoal(owner.id, { ...create, title: "Inne" })).resolves.toBe("conflict");
    await expect(saveSavingsGoal(owner.id, { ...create, requestKey: randomUUID(), targetMinor: 0n })).resolves.toBe("invalid");
    await expect(saveSavingsGoal(owner.id, { ...create, requestKey: randomUUID(), title: "  " })).resolves.toBe("invalid");
    await expect(saveSavingsGoal(outsider.id, { ...create, requestKey: randomUUID() })).resolves.toBe("forbidden");
    await expect(saveSavingsGoal(outsider.id, {
      householdId: otherHome, requestKey: randomUUID(), kind: "create", title: "Cudzy cel", targetMinor: 100n,
    })).resolves.toBe("saved");

    const saved = await goals(member);
    expect(saved).toEqual([{ id: expect.any(String), title: "Wakacje", targetMinor: 500_000n, plannedMinor: 0n, reservedMinor: 0n }]);
    goalId = saved[0].id;
    otherGoalId = (await goals(outsider, otherHome))[0].id;
    expect(await goals(outsider)).toEqual([]);
  });

  it("guards the monthly plan against silent overwrites", async () => {
    const plan = { householdId: home, requestKey: randomUUID(), kind: "plan" as const, goalId, month: "2026-12" };
    await expect(saveSavingsGoal(owner.id, { ...plan, amountMinor: 3_000n, expectedMinor: 0n })).resolves.toBe("saved");
    await expect(saveSavingsGoal(member.id, { ...plan, amountMinor: 3_000n, expectedMinor: 0n })).resolves.toBe("saved");
    await expect(saveSavingsGoal(member.id, { ...plan, amountMinor: 4_000n, expectedMinor: 0n })).resolves.toBe("conflict");
    await expect(saveSavingsGoal(member.id, { ...plan, amountMinor: 4_000n, expectedMinor: 3_000n })).resolves.toBe("saved");
    await expect(saveSavingsGoal(owner.id, { ...plan, month: "2027-01", amountMinor: 1_000n, expectedMinor: 0n })).resolves.toBe("saved");
    expect((await goals(owner))[0].plannedMinor).toBe(4_000n);
    expect((await goals(owner, home, "2027-01"))[0].plannedMinor).toBe(1_000n);
    await expect(saveSavingsGoal(owner.id, { ...plan, amountMinor: 0n, expectedMinor: 4_000n })).resolves.toBe("saved");
    expect((await goals(owner))[0].plannedMinor).toBe(0n);
    await expect(saveSavingsGoal(owner.id, { ...plan, goalId: otherGoalId, amountMinor: 1n, expectedMinor: 0n })).resolves.toBe("not_found");
    await expect(saveSavingsGoal(owner.id, { ...plan, amountMinor: -1n, expectedMinor: 0n })).resolves.toBe("invalid");
    expect((await ledger(home))).toEqual({ balance: 10_000n, reserved: 0n });
  });

  it("reserves only available cash, also under concurrent requests", async () => {
    const key = randomUUID();
    await expect(reserve(owner, 6_000n, "reserve", key)).resolves.toBe("saved");
    await expect(reserve(owner, 6_000n, "reserve", key)).resolves.toBe("saved");
    await expect(reserve(owner, 6_001n, "reserve", key)).resolves.toBe("conflict");
    await expect(reserve(owner, 6_000n, "release", key)).resolves.toBe("conflict");
    await expect(reserve(member, 4_001n)).resolves.toBe("insufficient_available");
    expect((await Promise.all([reserve(owner, 3_000n), reserve(member, 3_000n)])).sort())
      .toEqual(["insufficient_available", "saved"]);
    expect(await ledger(home)).toEqual({ balance: 10_000n, reserved: 9_000n });
    expect(await asUser(owner.id, (tx) => readHouseholdPool(tx, home, "2026-11"))).toEqual({ balance: 10_000n, monthContributions: 10_000n });
    expect((await goals(member))[0].reservedMinor).toBe(9_000n);
  });

  it("keeps ordinary pool purchases away from reserved money", async () => {
    await expect(purchase(owner, 1_001n, { source: "pool" })).resolves.toBe("insufficient_pool_balance");
    expect((await Promise.all([purchase(owner, 1_000n, { source: "pool" }), purchase(member, 1_000n, { source: "pool" })])).sort())
      .toEqual(["insufficient_pool_balance", "saved"]);
    await expect(reserve(owner, 1n)).resolves.toBe("insufficient_available");
    expect(await ledger(home)).toEqual({ balance: 9_000n, reserved: 9_000n });
  });

  it("spends a goal reservation atomically and exactly once", async () => {
    await expect(purchase(owner, 9_001n, { source: "goal", goalId })).resolves.toBe("insufficient_goal_reservation");
    await expect(purchase(owner, 1n, { source: "goal", goalId: randomUUID() })).resolves.toBe("goal_not_found");
    await expect(purchase(owner, 1n, { source: "goal", goalId: otherGoalId })).resolves.toBe("goal_not_found");
    expect(await ledger(home)).toEqual({ balance: 9_000n, reserved: 9_000n });

    const key = randomUUID();
    expect(await Promise.all([purchase(member, 4_000n, { source: "goal", goalId }, key), purchase(member, 4_000n, { source: "goal", goalId }, key)]))
      .toEqual(["saved", "saved"]);
    await expect(purchase(member, 4_000n, { source: "pool" }, key)).resolves.toBe("conflict");
    expect(await ledger(home)).toEqual({ balance: 5_000n, reserved: 5_000n });
    expect((await goals(owner))[0].reservedMinor).toBe(5_000n);
  });

  it("releases at most the current reservation, also against a concurrent goal purchase", async () => {
    await expect(reserve(owner, 5_001n, "release")).resolves.toBe("insufficient_reserved");
    const key = randomUUID();
    await expect(reserve(owner, 2_000n, "release", key)).resolves.toBe("saved");
    await expect(reserve(owner, 2_000n, "release", key)).resolves.toBe("saved");
    expect(await ledger(home)).toEqual({ balance: 5_000n, reserved: 3_000n });

    const results = await Promise.all([reserve(member, 3_000n, "release"), purchase(owner, 3_000n, { source: "goal", goalId })]);
    expect(results.filter((result) => result === "saved")).toHaveLength(1);
    expect(results).toContainEqual(expect.stringMatching(/^insufficient_(reserved|goal_reservation)$/));
    const after = await ledger(home);
    expect(after.reserved).toBe(0n);
    expect(after.balance).toBe(results[1] === "saved" ? 2_000n : 5_000n);
  });

  it("returns a refunded goal purchase to available pool cash", async () => {
    await expect(reserve(owner, 1_000n)).resolves.toBe("saved");
    const key = randomUUID();
    await expect(purchase(owner, 1_000n, { source: "goal", goalId }, key)).resolves.toBe("saved");
    const before = await ledger(home);
    const [expense] = await asUser(owner.id, (tx) => tx.select({ id: expenses.id }).from(expenses)
      .where(and(eq(expenses.householdId, home), eq(expenses.title, `Zakup ${key}`))));
    await expect(recordExpenseAdjustment(owner.id, {
      householdId: home, expenseId: expense.id, requestKey: randomUUID(), kind: "refund", amountMinor: 400n, date: "2026-11-20",
    })).resolves.toBe("saved");
    expect(await ledger(home)).toEqual({ balance: before.balance + 400n, reserved: before.reserved });
    expect((await goals(owner))[0].reservedMinor).toBe(before.reserved);
  });

  it("serializes the first goal purchase with the first ordinary pool purchase", async () => {
    for (let round = 0; round < 5; round += 1) {
      const householdId = await createHousehold(owner);
      await recordPoolContribution(owner.id, {
        householdId, requestKey: randomUUID(), amountMinor: 2_000n, contributionDate: "2026-11-01", contributorId: owner.id,
      });
      await saveSavingsGoal(owner.id, { householdId, requestKey: randomUUID(), kind: "create", title: "Cel", targetMinor: 1_000n });
      const [goal] = await asUser(owner.id, (tx) => readSavingsGoals(tx, householdId, "2026-11"));
      await expect(saveSavingsGoal(owner.id, { householdId, requestKey: randomUUID(), kind: "reserve", goalId: goal.id, amountMinor: 1_000n }))
        .resolves.toBe("saved");
      const common = { householdId, title: "Pierwszy", category: "other" as const, amountMinor: 1_000n, expenseDate: "2026-11-15" };
      expect(await Promise.all([
        recordExpense(owner.id, { ...common, requestKey: randomUUID(), source: "goal", goalId: goal.id }),
        recordExpense(owner.id, { ...common, requestKey: randomUUID(), source: "pool" }),
      ])).toEqual(["saved", "saved"]);
      expect(await ledger(householdId)).toEqual({ balance: 0n, reserved: 0n });
    }
  }, 30_000);

  it("isolates goals and reservation commands between households", async () => {
    await expect(saveSavingsGoal(outsider.id, { householdId: home, requestKey: randomUUID(), kind: "reserve", goalId, amountMinor: 1n }))
      .resolves.toBe("forbidden");
    await expect(saveSavingsGoal(outsider.id, { householdId: otherHome, requestKey: randomUUID(), kind: "reserve", goalId, amountMinor: 1n }))
      .resolves.toBe("not_found");
    await expect(recordExpense(outsider.id, {
      householdId: otherHome, requestKey: randomUUID(), title: "Cudzy", category: "other", amountMinor: 1n,
      expenseDate: "2026-11-15", source: "goal", goalId,
    })).resolves.toBe("goal_not_found");
    await expect(asUser(outsider.id, (tx) => tx.select().from(expenses).where(eq(expenses.householdId, home)))).resolves.toEqual([]);
    await auth.api.removeMember({ headers: owner.headers, body: { organizationId: home, memberIdOrEmail: member.email } });
    expect(await goals(member)).toEqual([]);
    await expect(reserve(member, 1n, "release")).resolves.toBe("forbidden");
  });
});

import "dotenv/config";
import { randomUUID } from "node:crypto";
import { createEmailVerificationToken } from "better-auth/api";
import { eq } from "drizzle-orm";
import { Pool, type QueryResultRow } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { budgetMonths } from "../../src/db/budget-schema";
import { appPool, asUser } from "../../src/db/database";
import { expenses } from "../../src/db/expense-schema";
import { auth } from "../../src/lib/auth";
import { requiredEnv } from "../../src/lib/env";
import { listExpenseAdjustments, recordExpense, recordExpenseAdjustment } from "../../src/modules/budget/expenses";
import { readHouseholdPool, recordPoolContribution } from "../../src/modules/budget/pool";
import { BudgetAccessError, readBudgetPlan, saveBudgetPlan } from "../../src/modules/budget/service";
import {
  addTask, deleteTask, listHouseholdPeople, listTasks, setTaskStatus, TaskAccessError, TaskAssigneeError, updateTask,
} from "../../src/modules/tasks/service";

async function account(name: string) {
  const email = `${randomUUID()}@example.test`;
  const result = await auth.api.signUpEmail({
    body: { name, email, password: randomUUID() },
    returnHeaders: true,
  });
  const cookie = result.headers.getSetCookie().map((entry) => entry.split(";")[0]).join("; ");
  const headers = new Headers({ cookie });
  const session = await auth.api.getSession({ headers });
  if (!session) throw new Error("Missing session after signup");
  return { headers, email, id: session.user.id };
}

type Account = Awaited<ReturnType<typeof account>>;

function monthlyPlan(householdId: string, month: string, owner: Account, member: Account) {
  return {
    householdId, month, revision: 0,
    contributions: new Map([[owner.id, 250_009n], [member.id, 150_000n]]),
    limits: { housing: 180_000n, bills: 40_000n, food: 90_000n, transport: 0n, other: 0n },
  };
}

const privateTask = (title: string) => ({ scope: "personal" as const, title, plannedFor: null });
const sharedTask = (title: string, householdId: string) => ({
  scope: "household" as const, title, householdId, plannedFor: "2026-12-03",
});

async function createHousehold(owner: Account) {
  const result = await auth.api.createOrganization({
    headers: owner.headers, body: { name: "Dom testowy", slug: randomUUID() },
  });
  if (!result) throw new Error("Household not created");
  return result.id;
}

async function queryAsUser<Row extends QueryResultRow>(userId: string, query: string, params: unknown[]) {
  const client = await appPool.connect();
  try {
    await client.query("begin");
    await client.query("select set_config('life_os.user_id', $1, true)", [userId]);
    return await client.query<Row>(query, params);
  } finally {
    try {
      await client.query("rollback");
    } finally {
      client.release();
    }
  }
}

async function databaseTasks(userId: string, taskId?: string) {
  const { rows } = await queryAsUser<{ id: string }>(
    userId, "select id from tasks where $1::uuid is null or id = $1", [taskId ?? null],
  );
  return rows.map(({ id }) => id);
}

describe("task authorization with Better Auth and PostgreSQL", () => {
  let owner: Account;
  let member: Account;
  let outsider: Account;
  let home: string;
  let otherHome: string;
  let personalId: string;
  let memberPersonalId: string;
  let sharedId: string;

  beforeAll(async () => {
    owner = await account("Iga testowa");
    member = await account("Olek testowy");
    outsider = await account("Gość testowy");
    home = await createHousehold(owner);
    otherHome = await createHousehold(outsider);

    const invitation = await auth.api.createInvitation({
      headers: owner.headers, body: { email: member.email, organizationId: home, role: "member" },
    });
    await expect(auth.api.acceptInvitation({
      headers: member.headers, body: { invitationId: invitation.id },
    })).rejects.toMatchObject({ statusCode: 403 });
    const { secret } = await auth.$context;
    const token = await createEmailVerificationToken(secret, member.email, undefined, 60, { userId: member.id });
    await auth.api.verifyEmail({ headers: member.headers, query: { token } });
    await auth.api.acceptInvitation({ headers: member.headers, body: { invitationId: invitation.id } });

    personalId = await addTask(owner.id, privateTask("Prywatne właściciela"));
    memberPersonalId = await addTask(member.id, privateTask("Prywatne domownika"));
    sharedId = await addTask(owner.id, sharedTask("Wspólny rachunek", home));
    await addTask(outsider.id, sharedTask("Wyłącznie inny dom", otherHome));
  }, 20_000);

  afterAll(() => appPool.end());

  it("keeps personal tasks private and gives members access to the shared task", async () => {
    expect((await listTasks(owner.id, home)).map(({ id }) => id).sort()).toEqual([personalId, sharedId].sort());
    expect((await listTasks(member.id, home)).map(({ id }) => id).sort()).toEqual([memberPersonalId, sharedId].sort());
    expect(await databaseTasks(member.id, personalId)).toEqual([]);
    expect(await databaseTasks(member.id, sharedId)).toEqual([sharedId]);
    await expect(setTaskStatus(member.id, { id: personalId, status: "DONE" })).rejects.toBeInstanceOf(TaskAccessError);
  });

  it("only lists the active roster of a household for its members", async () => {
    await expect(listHouseholdPeople(member.id, home)).resolves.toEqual([
      { userId: owner.id, name: "Iga testowa" },
      { userId: member.id, name: "Olek testowy" },
    ]);
    await expect(listHouseholdPeople(outsider.id, home)).resolves.toEqual([]);
  });

  it("denies outsiders even with exact task and household identifiers", async () => {
    expect(await listTasks(outsider.id, home)).toEqual([]);
    expect(await listTasks(owner.id, otherHome)).toEqual([expect.objectContaining({ id: personalId })]);
    expect(await databaseTasks(outsider.id, sharedId)).toEqual([]);
    await expect(addTask(outsider.id, sharedTask("Niedostępne", home))).rejects.toBeInstanceOf(TaskAccessError);
    await expect(setTaskStatus(outsider.id, { id: sharedId, status: "DONE" })).rejects.toBeInstanceOf(TaskAccessError);
  });

  it("denies outsiders editing or deleting private and foreign household tasks", async () => {
    for (const id of [personalId, sharedId]) {
      await expect(updateTask(outsider.id, { id, title: "Zmiana", plannedFor: null, assignedUserId: outsider.id }))
        .rejects.toBeInstanceOf(TaskAccessError);
      await expect(deleteTask(outsider.id, { id })).rejects.toBeInstanceOf(TaskAccessError);
      expect((await queryAsUser(outsider.id, "update tasks set title = $1 where id = $2", ["Zmiana", id])).rowCount)
        .toBe(0);
      expect((await queryAsUser(outsider.id, "delete from tasks where id = $1", [id])).rowCount).toBe(0);
    }
  });

  it("lets a member edit and hard-delete a shared task", async () => {
    const id = await addTask(owner.id, sharedTask("Wspólne do edycji", home));
    const edit = { id, title: "Zmieniony tytuł", plannedFor: "2026-12-10", assignedUserId: member.id };
    await updateTask(member.id, edit);
    expect(await listTasks(owner.id, home)).toContainEqual(expect.objectContaining({
      ...edit, assigneeName: "Olek testowy", assigneeIsActive: true,
    }));
    expect((await queryAsUser(outsider.id, "select * from public.read_task_assignee($1)", [id])).rows).toEqual([]);
    expect((await queryAsUser(member.id, "update tasks set title = $1 where id = $2", ["Zmiana w SQL", id])).rowCount)
      .toBe(1);
    expect((await queryAsUser(member.id, "delete from tasks where id = $1", [id])).rowCount).toBe(1);
    await deleteTask(member.id, { id });
    expect(await databaseTasks(owner.id, id)).toEqual([]);
    await expect(deleteTask(owner.id, { id })).rejects.toBeInstanceOf(TaskAccessError);
    await expect(updateTask(owner.id, edit)).rejects.toBeInstanceOf(TaskAccessError);
  });

  it("refuses a private task assignee in the service and in PostgreSQL", async () => {
    const invalid = { ...privateTask("Prywatne z przypisaniem"), assignedUserId: owner.id };
    await expect(addTask(owner.id, invalid)).rejects.toBeInstanceOf(TaskAssigneeError);
    await expect(updateTask(owner.id, { ...invalid, id: personalId })).rejects.toBeInstanceOf(TaskAssigneeError);

    const violation = { code: "23514", constraint: "task_assignee_active_household_member" };
    await expect(queryAsUser(owner.id, "update tasks set assigned_user_id = $1 where id = $2", [owner.id, personalId]))
      .rejects.toMatchObject(violation);
    await expect(queryAsUser(owner.id, `
      insert into tasks (task_list_id, title, created_by_user_id, assigned_user_id)
      select task_list_id, 'Prywatne z przypisaniem', $1, $1 from tasks where id = $2
    `, [owner.id, personalId])).rejects.toMatchObject(violation);
  });

  it("only assigns tasks to active members of their own household", async () => {
    const input = { ...sharedTask("Wspólne z przypisaniem", home), assignedUserId: outsider.id };
    await expect(addTask(owner.id, input)).rejects.toBeInstanceOf(TaskAssigneeError);
    await expect(updateTask(owner.id, { ...input, id: sharedId })).rejects.toBeInstanceOf(TaskAssigneeError);

    const violation = { code: "23514", constraint: "task_assignee_active_household_member" };
    await expect(queryAsUser(owner.id, "update tasks set assigned_user_id = $1 where id = $2", [outsider.id, sharedId]))
      .rejects.toMatchObject(violation);
    await expect(queryAsUser(owner.id, `
      insert into tasks (task_list_id, title, created_by_user_id, assigned_user_id)
      select task_list_id, 'Wspólne z przypisaniem', $1, $2 from tasks where id = $3
    `, [owner.id, outsider.id, sharedId])).rejects.toMatchObject(violation);
  });

  it("does not leave the prior principal on the pooled connection", async () => {
    const client = await appPool.connect();
    try {
      await client.query("begin");
      await client.query("select set_config('life_os.user_id', $1, true)", [owner.id]);
      expect((await client.query("select id from tasks where id = $1", [personalId])).rowCount).toBe(1);
      await client.query("commit");
      expect((await client.query("select id from tasks where id = $1", [personalId])).rowCount).toBe(0);
    } finally {
      client.release();
    }
  });

  it("does not grant auth table reads or task scope updates to life_app", async () => {
    await expect(appPool.query('select id from "session" limit 1')).rejects.toMatchObject({ code: "42501" });
    await expect(appPool.query("update task_lists set household_id = $1", [home])).rejects.toMatchObject({ code: "42501" });
    await expect(queryAsUser(owner.id, "update tasks set task_list_id = task_list_id where id = $1", [sharedId]))
      .rejects.toMatchObject({ code: "42501" });
  });

  it("allows a member to complete a shared task and the owner to reopen it", async () => {
    await setTaskStatus(member.id, { id: sharedId, status: "DONE" });
    expect(await listTasks(owner.id, home)).toContainEqual(expect.objectContaining({ id: sharedId, status: "DONE" }));
    await setTaskStatus(owner.id, { id: sharedId, status: "TODO" });
    expect(await listTasks(member.id, home)).toContainEqual(expect.objectContaining({ id: sharedId, status: "TODO" }));
  });

  it("isolates a saved budget by household in the service and in PostgreSQL", async () => {
    const input = monthlyPlan(home, "2026-12", owner, member);
    await saveBudgetPlan(owner.id, input);
    const memberPlan = await readBudgetPlan(member.id, input);
    expect(memberPlan.contributions).toContainEqual({ userId: owner.id, name: "Iga testowa", amount: 250_009n });
    await expect(readBudgetPlan(outsider.id, input)).rejects.toBeInstanceOf(BudgetAccessError);
    await expect(saveBudgetPlan(outsider.id, { ...input, revision: 1 })).rejects.toBeInstanceOf(BudgetAccessError);
    expect(await asUser(outsider.id, (tx) => tx.select().from(budgetMonths).where(eq(budgetMonths.householdId, home))))
      .toEqual([]);
  });

  it("posts one balanced purchase on concurrent retries and isolates it by household", async () => {
    const purchase = {
      householdId: home, requestKey: randomUUID(), title: "Rachunek testowy", category: "bills" as const,
      expenseDate: "2024-12-31", payerId: member.id, amountMinor: 12_050n,
    };
    expect(await Promise.all([recordExpense(owner.id, purchase), recordExpense(owner.id, purchase)]))
      .toEqual(["saved", "saved"]);
    await expect(recordExpense(owner.id, { ...purchase, amountMinor: 100n })).resolves.toBe("conflict");
    await expect(recordExpense(outsider.id, purchase)).resolves.toBe("forbidden");
    await expect(recordExpense(owner.id, { ...purchase, requestKey: randomUUID(), payerId: outsider.id }))
      .resolves.toBe("payer_unavailable");

    const december = await readBudgetPlan(member.id, { householdId: home, month: "2024-12" });
    expect(december.expenses).toHaveLength(1);
    expect(december.expenses[0]).toMatchObject({ amountMinor: 12_050n, payerName: "Olek testowy", category: "bills" });
    expect(december.revision).toBe(0);
    expect((await readBudgetPlan(member.id, { householdId: home, month: "2025-01" })).expenses).toEqual([]);
    await expect(asUser(outsider.id, (tx) => tx.select().from(expenses).where(eq(expenses.householdId, home))))
      .resolves.toEqual([]);
    await expect(appPool.query("UPDATE expenses SET amount_minor = 1 WHERE household_id = $1", [home]))
      .rejects.toMatchObject({ code: "42501" });

    const inspection = new Pool({ connectionString: requiredEnv("MIGRATION_DATABASE_URL") });
    try {
      const { rows } = await inspection.query(
        `SELECT account_key, debit_minor, credit_minor FROM journal_lines WHERE household_id = $1 ORDER BY line_number`,
        [home],
      );
      expect(rows).toEqual([
        { account_key: "expense", debit_minor: "12050", credit_minor: "0" },
        { account_key: `member:${member.id}`, debit_minor: "0", credit_minor: "12050" },
      ]);
    } finally {
      await inspection.end();
    }
  });

  it("removes shared access on the next request while preserving session and private data", async () => {
    const period = monthlyPlan(home, "2027-01", owner, member);
    const assignedId = await addTask(owner.id, { ...sharedTask("Przypisane domownikowi", home), assignedUserId: member.id });
    await saveBudgetPlan(owner.id, period);
    await auth.api.removeMember({
      headers: owner.headers, body: { organizationId: home, memberIdOrEmail: member.email },
    });
    expect(await auth.api.getSession({ headers: member.headers })).toMatchObject({ user: { id: member.id } });
    await expect(listHouseholdPeople(owner.id, home)).resolves.toEqual([{ userId: owner.id, name: "Iga testowa" }]);
    await expect(listHouseholdPeople(member.id, home)).resolves.toEqual([]);
    expect(await listTasks(member.id, home)).toEqual([expect.objectContaining({ id: memberPersonalId })]);
    expect(await databaseTasks(member.id, sharedId)).toEqual([]);
    await expect(setTaskStatus(member.id, { id: sharedId, status: "DONE" })).rejects.toBeInstanceOf(TaskAccessError);
    await expect(updateTask(member.id, { id: assignedId, title: "Zmiana", plannedFor: null }))
      .rejects.toBeInstanceOf(TaskAccessError);
    await expect(deleteTask(member.id, { id: assignedId })).rejects.toBeInstanceOf(TaskAccessError);

    const edit = { id: assignedId, title: "Nowy termin", plannedFor: "2026-12-11" };
    await updateTask(owner.id, edit);
    expect(await listTasks(owner.id, home)).toContainEqual(expect.objectContaining({
      ...edit, assignedUserId: member.id, assigneeName: "Olek testowy", assigneeIsActive: false,
    }));
    await updateTask(owner.id, { ...edit, assignedUserId: member.id });
    await setTaskStatus(owner.id, { id: assignedId, status: "DONE" });
    await updateTask(owner.id, { ...edit, assignedUserId: null });
    await expect(updateTask(owner.id, { ...edit, assignedUserId: member.id })).rejects.toBeInstanceOf(TaskAssigneeError);
    await expect(addTask(owner.id, { ...sharedTask("Ponowne przypisanie", home), assignedUserId: member.id }))
      .rejects.toBeInstanceOf(TaskAssigneeError);
    await expect(queryAsUser(owner.id, "update tasks set assigned_user_id = $1 where id = $2", [member.id, assignedId]))
      .rejects.toMatchObject({ code: "23514", constraint: "task_assignee_active_household_member" });
    expect(await listTasks(owner.id, home)).toContainEqual(expect.objectContaining({
      ...edit, status: "DONE", assignedUserId: null, assigneeName: null, assigneeIsActive: false,
    }));

    await expect(readBudgetPlan(member.id, period)).rejects.toBeInstanceOf(BudgetAccessError);
    await expect(asUser(member.id, (tx) => readHouseholdPool(tx, home, "2024-12"))).resolves.toBeUndefined();
    const contribution = {
      householdId: home, requestKey: randomUUID(), amountMinor: 100n, contributionDate: "2024-12-01",
      contributorId: member.id,
    };
    await expect(recordPoolContribution(member.id, contribution)).resolves.toBe("forbidden");
    await expect(recordPoolContribution(owner.id, contribution)).resolves.toBe("contributor_unavailable");
    expect((await readBudgetPlan(owner.id, period)).formerContributions).toContainEqual(expect.objectContaining({
      participantUserId: member.id, participantName: "Olek testowy", plannedMinor: 150_000n,
    }));
  });

  it("posts pool contributions once, prevents concurrent overdrafts and balances the journal", async () => {
    const poolHome = await createHousehold(owner);
    await auth.api.addMember({ body: { organizationId: poolHome, userId: member.id, role: "member" } });
    const scope = { householdId: poolHome, month: "2024-12" };
    const contribution = {
      householdId: poolHome, requestKey: randomUUID(), contributionDate: "2024-12-29",
      amountMinor: 10_000n, contributorId: member.id,
    };
    const purchase = {
      householdId: poolHome, requestKey: randomUUID(), title: "Zakupy ze wspólnej puli", category: "food",
      expenseDate: "2024-12-30", amountMinor: 8_000n, source: "pool",
    } as const;

    await expect(recordExpense(owner.id, purchase)).resolves.toBe("insufficient_pool_balance");
    await expect(recordPoolContribution(outsider.id, contribution)).resolves.toBe("forbidden");
    await expect(recordExpense(outsider.id, purchase)).resolves.toBe("forbidden");
    await expect(asUser(outsider.id, (tx) => readHouseholdPool(tx, poolHome, scope.month))).resolves.toBeUndefined();
    expect(await Promise.all([
      recordPoolContribution(owner.id, contribution),
      recordPoolContribution(owner.id, contribution),
    ])).toEqual(["saved", "saved"]);
    await expect(recordPoolContribution(owner.id, { ...contribution, amountMinor: 100n })).resolves.toBe("conflict");
    expect((await readBudgetPlan(member.id, scope)).pool).toEqual({ balance: 10_000n, monthContributions: 10_000n });

    const competingPurchase = { ...purchase, requestKey: randomUUID(), title: "Równoległe zakupy" };
    const results = await Promise.all([
      recordExpense(owner.id, purchase),
      recordExpense(member.id, competingPurchase),
    ]);
    expect(results.sort()).toEqual(["insufficient_pool_balance", "saved"]);
    const month = await readBudgetPlan(member.id, scope);
    expect(month.expenses).toHaveLength(1);
    expect(month.expenses[0]).toMatchObject({ amountMinor: 8_000n, payerName: null });
    expect(month.pool).toEqual({ balance: 2_000n, monthContributions: 10_000n });
    expect((await readBudgetPlan(owner.id, { ...scope, month: "2025-01" })).pool)
      .toEqual({ balance: 2_000n, monthContributions: 0n });

    const [actor, saved] = month.expenses[0].title === purchase.title
      ? [owner, purchase] : [member, competingPurchase];
    await expect(recordExpense(actor.id, saved)).resolves.toBe("saved");
    await expect(recordExpense(actor.id, { ...saved, source: "private", payerId: actor.id })).resolves.toBe("conflict");
    await expect(recordExpense(owner.id, {
      ...purchase, requestKey: randomUUID(), source: "private", payerId: member.id,
    })).resolves.toBe("saved");
    const mixedMonth = await readBudgetPlan(owner.id, scope);
    expect(mixedMonth.expenses).toHaveLength(2);
    expect(mixedMonth.pool.balance).toBe(2_000n);

    await expect(appPool.query("select balance_minor from ledger_accounts")).rejects.toMatchObject({ code: "42501" });
    await expect(appPool.query("update ledger_accounts set balance_minor = 0")).rejects.toMatchObject({ code: "42501" });
    const inspection = new Pool({ connectionString: requiredEnv("MIGRATION_DATABASE_URL") });
    try {
      const { rows } = await inspection.query(
        `SELECT e.kind, count(*)::int AS line_count,
           sum(l.debit_minor - l.credit_minor) AS net_minor,
           sum(l.debit_minor - l.credit_minor) FILTER (WHERE l.account_key = 'shared_cash') AS pool_change
         FROM journal_entries e JOIN journal_lines l ON l.household_id = e.household_id AND l.entry_id = e.id
         WHERE e.household_id = $1 GROUP BY e.id ORDER BY pool_change NULLS LAST`,
        [poolHome],
      );
      expect(rows).toEqual([
        { kind: "purchase", line_count: 2, net_minor: "0", pool_change: "-8000" },
        { kind: "contribution", line_count: 2, net_minor: "0", pool_change: "10000" },
        { kind: "purchase", line_count: 2, net_minor: "0", pool_change: null },
      ]);
      expect(rows.reduce((balance, { pool_change }) => balance + BigInt(pool_change ?? "0"), 0n))
        .toBe(mixedMonth.pool.balance);
    } finally {
      await inspection.end();
    }
  });

  it("posts refunds to the original source and serializes the remaining refundable amount", async () => {
    const householdId = await createHousehold(owner);
    await auth.api.addMember({ body: { organizationId: householdId, userId: member.id, role: "member" } });
    const december = { householdId, month: "2024-12" };
    const january = { householdId, month: "2025-01" };
    const purchase = { householdId, category: "food" as const, expenseDate: "2024-12-30" };
    await expect(recordPoolContribution(owner.id, {
      householdId, requestKey: randomUUID(), contributionDate: "2024-12-29", amountMinor: 10_000n, contributorId: owner.id,
    })).resolves.toBe("saved");
    await expect(recordExpense(owner.id, {
      ...purchase, requestKey: randomUUID(), title: "Zakup z puli do zwrotu", source: "pool", amountMinor: 6_000n,
    })).resolves.toBe("saved");
    await expect(recordExpense(member.id, {
      ...purchase, requestKey: randomUUID(), title: "Zakup prywatny do zwrotu", payerId: member.id, amountMinor: 5_000n,
    })).resolves.toBe("saved");

    const original = await readBudgetPlan(owner.id, december);
    const poolPurchase = original.expenses.find(({ payerName }) => payerName === null)!;
    const privatePurchase = original.expenses.find(({ payerName }) => payerName !== null)!;
    const refund = {
      householdId, expenseId: poolPurchase.id, requestKey: randomUUID(), kind: "refund" as const,
      date: "2025-01-03", amountMinor: 4_000n,
    };
    const otherRefund = { ...refund, requestKey: randomUUID() };
    await expect(recordExpenseAdjustment(outsider.id, refund)).resolves.toBe("forbidden");
    await expect(recordExpenseAdjustment(outsider.id, { ...refund, householdId: otherHome })).resolves.toBe("not_found");
    await expect(recordExpenseAdjustment(owner.id, { ...refund, date: "2024-12-29" })).resolves.toBe("invalid_date");
    await expect(recordExpenseAdjustment(owner.id, { ...refund, date: "9999-12-31" })).resolves.toBe("invalid_date");
    const results = await Promise.all([
      recordExpenseAdjustment(owner.id, refund),
      recordExpenseAdjustment(member.id, otherRefund),
    ]);
    expect([...results].sort()).toEqual(["refund_limit", "saved"]);
    const [actor, saved] = results[0] === "saved" ? [owner, refund] : [member, otherRefund];
    await expect(recordExpenseAdjustment(actor.id, saved)).resolves.toBe("saved");
    await expect(recordExpenseAdjustment(actor.id, { ...saved, amountMinor: 100n })).resolves.toBe("conflict");
    await expect(recordExpenseAdjustment(owner.id, {
      householdId, requestKey: randomUUID(), expenseId: poolPurchase.id, kind: "cancellation", reason: "Omyłka",
    })).resolves.toBe("has_refunds");
    await expect(recordExpenseAdjustment(owner.id, {
      ...refund, requestKey: randomUUID(), amountMinor: 2_000n,
    })).resolves.toBe("saved");
    await expect(recordExpenseAdjustment(actor.id, saved)).resolves.toBe("saved");
    await expect(recordExpenseAdjustment(owner.id, {
      ...refund, requestKey: randomUUID(), amountMinor: 1n,
    })).resolves.toBe("refund_limit");

    await auth.api.removeMember({
      headers: owner.headers, body: { organizationId: householdId, memberIdOrEmail: member.email },
    });
    const privateRefund = { ...refund, expenseId: privatePurchase.id, requestKey: randomUUID(), amountMinor: 1_500n };
    await expect(recordExpenseAdjustment(member.id, privateRefund)).resolves.toBe("forbidden");
    await expect(recordExpenseAdjustment(owner.id, privateRefund)).resolves.toBe("saved");
    await expect(asUser(member.id, (tx) => listExpenseAdjustments(tx, householdId, january.month))).resolves.toEqual([]);

    const originalMonth = await readBudgetPlan(owner.id, december);
    expect(originalMonth.monthAdjustments).toEqual([]);
    expect(originalMonth.expenses).toContainEqual(expect.objectContaining({
      id: poolPurchase.id, amountMinor: 6_000n, adjustments: expect.arrayContaining([
        expect.objectContaining({ kind: "refund", amountMinor: 4_000n }),
        expect.objectContaining({ kind: "refund", amountMinor: 2_000n }),
      ]),
    }));
    const laterMonth = await readBudgetPlan(owner.id, january);
    expect(laterMonth.expenses).toEqual([]);
    expect(laterMonth.monthAdjustments.map(({ amountMinor }) => amountMinor).sort()).toEqual([1_500n, 2_000n, 4_000n]);
    expect(laterMonth.pool).toEqual({ balance: 10_000n, monthContributions: 0n });

    const inspection = new Pool({ connectionString: requiredEnv("MIGRATION_DATABASE_URL") });
    try {
      const { rows } = await inspection.query(
        `SELECT l.account_key, l.debit_minor, l.credit_minor FROM journal_entries j
         JOIN journal_lines l ON l.household_id = j.household_id AND l.entry_id = j.id
         WHERE j.household_id = $1 AND j.kind = 'refund' AND j.expense_id = $2 ORDER BY l.line_number`,
        [householdId, privatePurchase.id],
      );
      expect(rows).toEqual([
        { account_key: `member:${member.id}`, debit_minor: "1500", credit_minor: "0" },
        { account_key: "expense", debit_minor: "0", credit_minor: "1500" },
      ]);
    } finally {
      await inspection.end();
    }
  });

  it("cancels a purchase once, in the original month, and restores the original balance", async () => {
    const householdId = await createHousehold(owner);
    const december = { householdId, month: "2024-12" };
    await expect(recordPoolContribution(owner.id, {
      householdId, requestKey: randomUUID(), contributionDate: "2024-12-01", amountMinor: 7_000n, contributorId: owner.id,
    })).resolves.toBe("saved");
    await expect(recordExpense(owner.id, {
      householdId, requestKey: randomUUID(), title: "Omyłkowy zakup", source: "pool", category: "bills",
      expenseDate: "2024-12-20", amountMinor: 4_000n,
    })).resolves.toBe("saved");
    const [{ id: expenseId }] = (await readBudgetPlan(owner.id, december)).expenses;
    const cancellation = {
      householdId, expenseId, requestKey: randomUUID(), kind: "cancellation" as const, reason: "Wpis wprowadzony podwójnie",
    };
    await expect(recordExpenseAdjustment(owner.id, { ...cancellation, reason: "   " })).resolves.toBe("invalid");
    const refund = {
      householdId, expenseId, requestKey: randomUUID(), kind: "refund" as const, date: "2025-01-03", amountMinor: 1_000n,
    };
    expect(await Promise.all([
      recordExpenseAdjustment(owner.id, cancellation),
      recordExpenseAdjustment(owner.id, cancellation),
    ])).toEqual(["saved", "saved"]);
    await expect(recordExpenseAdjustment(owner.id, { ...cancellation, requestKey: randomUUID() })).resolves.toBe("already_cancelled");
    await expect(recordExpenseAdjustment(owner.id, refund)).resolves.toBe("already_cancelled");
    const report = await readBudgetPlan(owner.id, december);
    expect(report.expenses).toEqual([expect.objectContaining({ id: expenseId, amountMinor: 4_000n })]);
    expect(report.monthAdjustments).toEqual([expect.objectContaining({
      expenseId, kind: "cancellation", date: "2024-12-20", amountMinor: 4_000n, reason: cancellation.reason,
    })]);
    expect(report.pool).toEqual({ balance: 7_000n, monthContributions: 7_000n });
    expect((await readBudgetPlan(owner.id, { householdId, month: "2025-01" })).monthAdjustments).toEqual([]);

    await expect(recordExpense(owner.id, {
      householdId, requestKey: randomUUID(), title: "Wydatek do równoległej korekty", source: "pool", category: "other",
      expenseDate: "2024-12-30", amountMinor: 4_000n,
    })).resolves.toBe("saved");
    const [competingPurchase] = (await readBudgetPlan(owner.id, december)).expenses;
    const [cancelResult, refundResult] = await Promise.all([
      recordExpenseAdjustment(owner.id, { ...cancellation, expenseId: competingPurchase.id, requestKey: randomUUID() }),
      recordExpenseAdjustment(owner.id, { ...refund, expenseId: competingPurchase.id, requestKey: randomUUID() }),
    ]);
    expect([cancelResult, refundResult]).toEqual(cancelResult === "saved"
      ? ["saved", "already_cancelled"]
      : ["has_refunds", "saved"]);
    expect((await readBudgetPlan(owner.id, december)).pool.balance).toBe(cancelResult === "saved" ? 7_000n : 4_000n);
  });
});

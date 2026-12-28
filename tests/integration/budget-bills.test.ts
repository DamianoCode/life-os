import "dotenv/config";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { member as memberTable } from "../../src/db/auth-schema";
import { appPool, asUser } from "../../src/db/database";
import { auth, authDb } from "../../src/lib/auth";
import { requiredEnv } from "../../src/lib/env";
import { addDays } from "../../src/lib/iso-day";
import { todayInWarsaw } from "../../src/lib/warsaw-date";
import { BudgetAccessError } from "../../src/modules/budget/access";
import { openTerms, type Bill } from "../../src/modules/budget/bills/schedule";
import {
  createBill, endBill, listBills, listDueBills, listLinkableExpenses, settleTerm, undoPayment, updateBill, type BillDetails, type BillSchedule,
} from "../../src/modules/budget/bills/service";
import { recordExpense, recordExpenseAdjustment } from "../../src/modules/budget/expenses";
import { lastDayOfMonth } from "../../src/modules/budget/plan";
import { readHouseholdPool, recordPoolContribution } from "../../src/modules/budget/pool";
import { readSavingsGoals, saveSavingsGoal } from "../../src/modules/budget/savings";
import { shiftMonth } from "../../src/modules/budget/summary";
import { listCalendarItems } from "../../src/modules/calendar/service";

async function account(name: string) {
  const email = `${randomUUID()}@example.test`;
  const { headers, response } = await auth.api.signUpEmail({ body: { name, email, password: randomUUID() }, returnHeaders: true });
  return { id: response.user.id, headers: new Headers({ cookie: headers.getSetCookie().map((entry) => entry.split(";")[0]).join("; ") }) };
}
type Account = Awaited<ReturnType<typeof account>>;

const inspection = new Pool({ connectionString: requiredEnv("MIGRATION_DATABASE_URL"), max: 1 });
const today = todayInWarsaw();
const month = today.slice(0, 7);
const lastMonth = shiftMonth(month, -1);
const nextMonth = shiftMonth(month, 1);

let owner: Account;
let mate: Account;
let outsider: Account;
let home: string;

async function household(person: Account, name = "Dom z opłatami") {
  const created = await auth.api.createOrganization({ headers: person.headers, body: { name, slug: randomUUID() } });
  if (!created) throw new Error("No household");
  return created.id;
}

const details = (change: Partial<BillDetails> = {}): BillDetails =>
  ({ name: "Czynsz", category: "housing", payerId: null, note: null, lastDay: null, ...change });
const monthly = (change: Partial<BillSchedule> = {}): BillSchedule =>
  ({ firstMonth: month, dueDay: 31, intervalMonths: 1, amountMinor: 1_000n, variable: false, ...change });

/** A bill as if it had been added `createdOn`: the application cannot choose that day itself. */
async function addBill(change: Partial<BillDetails> = {}, schedule: Partial<BillSchedule> = {}, createdOn?: string, householdId = home) {
  const before = new Set((await listBills(owner.id, householdId)).map(({ id }) => id));
  expect(await createBill(owner.id, householdId, randomUUID(), details(change), monthly(schedule))).toBe("saved");
  const bill = (await listBills(owner.id, householdId)).find(({ id }) => !before.has(id))!;
  if (createdOn) await inspection.query("update recurring_bills set created_on = $1 where id = $2", [createdOn, bill.id]);
  return bill.id;
}
const read = async (id: string, householdId = home): Promise<Bill> => (await listBills(owner.id, householdId)).find((bill) => bill.id === id)!;
const openMonths = async (id: string, to = lastDayOfMonth(month)) => openTerms(await read(id), to).map((term) => term.month);
const usual = (person: Account, billId: string, requestKey = randomUUID(), expectedMinor = 1_000n, termMonth = month) =>
  settleTerm(person.id, { householdId: home, billId, month: termMonth, kind: "pay-usual", requestKey, expectedMinor });
const settle = async (...args: Parameters<typeof settleTerm>) => (await settleTerm(...args)).result;

/** Journal and pool agree: debits equal credits, and the pool's balance is the sum of its own lines. */
async function ledger(householdId = home) {
  const { rows: [row] } = await inspection.query<{ debit: string; credit: string; pool: string; balance: string; reserved: string; goals: string; expenses: number }>(`
    select coalesce(sum(debit_minor), 0)::text as debit, coalesce(sum(credit_minor), 0)::text as credit,
      coalesce(sum(debit_minor - credit_minor) filter (where account_key = 'shared_cash'), 0)::text as pool,
      (select balance_minor::text from ledger_accounts where household_id = $1 and account_key = 'shared_cash') as balance,
      (select reserved_minor::text from ledger_accounts where household_id = $1 and account_key = 'shared_cash') as reserved,
      (select coalesce(sum(reserved_minor), 0)::text from savings_goals where household_id = $1) as goals,
      (select count(*)::int from expenses where household_id = $1) as expenses
    from journal_lines where household_id = $1
  `, [householdId]);
  expect(row.debit).toBe(row.credit);
  expect(row.pool).toBe(row.balance);
  expect(row.goals).toBe(row.reserved);
  return { balance: BigInt(row.balance), expenses: row.expenses };
}

beforeAll(async () => {
  [owner, mate, outsider] = await Promise.all([account("Iga opłaty"), account("Olek opłaty"), account("Gość opłaty")]);
  home = await household(owner);
  await auth.api.addMember({ body: { organizationId: home, userId: mate.id, role: "member" } });
  expect(await recordPoolContribution(owner.id, {
    householdId: home, requestKey: randomUUID(), amountMinor: 1_000_000n, contributionDate: today, contributorId: owner.id,
  })).toBe("saved");
}, 60_000);

afterAll(async () => {
  await Promise.all([inspection.end(), appPool.end(), authDb.$client.end()]);
});

describe("bills of a household", () => {
  it("are created once per request, for a current member's payer only", async () => {
    const key = randomUUID();
    const create = () => createBill(owner.id, home, key, details({ name: "Raz", lastDay: today }), monthly());
    expect(await Promise.all([create(), create()])).toEqual(["saved", "saved"]);
    expect((await listBills(mate.id, home)).filter(({ name }) => name === "Raz")).toHaveLength(1);
    expect(await createBill(owner.id, home, randomUUID(), details({ payerId: outsider.id }), monthly())).toBe("payer_unavailable");
  });

  it("have no arrears from before the day they were added", async () => {
    const id = await addBill({}, { firstMonth: shiftMonth(month, -24), dueDay: 1 });
    expect((await read(id)).createdOn).toBe(today);
    expect(await openMonths(id)).toEqual(today.endsWith("-01") ? [month] : []);
    expect((await openMonths(id, lastDayOfMonth(nextMonth))).at(-1)).toBe(nextMonth);
  });

  it("due on the 31st come on the last day of every month", async () => {
    const id = await addBill({}, { firstMonth: "2027-01", dueDay: 31 });
    expect(openTerms(await read(id), "2027-04-30").map(({ dueOn }) => dueOn)).toEqual(["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"]);
  });

  it("are closed to other households, in the module and in the database", async () => {
    const id = await addBill();
    const other = await household(outsider, "Obcy dom");
    await expect(listBills(outsider.id, home)).rejects.toThrow(BudgetAccessError);
    await expect(listDueBills(outsider.id, home)).rejects.toThrow(BudgetAccessError);
    expect(await listLinkableExpenses(outsider.id, home, "2000-01-01")).toEqual([]);
    expect(await createBill(outsider.id, home, randomUUID(), details(), monthly())).toBe("forbidden");
    expect(await updateBill(outsider.id, home, id, 1, details(), null)).toBe("forbidden");
    expect(await endBill(outsider.id, home, id, 1, today)).toBe("forbidden");
    for (const householdId of [home, other]) {
      for (const command of [{ kind: "skip" }, { kind: "reopen" }, { kind: "pay-usual", requestKey: randomUUID(), expectedMinor: 1_000n }] as const) {
        expect(await settle(outsider.id, { householdId, billId: id, month, ...command })).toBe("forbidden");
      }
    }

    const asOutsider = async (query: string, params: unknown[]) => {
      const client = await appPool.connect();
      try {
        await client.query("begin");
        await client.query("select set_config('life_os.user_id', $1, true)", [outsider.id]);
        return (await client.query(query, params)).rows;
      } finally {
        await client.query("rollback");
        client.release();
      }
    };
    for (const table of ["recurring_bills", "recurring_bill_versions", "recurring_bill_settlements"]) {
      expect(await asOutsider(`select * from ${table} where household_id = $1`, [home])).toEqual([]);
    }
    expect(await asOutsider("update recurring_bills set name = 'x' where id = $1 returning id", [id])).toEqual([]);
    await expect(asOutsider(`insert into recurring_bills (household_id, name, category, created_by_user_id, request_key) values ($1, 'x', 'other', $2, $3)`,
      [home, outsider.id, randomUUID()])).rejects.toThrow(/row-level security/);
    // A bill of another household cannot be reached through one's own either.
    await expect(asOutsider(`insert into recurring_bill_versions values ($1, $2, '2026-01-01', '2026-01-01', 1, 1, 1, false)`, [other, id]))
      .rejects.toThrow(/foreign key/);
    const call = `select public.settle_recurring_bill_term($1, $2, $3, $3, null) as result`;
    expect(await asOutsider(call, [home, id, `${month}-01`])).toEqual([{ result: "forbidden" }]);
    expect(await asOutsider(call, [other, id, `${month}-01`])).toEqual([{ result: "not_found" }]);
    expect(await asOutsider("select * from public.read_household_pool_contributions($1)", [home])).toEqual([]);
    expect(await asOutsider("select * from public.read_household_savings_history($1)", [home])).toEqual([]);
  });

  it("let the application write settlements and the day added only through the database's functions", async () => {
    const id = await addBill();
    const values = [home, id, `${month}-01`, owner.id];
    for (const [query, params] of [
      ["insert into recurring_bill_settlements (household_id, bill_id, term_month, due_on, status, actor_user_id) values ($1, $2, $3, $3, 'skipped', $4)", values],
      ["delete from recurring_bill_settlements where household_id = $1", [home]],
      ["update recurring_bills set created_on = '2020-01-01' where household_id = $1", [home]],
      ["delete from recurring_bills where household_id = $1", [home]],
    ] as const) await expect(appPool.query(query, [...params])).rejects.toThrow(/permission denied/);
  });
});

describe("paying a term", () => {
  it("records one ordinary purchase from the pool and closes the term", async () => {
    const id = await addBill();
    const before = await ledger();
    const { result, term } = await usual(owner, id);
    expect(result).toBe("saved");
    expect(term?.settlement).toMatchObject({ status: "paid", amountMinor: 1_000n, paidOn: today, payerName: null, linked: false });
    expect(await openMonths(id)).toEqual([]);
    expect(await ledger()).toEqual({ balance: before.balance - 1_000n, expenses: before.expenses + 1 });
  });

  it("makes one purchase of a double tap, of two people at once and of a repeated request", async () => {
    for (let round = 0; round < 3; round += 1) {
      const id = await addBill();
      const before = await ledger();
      const key = randomUUID();
      const results = (await Promise.all([usual(owner, id, key), usual(owner, id, key), usual(mate, id), usual(mate, id)])).map(({ result }) => result);
      const sorted = [...results].sort();
      // Whoever came first saved it; a repeat of that same request is told the same.
      expect(["already_settled,already_settled,saved,saved", "already_settled,already_settled,already_settled,saved"]).toContain(sorted.join());
      expect(await usual(owner, id, key).then(({ result }) => result)).toBe(results[0]);
      expect(await ledger()).toEqual({ balance: before.balance - 1_000n, expenses: before.expenses + 1 });
    }
  }, 30_000);

  it("refuses an amount other than the one shown, and an estimate without its real amount", async () => {
    const id = await addBill();
    const variable = await addBill({}, { variable: true });
    const before = await ledger();
    expect((await usual(owner, id, randomUUID(), 999n)).result).toBe("amount_changed");
    expect((await usual(owner, variable)).result).toBe("amount_changed");
    expect((await usual(owner, id, randomUUID(), 1_000n, shiftMonth(month, -1))).result).toBe("term_unavailable");
    expect(await ledger()).toEqual(before);
  });

  it("follows the ledger's rules for the pool, members and goals, and leaves the term open when refused", async () => {
    const poor = await household(owner, "Pusty dom");
    const id = await addBill({}, {}, undefined, poor);
    const pay = (source: object, amountMinor = 1_000n) => settle(owner.id, {
      householdId: poor, billId: id, month, kind: "pay", requestKey: randomUUID(), amountMinor, expenseDate: today, ...source,
    } as Parameters<typeof settleTerm>[1]);
    expect(await pay({ source: "pool" })).toBe("insufficient_pool_balance");
    expect(await pay({ source: "private", payerId: mate.id })).toBe("payer_unavailable");
    expect(await pay({ source: "goal", goalId: randomUUID() })).toBe("goal_not_found");
    expect(await pay({ source: "private", payerId: owner.id }, 0n)).toBe("invalid");
    expect(openTerms(await read(id, poor), lastDayOfMonth(month))).toHaveLength(1);

    await recordPoolContribution(owner.id, { householdId: poor, requestKey: randomUUID(), amountMinor: 1_500n, contributionDate: today, contributorId: owner.id });
    await saveSavingsGoal(owner.id, { householdId: poor, requestKey: randomUUID(), kind: "create", title: "Remont", targetMinor: 5_000n });
    const goals = () => asUser(owner.id, (tx) => readSavingsGoals(tx, poor, month));
    const [{ id: goalId }] = await goals();
    await saveSavingsGoal(owner.id, { householdId: poor, requestKey: randomUUID(), kind: "reserve", goalId, amountMinor: 1_200n });
    expect(await pay({ source: "pool" })).toBe("insufficient_pool_balance");
    expect(await pay({ source: "goal", goalId })).toBe("saved");
    expect((await goals())[0].reservedMinor).toBe(200n);
    expect(await ledger(poor)).toEqual({ balance: 500n, expenses: 1 });
  });

  it("comes back when the purchase is cancelled, not when it is refunded", async () => {
    const id = await addBill({ payerId: mate.id }, { variable: true });
    const before = await ledger();
    const pay = (requestKey: string) => settleTerm(mate.id, {
      householdId: home, billId: id, month, kind: "pay", requestKey, amountMinor: 1_250n, expenseDate: today, source: "pool",
    });
    const key = randomUUID();
    const first = await pay(key);
    const expenseId = (first.term!.settlement as { expenseId: string }).expenseId;
    expect(await undoPayment(owner.id, home, expenseId, randomUUID())).toBe("saved");
    expect(await openMonths(id)).toEqual([month]);
    expect((await ledger()).balance).toBe(before.balance);
    // A late repeat of the cancelled payment neither revives it nor pays again.
    expect((await pay(key)).result).toBe("stale_request");
    expect(await openMonths(id)).toEqual([month]);

    const second = await pay(randomUUID());
    expect(second.result).toBe("saved");
    expect(await recordExpenseAdjustment(owner.id, {
      householdId: home, expenseId: (second.term!.settlement as { expenseId: string }).expenseId, requestKey: randomUUID(),
      kind: "refund", amountMinor: 1_250n, date: today,
    })).toBe("saved");
    expect(await openMonths(id)).toEqual([]);
    expect((await ledger()).balance).toBe(before.balance);
    expect(await asUser(owner.id, (tx) => readHouseholdPool(tx, home, month))).toMatchObject({ balance: before.balance });
  });

  it("does not deadlock with a cancellation of the same purchase", async () => {
    const id = await addBill();
    for (let round = 0; round < 4; round += 1) {
      const paid = await usual(owner, id);
      expect(paid.result).toBe("saved");
      const [cancelled, again] = await Promise.all([
        undoPayment(mate.id, home, (paid.term!.settlement as { expenseId: string }).expenseId, randomUUID()), usual(mate, id),
      ]);
      expect(cancelled).toBe("saved");
      expect(["saved", "already_settled"]).toContain(again.result);
      const settlement = (await read(id)).settlements[0];
      if (settlement?.status === "paid") expect(await undoPayment(owner.id, home, settlement.expenseId, randomUUID())).toBe("saved");
      await ledger();
    }
  }, 30_000);
});

describe("skipping and attaching", () => {
  it("skips a term without a purchase, and takes it back", async () => {
    const id = await addBill();
    const before = await ledger();
    const run = (kind: "skip" | "reopen") => settle(mate.id, { householdId: home, billId: id, month, kind });
    expect(await Promise.all([run("skip"), run("skip")])).toEqual(["saved", "saved"]);
    expect(await openMonths(id)).toEqual([]);
    expect((await usual(owner, id)).result).toBe("already_settled");
    expect(await run("reopen")).toBe("saved");
    expect(await openMonths(id)).toEqual([month]);
    expect(await ledger()).toEqual(before);
  });

  it("attaches a purchase already in the budget to one term only", async () => {
    const [first, second] = [await addBill(), await addBill()];
    const title = `Ręcznie ${randomUUID()}`;
    expect(await recordExpense(mate.id, {
      householdId: home, requestKey: randomUUID(), title, category: "housing", amountMinor: 990n, expenseDate: today, source: "private", payerId: mate.id,
    })).toBe("saved");
    const linkable = async () => (await listLinkableExpenses(owner.id, home, addDays(today, -31))).find((expense) => expense.title === title);
    const expenseId = (await linkable())!.id;
    const before = await ledger();
    const link = (billId: string) => settle(owner.id, { householdId: home, billId, month, kind: "link", expenseId });
    expect((await Promise.all([link(first), link(second)])).sort()).toEqual(["expense_unavailable", "saved"]);
    expect(await linkable()).toBeUndefined();
    expect(await ledger()).toEqual(before);

    const linked = (await read(first)).settlements.length ? first : second;
    expect((await read(linked)).settlements[0]).toMatchObject({ status: "paid", amountMinor: 990n, linked: true, payerName: "Olek opłaty" });
    expect(await settle(owner.id, { householdId: home, billId: linked, month, kind: "reopen" })).toBe("saved");
    expect(await linkable()).toBeDefined();
    expect(await link(linked)).toBe("saved");
    expect(await undoPayment(mate.id, home, expenseId, randomUUID())).toBe("saved");
    expect(await openMonths(linked)).toEqual([month]);
    expect(await linkable()).toBeUndefined();
    expect(await link(linked)).toBe("expense_unavailable");
  });

  it("never reopens a term paid with „Zapłacone” while its purchase stands", async () => {
    const id = await addBill();
    await usual(owner, id);
    expect(await settle(owner.id, { householdId: home, billId: id, month, kind: "reopen" })).toBe("already_settled");
    expect(await openMonths(id)).toEqual([]);
  });
});

describe("overdue terms and changes", () => {
  const added = `${shiftMonth(month, -3)}-01`;
  const months = [-3, -2, -1, 0].map((by) => shiftMonth(month, by));

  it("keep every unpaid term until someone settles it, also after the bill ends", async () => {
    const id = await addBill({}, { firstMonth: months[0] }, added);
    expect(await openMonths(id)).toEqual(months);
    expect((await usual(owner, id, randomUUID(), 1_000n, months[1])).result).toBe("saved");
    expect(await openMonths(id)).toEqual([months[0], months[2], months[3]]);
    expect(await endBill(owner.id, home, id, 1, lastDayOfMonth(lastMonth))).toBe("saved");
    expect(await openMonths(id, "2100-12-31")).toEqual([months[0], months[2]]);
    expect((await read(id)).settlements).toHaveLength(1);
    expect(await endBill(owner.id, home, id, 1, null)).toBe("conflict");
    expect(await endBill(owner.id, home, id, 2, null)).toBe("saved");
    expect(await openMonths(id)).toEqual([months[0], months[2], months[3]]);
  });

  it("change the amount and the day from the chosen term, leaving the earlier ones and the history", async () => {
    const id = await addBill({}, { firstMonth: months[0] }, added);
    await usual(owner, id, randomUUID(), 1_000n, months[0]);
    const change = { fromMonth: months[2], amountMinor: 1_200n, variable: false, intervalMonths: 1, first: { month: months[2], dueDay: 5 } };
    expect(await updateBill(mate.id, home, id, 1, details({ name: "Czynsz nowy" }), change)).toBe("saved");
    expect(openTerms(await read(id), lastDayOfMonth(month)).map(({ month: term, dueOn, amountMinor }) => [term, dueOn.slice(8), amountMinor])).toEqual([
      [months[1], lastDayOfMonth(months[1]).slice(8), 1_000n], [months[2], "05", 1_200n], [months[3], "05", 1_200n],
    ]);
    expect((await read(id)).settlements).toMatchObject([{ month: months[0], amountMinor: 1_000n, dueOn: lastDayOfMonth(months[0]) }]);
    // Two people editing: the second sees the change instead of overwriting it.
    expect(await updateBill(owner.id, home, id, 1, details(), null)).toBe("conflict");
    expect(await updateBill(owner.id, home, id, 2, details(), { ...change, fromMonth: months[0] })).toBe("term_unavailable");
    expect(await updateBill(owner.id, home, id, 2, details(), { ...change, first: { month: months[1], dueDay: 5 } })).toBe("too_early");
    // Paid at the amount in force for each term.
    expect((await usual(owner, id, randomUUID(), 1_000n, months[1])).result).toBe("saved");
    expect((await usual(owner, id, randomUUID(), 1_000n, months[2])).result).toBe("amount_changed");
    expect((await usual(owner, id, randomUUID(), 1_200n, months[2])).result).toBe("saved");
  });

  it("only versions a real change of the amount or the schedule", async () => {
    const id = await addBill({}, { firstMonth: months[0] }, added);
    const same = { fromMonth: month, amountMinor: 1_000n, variable: false, intervalMonths: 1, first: null };
    expect(await updateBill(owner.id, home, id, 1, details({ note: "Klient 7" }), same)).toBe("saved");
    expect(await read(id)).toMatchObject({ note: "Klient 7", revision: 2, versions: [{ fromMonth: months[0] }] });
  });

  it("still save a bill whose usual payer has left, and refuse one tap in their name", async () => {
    const leaver = await account("Była osoba");
    await auth.api.addMember({ body: { organizationId: home, userId: leaver.id, role: "member" } });
    const id = await addBill({ payerId: leaver.id });
    await authDb.delete(memberTable).where(eq(memberTable.userId, leaver.id));
    expect((await usual(owner, id)).result).toBe("payer_unavailable");
    expect(await updateBill(owner.id, home, id, 1, details({ payerId: leaver.id, name: "Bez zmian" }), null)).toBe("saved");
    expect(await openMonths(id)).toEqual([month]);
  });

  it("show in the calendar and in the reminder list", async () => {
    const place = await household(owner, "Dom kalendarza");
    const id = await addBill({ name: "Prąd" }, { firstMonth: lastMonth, dueDay: 1, variable: true }, `${lastMonth}-01`, place);
    const { overdue, upcoming } = await listDueBills(owner.id, place, 31, `${month}-01`);
    expect(overdue.map(({ term }) => term.dueOn)).toEqual([`${lastMonth}-01`]);
    expect(upcoming.map(({ term }) => term.dueOn).slice(0, 1)).toEqual([`${month}-01`]);

    const items = async (kinds?: ["bill"]) => (await listCalendarItems(owner.id, place, `${month}-01`, `${month}-28`, kinds)).items;
    expect(await items(["bill"])).toMatchObject([{ kind: "bill", id: `${id}:${month}`, title: "Prąd", date: `${month}-01`, amountMinor: "1000", estimated: true, paid: false }]);
    const run = (command: object) => settle(owner.id, { householdId: place, billId: id, month, ...command } as Parameters<typeof settleTerm>[1]);
    expect(await run({ kind: "pay", requestKey: randomUUID(), amountMinor: 1_111n, expenseDate: today, source: "private", payerId: owner.id })).toBe("saved");
    expect((await items()).filter(({ kind }) => kind === "bill")).toMatchObject([{ amountMinor: "1111", estimated: false, paid: true }]);
    expect(await settle(owner.id, { householdId: place, billId: id, month: lastMonth, kind: "skip" })).toBe("saved");
    expect((await listCalendarItems(owner.id, place, `${lastMonth}-01`, `${lastMonth}-28`, ["bill"])).items).toEqual([]);
    expect((await listCalendarItems(outsider.id, place, `${month}-01`, `${month}-28`)).items.filter(({ kind }) => kind === "bill")).toEqual([]);
  });
});

import "dotenv/config";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { appPool, asUser } from "../../src/db/database";
import { expenses } from "../../src/db/expense-schema";
import { pantryItems } from "../../src/db/pantry-schema";
import { auth, authDb } from "../../src/lib/auth";
import { BudgetAccessError } from "../../src/modules/budget/access";
import { listExpenseCalendarItems } from "../../src/modules/budget/calendar";
import { recordExpense, recordExpenseAdjustment } from "../../src/modules/budget/expenses";
import { listCalendarItems } from "../../src/modules/calendar/service";
import { getCalendarSnapshot } from "../../src/modules/calendar/snapshot";
import { createRecipe } from "../../src/modules/kitchen/recipes";
import { listMealPlanCalendarItems } from "../../src/modules/meal-plan/calendar";
import { addMealPlanEntry, MealPlanAccessError } from "../../src/modules/meal-plan/service";
import { PantryAccessError } from "../../src/modules/pantry/access";
import { listPantryCalendarItems } from "../../src/modules/pantry/calendar";
import { listTaskCalendarItems } from "../../src/modules/tasks/calendar";
import { addTask, setTaskStatus } from "../../src/modules/tasks/service";

async function account(name: string) {
  const email = `${randomUUID()}@example.test`;
  const { headers, response } = await auth.api.signUpEmail({
    body: { name, email, password: randomUUID() }, returnHeaders: true,
  });
  const cookie = headers.getSetCookie().map((entry) => entry.split(";")[0]).join("; ");
  return { id: response.user.id, email, headers: new Headers({ cookie }) };
}

async function createHousehold(owner: Awaited<ReturnType<typeof account>>) {
  const result = await auth.api.createOrganization({
    headers: owner.headers, body: { name: "Dom kalendarza", slug: randomUUID() },
  });
  if (!result) throw new Error("Missing test household");
  return result.id;
}

async function purchase(userId: string, householdId: string, expenseDate: string, amountMinor: bigint) {
  const title = `Zakup ${randomUUID()}`;
  await expect(recordExpense(userId, {
    householdId, title, expenseDate, amountMinor, requestKey: randomUUID(), category: "food", payerId: userId,
  })).resolves.toBe("saved");
  const [saved] = await asUser(userId, (tx) => tx.select({ id: expenses.id }).from(expenses)
    .where(and(eq(expenses.householdId, householdId), eq(expenses.title, title))));
  return saved.id;
}

const from = "2025-12-31";
const middle = "2026-01-01";
const to = "2026-01-02";
const before = "2025-12-30";
const after = "2026-01-03";

describe("calendar data and household access", () => {
  let owner: Awaited<ReturnType<typeof account>>;
  let member: Awaited<ReturnType<typeof account>>;
  let former: Awaited<ReturnType<typeof account>>;
  let stranger: Awaited<ReturnType<typeof account>>;
  let home: string;
  let memberTask: string;
  let sharedTask: string;
  let linkedMeal: string;
  let manualMeal: string;
  let recipeId: string;

  beforeAll(async () => {
    [owner, member, former, stranger] = await Promise.all([
      account("Właściciel"), account("Domownik"), account("Były domownik"), account("Gość"),
    ]);
    home = await createHousehold(owner);
    await auth.api.addMember({ body: { organizationId: home, userId: member.id, role: "member" } });
    await auth.api.addMember({ body: { organizationId: home, userId: former.id, role: "member" } });

    memberTask = await addTask(member.id, { scope: "personal", title: "Prywatne domownika", plannedFor: from });
    sharedTask = await addTask(owner.id, {
      scope: "household", householdId: home, title: "Wspólne", plannedFor: to, assignedUserId: member.id,
    });
    await setTaskStatus(member.id, { id: sharedTask, status: "DONE" });
    await addTask(owner.id, { scope: "personal", title: "Prywatne właściciela", plannedFor: from });
    await addTask(former.id, { scope: "personal", title: "Prywatne byłego domownika", plannedFor: from });
    await addTask(stranger.id, { scope: "personal", title: "Prywatne gościa", plannedFor: from });
    await addTask(member.id, { scope: "personal", title: "Bez daty", plannedFor: null });
    await addTask(member.id, { scope: "personal", title: "Przed zakresem", plannedFor: before });
    await addTask(owner.id, { scope: "household", householdId: home, title: "Po zakresie", plannedFor: after });

    recipeId = await createRecipe(owner.id, home, {
      title: "Pomidorowa", servings: 4, instructions: "", ingredients: [{ name: "Pomidory", quantity: 1, unit: "kg" }],
    });
    linkedMeal = (await addMealPlanEntry(owner.id, home, { day: from, slot: "obiad", recipeId })).id;
    manualMeal = (await addMealPlanEntry(owner.id, home, { day: to, slot: "kolacja", title: "Kanapki", servings: 2 })).id;
    await addMealPlanEntry(owner.id, home, { day: before, slot: "obiad", title: "Przed zakresem" });
    await addMealPlanEntry(owner.id, home, { day: after, slot: "obiad", title: "Po zakresie" });

    // Separate stored batches can acquire the same product key and expiry after pantry edits.
    const batches: Pick<typeof pantryItems.$inferInsert, "name" | "quantity" | "unit" | "expiresOn">[] = [
      { name: "Mąka", quantity: 0.1, unit: "kg", expiresOn: from },
      { name: "maka", quantity: 0.2, unit: "kg", expiresOn: from },
      { name: "Mąka", quantity: 300, unit: "g", expiresOn: from },
      { name: "Mąka", quantity: 0.5, unit: "kg", expiresOn: to },
      { name: "Zużyte", quantity: 0, unit: null, expiresOn: middle },
      { name: "Bez daty", quantity: 1, unit: null, expiresOn: null },
      { name: "Przed zakresem", quantity: 1, unit: null, expiresOn: before },
      { name: "Po zakresie", quantity: 1, unit: null, expiresOn: after },
    ];
    await asUser(owner.id, (tx) => tx.insert(pantryItems)
      .values(batches.map((item) => ({ ...item, householdId: home, addedByUserId: owner.id }))));

    const refunded = await purchase(owner.id, home, from, 1_500n);
    await purchase(member.id, home, from, 2_500n);
    await purchase(owner.id, home, to, 800n);
    await purchase(owner.id, home, before, 9_000n);
    await purchase(owner.id, home, after, 9_000n);
    for (const date of [from, middle]) {
      const expenseId = await purchase(owner.id, home, date, 4_000n);
      await expect(recordExpenseAdjustment(owner.id, {
        householdId: home, expenseId, requestKey: randomUUID(), kind: "cancellation", reason: "Pomyłka",
      })).resolves.toBe("saved");
    }
    await expect(recordExpenseAdjustment(owner.id, {
      householdId: home, expenseId: refunded, requestKey: randomUUID(), kind: "refund", date: middle, amountMinor: 700n,
    })).resolves.toBe("saved");

    await auth.api.removeMember({
      headers: owner.headers, body: { organizationId: home, memberIdOrEmail: former.email },
    });
  }, 30_000);

  afterAll(async () => {
    await Promise.all([appPool.end(), authDb.$client.end()]);
  });

  it("returns only scheduled tasks in range from the selected household and the user's private list", async () => {
    const href = `/zadania?dom=${home}`;
    await expect(listTaskCalendarItems(member.id, home, from, to)).resolves.toEqual([
      { kind: "task", id: memberTask, date: from, time: null, title: "Prywatne domownika", href,
        private: true, done: false, shared: false, assigneeName: null, repeats: false, forecast: false },
      { kind: "task", id: sharedTask, date: to, time: null, title: "Wspólne", href,
        private: false, done: true, shared: true, assigneeName: "Domownik", repeats: false, forecast: false },
    ]);
  });

  it("includes each meal in range and links to the recipe or ISO week", async () => {
    await expect(listMealPlanCalendarItems(member.id, home, from, to)).resolves.toEqual([
      { kind: "meal", id: linkedMeal, date: from, time: null, title: "Pomidorowa", private: false,
        slot: "obiad", recipeId, servings: 4, href: `/przepisy/${recipeId}?dom=${home}` },
      { kind: "meal", id: manualMeal, date: to, time: null, title: "Kanapki", private: false,
        slot: "kolacja", recipeId: null, servings: 2, href: `/jadlospis?dom=${home}&tydzien=2026-W01` },
    ]);
  });

  it("merges positive pantry batches by product and expiry date", async () => {
    const items = await listPantryCalendarItems(member.id, home, from, to);
    expect(items.map(({ date, quantity, unit }) => ({ date, quantity, unit }))).toEqual(expect.arrayContaining([
      { date: from, quantity: 0.3, unit: "kg" },
      { date: from, quantity: 300, unit: "g" },
      { date: to, quantity: 0.5, unit: "kg" },
    ]));
    expect(items).toHaveLength(3);
    expect(new Set(items.map(({ id }) => id)).size).toBe(3);
    for (const item of items) {
      expect(item).toMatchObject({ kind: "expiry", time: null, href: `/zapasy?dom=${home}`, private: false });
    }
  });

  it("sums purchases per day and ignores all cancellations and refunds", async () => {
    await expect(listExpenseCalendarItems(member.id, home, from, to)).resolves.toEqual([
      { kind: "expenses", id: `expenses:${from}`, date: from, time: null, title: "Wydatki", private: false,
        href: `/budzet?dom=${home}&miesiac=2025-12&widok=wydatki`, totalMinor: "4000", count: 2 },
      { kind: "expenses", id: `expenses:${to}`, date: to, time: null, title: "Wydatki", private: false,
        href: `/budzet?dom=${home}&miesiac=2026-01&widok=wydatki`, totalMinor: "800", count: 1 },
    ]);
  });

  it("merges all four sources for a member and shows only private tasks without a household", async () => {
    const { items, householdAccessible } = await getCalendarSnapshot(member.id, home, from, to);
    expect(householdAccessible).toBe(true);
    expect(items.map(({ kind }) => kind).sort()).toEqual([
      "expenses", "expenses", "expiry", "expiry", "expiry", "meal", "meal", "task", "task",
    ]);
    expect(items.filter((item) => item.private).map(({ id }) => id)).toEqual([memberTask]);
    await expect(listCalendarItems(member.id, undefined, from, to)).resolves.toMatchObject({
      householdAccessible: true, items: [{ id: memberTask, kind: "task", href: "/zadania", private: true }],
    });
  });

  it("returns private tasks and reports missing access for a stranger and a former member", async () => {
    for (const [user, title] of [[stranger, "Prywatne gościa"], [former, "Prywatne byłego domownika"]] as const) {
      await expect(listCalendarItems(user.id, home, from, to)).resolves.toMatchObject({
        householdAccessible: false, items: [{ kind: "task", title, private: true, href: `/zadania?dom=${home}` }],
      });
      await expect(listCalendarItems(user.id, home, from, to, ["meal"])).resolves.toEqual({
        householdAccessible: false, items: [], truncated: false,
      });
      await expect(listMealPlanCalendarItems(user.id, home, from, to)).rejects.toBeInstanceOf(MealPlanAccessError);
      await expect(listPantryCalendarItems(user.id, home, from, to)).rejects.toBeInstanceOf(PantryAccessError);
      await expect(listExpenseCalendarItems(user.id, home, from, to)).rejects.toBeInstanceOf(BudgetAccessError);
    }
  });

  it("uses only the selected kinds, including empty and event-only selections", async () => {
    const result = await listCalendarItems(member.id, home, from, to, ["meal", "meal", "expenses"]);
    expect(result.householdAccessible).toBe(true);
    expect(result.items.map(({ kind }) => kind).sort()).toEqual(["expenses", "expenses", "meal", "meal"]);
    for (const kinds of [[], ["event"] as const]) {
      await expect(listCalendarItems(member.id, home, from, to, [...kinds])).resolves.toEqual({
        householdAccessible: true, items: [], truncated: false,
      });
    }
  });

  it("rejects ranges longer than 42 days at every entry point", async () => {
    for (const read of [
      listCalendarItems, listTaskCalendarItems, listMealPlanCalendarItems, listPantryCalendarItems, listExpenseCalendarItems,
    ]) {
      await expect(read(member.id, home, from, "2026-02-11")).rejects.toThrow(RangeError);
    }
  });
});

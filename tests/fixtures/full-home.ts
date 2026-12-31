/**
 * A household with something in every table the application can read, for the access probes
 * (tests/integration/access-database.test.ts, access-entry-points.test.ts). Every text starts with `secret`, so a leak is
 * easy to recognise. A new table needs a row here: the probe fails until its data can be asked for.
 */
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { member, session as sessions } from "../../src/db/auth-schema";
import { captureKeys } from "../../src/db/capture-schema";
import { appPool, asUser } from "../../src/db/database";
import { recipeIngredients } from "../../src/db/kitchen-schema";
import { mealPlanEntries } from "../../src/db/meal-plan-schema";
import { pushDeliveries, pushSubscriptions } from "../../src/db/notification-schema";
import { priceEntries, priceProductNames, priceShopNames } from "../../src/db/price-schema";
import { taskLists, taskSeries, taskSteps, tasks } from "../../src/db/task-schema";
import { weekReviewRejections } from "../../src/db/week-review-schema";
import { auth, authDb } from "../../src/lib/auth";
import { addDays } from "../../src/lib/iso-day";
import { todayInWarsaw } from "../../src/lib/warsaw-date";
import { createBill, listBills, settleTerm } from "../../src/modules/budget/bills/service";
import { recordPoolContribution } from "../../src/modules/budget/pool";
import { readSavingsGoals, saveSavingsGoal } from "../../src/modules/budget/savings";
import { saveBudgetPlan } from "../../src/modules/budget/service";
import { createCalendarEvent, deleteCalendarEvent } from "../../src/modules/calendar/events";
import { createCalendarFeed } from "../../src/modules/calendar/feed/service";
import { applyShoppingChanges } from "../../src/modules/kitchen/changes/service";
import { saveCookbookImport } from "../../src/modules/kitchen/cookbook/save";
import { correctShop, listProductPrices } from "../../src/modules/kitchen/prices/service";
import { createRecipe, getRecipe } from "../../src/modules/kitchen/recipes";
import { listShoppingItems, setShoppingItemChecked } from "../../src/modules/kitchen/shopping";
import { settleShoppingExpense } from "../../src/modules/kitchen/shopping-settlement";
import { commitMealPlanImport } from "../../src/modules/meal-plan/import";
import { addMealPlanEntry } from "../../src/modules/meal-plan/service";
import { saveSettings } from "../../src/modules/notifications/settings";
import { saveSubscription } from "../../src/modules/notifications/subscriptions";
import { cook } from "../../src/modules/cooking/service";
import { listPantryItems, savePantryReview } from "../../src/modules/pantry/service";
import { automaticLayout } from "../../src/modules/pulpit/cards";
import { saveDashboardLayout } from "../../src/modules/pulpit/layout";
import { addTask } from "../../src/modules/tasks/service";
import { completeStep, dismissReview, rejectDish } from "../../src/modules/week-review/service";
import { syntheticPhoto } from "./photo";
import { pushBrowser } from "./push-browser";

export const secret = "SEKRET-DOMU";
export const password = "haslo-do-testow-123";
export type Person = { id: string; name: string; email: string; sessionId: string; headers: Headers };

export async function person(name: string): Promise<Person> {
  const email = `${randomUUID()}@example.test`;
  const { headers, response } = await auth.api.signUpEmail({ body: { name, email, password }, returnHeaders: true });
  const [{ id: sessionId }] = await authDb.select({ id: sessions.id }).from(sessions).where(eq(sessions.userId, response.user.id));
  const cookie = headers.getSetCookie().map((entry) => entry.split(";")[0]).join("; ");
  return { id: response.user.id, name, email, sessionId, headers: new Headers({ cookie }) };
}

export async function household(owner: Person, name: string) {
  const home = await auth.api.createOrganization({ headers: owner.headers, body: { name, slug: `dom-${randomUUID()}` } });
  if (!home) throw new Error("No household");
  return home.id;
}

export const join = (homeId: string, userId: string) =>
  authDb.insert(member).values({ id: randomUUID(), organizationId: homeId, userId, role: "member", createdAt: new Date() });
export const leave = (homeId: string, userId: string) =>
  authDb.delete(member).where(and(eq(member.organizationId, homeId), eq(member.userId, userId)));

export const today = todayInWarsaw();
export const month = today.slice(0, 7);
/** The Monday of the current week. */
export const monday = addDays(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7));

const must = <T>(value: T | null | undefined, what: string): T => {
  if (value === null || value === undefined) throw new Error(`Full home: no ${what}`);
  return value;
};

/** `owner` and `partner` stay members; `former` has belonged to it and does not any more. */
export async function fullHome(former: Person) {
  const [owner, partner] = await Promise.all([person(`${secret} Ola`), person(`${secret} Jan`)]);
  const home = await household(owner, `${secret} dom`);
  await Promise.all([join(home, partner.id), join(home, former.id)]);
  const me = owner.id;

  // Tasks: an ordinary shared one with a step, one repeating in turns, a private one.
  const task = await addTask(me, { scope: "household", householdId: home, title: `${secret} zadanie`, plannedFor: today, note: `${secret} notatka`, steps: [`${secret} krok`, `${secret} drugi`], assignedUserId: me });
  const repeating = await addTask(me, {
    scope: "household", householdId: home, title: `${secret} kosz`, plannedFor: today, assignedUserId: null, turns: [me, partner.id],
    repeat: { mode: "completion", frequency: "daily", interval: 1 },
  });
  const privateTask = await addTask(me, { scope: "personal", title: `${secret} prywatne`, plannedFor: today, steps: [`${secret} krok`] });

  // Calendar: a repeating shared event with an exception, a private one.
  const event = await createCalendarEvent(me, home, {
    title: `${secret} wydarzenie`, day: today, startTime: "10:00", endTime: null, visibility: "shared",
    repeat: { frequency: "daily", interval: 1, count: 5 },
  });
  await deleteCalendarEvent(me, { id: event.id, occurrence: addDays(today, 1), scope: "only" });
  const single = await createCalendarEvent(me, home, { title: `${secret} wizyta`, day: today, startTime: null, endTime: null, visibility: "shared" });
  const privateEvent = await createCalendarEvent(me, undefined, { title: `${secret} prywatne`, day: today, startTime: null, endTime: null, visibility: "private" });
  const feedToken = must(await createCalendarFeed(me), "feed");
  const formerFeedToken = must(await createCalendarFeed(former.id), "feed of the former member");

  // Kitchen.
  const recipeInput = { title: `${secret} zupa`, servings: 2, instructions: `${secret} gotuj`, ingredients: [{ name: `${secret} por`, quantity: 1, unit: "szt" as const }] };
  const recipe = await createRecipe(me, home, recipeInput, { kind: "set", photo: syntheticPhoto() });
  const photo = must((await getRecipe(me, recipe)).photo, "photo").id;
  const plainRecipe = await createRecipe(me, home, { ...recipeInput, title: `${secret} bez zdjęcia` });
  await saveCookbookImport(me, {
    householdId: home, requestKey: randomUUID(), book: `${secret} książka`, allowDuplicates: [], recipes: [{ ...recipeInput, title: `${secret} z książki` }],
  } as Parameters<typeof saveCookbookImport>[1]);
  const meal = (await addMealPlanEntry(me, home, { day: today, slot: "obiad", recipeId: recipe, servings: 2 })).id;
  await commitMealPlanImport(me, home, {
    requestKey: randomUUID(), mode: "append", createRecipes: [],
    raw: JSON.stringify({ format: "life-os/jadlospis", version: 1, days: [{ date: today, meals: [{ slot: "kolacja", title: `${secret} kanapki` }] }] }),
  });
  const names = ["mleko", "ser", "chleb"].map((name) => `${secret} ${name}`);
  await applyShoppingChanges(me, home, names.map((name) => {
    const id = randomUUID();
    return { id, change: { kind: "add" as const, id, name, quantity: 1, unit: "szt" as const } };
  }));
  const listed = async (name: string) => must((await listShoppingItems(me, home)).find((item) => item.name === `${secret} ${name}`), name);
  const toBuy = (await listed("mleko")).id;
  await setShoppingItemChecked(me, (await listed("ser")).id, true);
  const bought = await listed("ser");
  await savePantryReview(me, home, { requestKey: randomUUID(), changes: [], additions: [{ name: `${secret} ryż`, quantity: 2, unit: "opak", packageQuantity: 500, packageUnit: "g", expiresOn: null }] });
  // Cooked on its own, so the planned dish can still be cooked and shopped for.
  const dish = (await getRecipe(me, plainRecipe)).ingredients[0];
  await savePantryReview(me, home, { requestKey: randomUUID(), changes: [], additions: [{ name: `${secret} por`, quantity: 5, unit: "szt", expiresOn: null }] });
  const seen = async () => (await listPantryItems(me, home)).map(({ id, revision }) => ({ id, revision }));
  const cooked = await cook(me, {
    requestKey: randomUUID(), source: { recipeId: plainRecipe }, servings: 2, rows: [{ id: dish.id, include: true, amount: null }], sizes: [], seen: await seen(),
  });
  if (cooked.status !== "saved") throw new Error(`Full home: cooking ${cooked.status}`);
  const stock = await listPantryItems(me, home);
  const pantry = must(stock.find(({ name }) => name === `${secret} ryż`), "rice");
  const leek = must(stock.find(({ name }) => name === `${secret} por`), "leek");

  // Budget: a plan, money in the pool, a goal, a purchase with prices, a bill paid and a bill to pay.
  await saveBudgetPlan(me, {
    householdId: home, month, revision: 0, limits: { housing: 1n, bills: 1n, food: 1n, transport: 1n, other: 1n },
    contributions: new Map([me, partner.id, former.id].map((id) => [id, 100n])),
  });
  await recordPoolContribution(me, { householdId: home, requestKey: randomUUID(), amountMinor: 1_000_000n, contributionDate: today, contributorId: me });
  await saveSavingsGoal(me, { householdId: home, requestKey: randomUUID(), kind: "create", title: `${secret} cel`, targetMinor: 500_000n });
  const goal = must((await asUser(me, (tx) => readSavingsGoals(tx, home, month)))[0], "goal").id;
  await saveSavingsGoal(me, { householdId: home, requestKey: randomUUID(), kind: "reserve", goalId: goal, amountMinor: 10_000n });
  const settled = await settleShoppingExpense(me, {
    householdId: home, requestKey: randomUUID(), title: `${secret} sklep`, category: "food", amountMinor: 1_500n, expenseDate: today, source: "pool",
  }, [], {
    toBuy: [], added: [{ name: `${secret} masło`, quantity: 1, unit: "szt" }],
    prices: { seller: `${secret} sklep`, lines: ["masło", "jajka"].map((name, position) => ({
      position, receiptName: `${secret} ${name}`, name: `${secret} ${name}`, quantity: 1, unit: "szt" as const, amount: "799", chosen: true,
    })) },
  });
  if (settled.status !== "saved") throw new Error(`Full home: purchase ${settled.status}`);
  const [price] = await asUser(me, (tx) => tx.select().from(priceEntries).where(eq(priceEntries.householdId, home)));
  const expense = price.expenseId;
  const products = await listProductPrices(me, home, today);
  const productNames = await asUser(me, (tx) => tx.select().from(priceProductNames).where(eq(priceProductNames.householdId, home)));
  const product = must(productNames.find(({ nameKey }) => nameKey === price.nameKey), "product").productId;
  const otherProduct = must(products.find(({ id }) => id !== product), "second product").id;
  await correctShop(me, product, expense, `${secret} market`, true);
  const details = { category: "bills" as const, payerId: null, note: `${secret} umowa`, lastDay: null };
  // The last day of the month: a term from before the bill was added does not exist, so an earlier day fails after it.
  const schedule = { firstMonth: month, intervalMonths: 1, dueDay: 31, amountMinor: 5_000n, variable: false };
  for (const name of ["czynsz", "prąd"]) await createBill(me, home, randomUUID(), { ...details, name: `${secret} ${name}` }, schedule);
  const bills = await listBills(me, home);
  const [paidBill, openBill] = ["czynsz", "prąd"].map((name) => must(bills.find((bill) => bill.name === `${secret} ${name}`), name));
  const { result } = await settleTerm(me, { householdId: home, billId: paidBill.id, month, kind: "skip" });
  if (result !== "saved") throw new Error(`Full home: bill ${result}`);

  // Weekly review, what is the owner's alone, notifications.
  await completeStep({ userId: me, householdId: home, week: monday }, "miniony", "done");
  await rejectDish({ userId: me, householdId: home, week: monday }, { day: today, slot: "kolacja", recipeId: recipe, closed: false } as Parameters<typeof rejectDish>[1]);
  await dismissReview(me, addDays(monday, -7));
  await saveDashboardLayout(me, automaticLayout(["today", "bills"]));
  await saveSettings(me, { on: ["digest"], digestTime: "06:15", quiet: null, hideContent: true });
  await asUser(me, (tx) => tx.insert(captureKeys).values({ userId: me, entryId: randomUUID(), kind: "task", contentHash: "a".repeat(64) }));
  const browser = pushBrowser();
  await saveSubscription({ id: me, sessionId: owner.sessionId }, browser);
  await asUser(me, async (tx) => {
    const [{ id }] = await tx.select({ id: pushSubscriptions.id }).from(pushSubscriptions).where(eq(pushSubscriptions.userId, me));
    await tx.insert(pushDeliveries).values({ userId: me, subscriptionId: id, key: `task:${task}`, nextAttemptAt: new Date(), expiresAt: new Date(Date.now() + 60_000) });
  });

  const ids = await asUser(me, async (tx) => ({
    list: (await tx.select({ id: taskLists.id }).from(taskLists).where(eq(taskLists.householdId, home)))[0].id,
    series: (await tx.select({ id: taskSeries.id }).from(taskSeries))[0].id,
    step: (await tx.select({ id: taskSteps.id }).from(taskSteps).where(eq(taskSteps.taskId, task)))[0].id,
    repeatingDay: (await tx.select({ day: tasks.plannedFor }).from(tasks).where(eq(tasks.id, repeating)))[0].day,
    plainMeal: must((await tx.select().from(mealPlanEntries).where(eq(mealPlanEntries.householdId, home))).find(({ recipeId }) => recipeId === null), "plain meal").id,
    ingredient: (await tx.select({ id: recipeIngredients.id }).from(recipeIngredients).where(eq(recipeIngredients.recipeId, recipe)))[0].id,
    shop: (await tx.select().from(priceShopNames).where(eq(priceShopNames.householdId, home)))[0].shopKey,
  }));

  await leave(home, former.id);
  return {
    owner, partner, former, home, task, repeating, privateTask, event: event.id, single: single.id, privateEvent: privateEvent.id, feedToken, formerFeedToken,
    recipe, photo, plainRecipe, meal, toBuy, bought, pantry, leek, cooking: cooked.id, goal, expense, price: price.id, nameKey: price.nameKey, product, otherProduct, paidBill, openBill, browser, ...ids,
  };
}
export type FullHome = Awaited<ReturnType<typeof fullHome>>;

/** Runs one statement as `userId` in the application's role and rolls it back. */
export async function queryAs<Row extends Record<string, unknown>>(userId: string | null, query: string, params: unknown[] = []) {
  const client = await appPool.connect();
  try {
    await client.query("begin");
    if (userId !== null) await client.query("select set_config('life_os.user_id', $1, true)", [userId]);
    return await client.query<Row>(query, params);
  } finally {
    await client.query("rollback").catch(() => {});
    client.release();
  }
}

/** Every table the application's role can touch, with the columns it may write. */
export async function applicationTables() {
  const { rows } = await queryAs<{ name: string; readable: boolean; deletable: boolean; insertable: string[]; updatable: string[] }>(null, `
    select c.relname as name, has_table_privilege(c.oid, 'select') as readable, has_table_privilege(c.oid, 'delete') as deletable,
      coalesce(json_agg(a.attname order by a.attnum) filter (where has_column_privilege(c.oid, a.attnum, 'insert')), '[]') as insertable,
      coalesce(json_agg(a.attname order by a.attnum) filter (where has_column_privilege(c.oid, a.attnum, 'update')), '[]') as updatable
    from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm') and has_schema_privilege('public', 'usage')
      and (has_any_column_privilege(c.oid, 'select, insert, update') or has_table_privilege(c.oid, 'delete'))
    group by c.oid, c.relname order by c.relname`);
  return rows;
}

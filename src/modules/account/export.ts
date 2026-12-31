import { and, asc, eq, getTableColumns, inArray, sql } from "drizzle-orm";
import { budgetLines, budgetMonths, monthlyContributionPlans } from "../../db/budget-schema";
import { calendarEventExceptions, calendarEvents } from "../../db/calendar-schema";
import { cookedMealItems, cookedMeals } from "../../db/cooking-schema";
import { asUser, type AppTransaction } from "../../db/database";
import { expenses } from "../../db/expense-schema";
import { recipeIngredients, recipePhotos, recipes, shoppingListItems } from "../../db/kitchen-schema";
import { mealPlanEntries } from "../../db/meal-plan-schema";
import { pantryItems } from "../../db/pantry-schema";
import { taskLists, taskSeries, taskSteps, tasks } from "../../db/task-schema";
import { weekReviews, weekReviewSteps } from "../../db/week-review-schema";
import { readBills } from "../budget/bills/service";
import { maskToWeekdays } from "../calendar/recurrence";
import { readPricesForExport } from "../kitchen/prices/service";
import { seriesRule } from "../tasks/series";
import { inParts, Later, Rows } from "./export-json";

/** The file format, described in docs/eksport-format.md. Raise the version with every change that breaks a reader. */
export const exportFormat = "life-os/eksport";
export const exportVersion = 1;

type Person = { id: string; name: string; email: string };
type Household = { id: string; name: string };

/**
 * Everything the person may read, in one snapshot. Large lists are read while `consume` goes through them (`Rows`, `Later`),
 * so it has to finish with the data before it returns. All of it goes through the application role with RLS (`asUser`), and
 * every query also names its owner or household. Columns are listed one by one, so a new column never leaks into the
 * file by itself; user ids never go in, other members appear only by name.
 */
export function withAccountExport<T>(user: Person, households: readonly Household[], consume: (data: AccountExport) => Promise<T>, now = new Date()): Promise<T> {
  return asUser(user.id, async (tx) => consume(await accountExport(tx, user, households, now)), { isolationLevel: "repeatable read", accessMode: "read only" });
}

async function accountExport(tx: AppTransaction, user: Person, households: readonly Household[], now: Date) {
  const sorted = [...households].sort((a, b) => a.name.localeCompare(b.name, "pl") || a.id.localeCompare(b.id));
  return {
    format: exportFormat,
    version: exportVersion,
    exportedAt: now.toISOString(),
    account: { name: user.name, email: user.email },
    private: {
      tasks: await readTasks(tx, eq(taskLists.ownerUserId, user.id), ({ assignee: _, turns: __, ...task }) => task),
      events: await readEvents(tx, and(eq(calendarEvents.visibility, "private"), eq(calendarEvents.ownerUserId, user.id))),
      weekReviews: await readWeekReviews(tx, eq(weekReviews.ownerUserId, user.id), new Map([[user.id, user.name]])),
    },
    // One household after another: what is read whole for one is gone before the next.
    households: new Rows(async function* () {
      for (const household of sorted) {
        const data = await readHousehold(tx, user.id, household);
        if (data) yield data;
      }
    }),
  };
}

async function readHousehold(tx: AppTransaction, userId: string, { id, name }: Household) {
  // The roster is empty for anyone who is not an active member at this moment.
  const { rows: members } = await tx.execute<{ userId: string; name: string }>(sql`
    select user_id as "userId", name from public.budget_household_members(${id}) order by name, user_id
  `);
  if (members.length === 0) return null;
  const names = new Map(members.map((member) => [member.userId, member.name]));
  return {
    name,
    members: members.map((member) => ({ name: member.name, me: member.userId === userId })),
    tasks: await readTasks(tx, eq(taskLists.householdId, id), (task) => task),
    events: await readEvents(tx, and(eq(calendarEvents.visibility, "shared"), eq(calendarEvents.householdId, id))),
    recipes: await readRecipes(tx, id),
    mealPlan: new Later(() => tx.select({
      id: mealPlanEntries.id, day: mealPlanEntries.day, slot: mealPlanEntries.slot, position: mealPlanEntries.position,
      recipeId: mealPlanEntries.recipeId, title: mealPlanEntries.title, servings: mealPlanEntries.servings,
      note: mealPlanEntries.note, addedToListAt: mealPlanEntries.addedToListAt,
    }).from(mealPlanEntries).where(eq(mealPlanEntries.householdId, id))
      .orderBy(asc(mealPlanEntries.day), asc(mealPlanEntries.slot), asc(mealPlanEntries.position), asc(mealPlanEntries.id))),
    cookedMeals: await readCookedMeals(tx, id, names),
    shoppingList: new Later(() => tx.select({
      id: shoppingListItems.id, name: shoppingListItems.name, quantity: shoppingListItems.quantity, unit: shoppingListItems.unit,
      aisle: shoppingListItems.aisle, checked: shoppingListItems.checked, checkedAt: shoppingListItems.checkedAt,
      transferredAt: shoppingListItems.transferredAt, boughtQuantity: shoppingListItems.boughtQuantity,
      boughtUnit: shoppingListItems.boughtUnit, recipeId: shoppingListItems.recipeId, expenseId: shoppingListItems.expenseId,
      createdAt: shoppingListItems.createdAt,
    }).from(shoppingListItems).where(eq(shoppingListItems.householdId, id))
      .orderBy(asc(shoppingListItems.createdAt), asc(shoppingListItems.id))),
    pantry: new Later(() => tx.select({
      id: pantryItems.id, name: pantryItems.name, quantity: pantryItems.quantity, unit: pantryItems.unit,
      packageQuantity: pantryItems.packageQuantity, packageUnit: pantryItems.packageUnit,
      location: pantryItems.location, expiresOn: pantryItems.expiresOn, createdAt: pantryItems.createdAt, updatedAt: pantryItems.updatedAt,
    }).from(pantryItems).where(eq(pantryItems.householdId, id)).orderBy(asc(pantryItems.name), asc(pantryItems.id))),
    prices: new Later(() => readPricesForExport(tx, id)),
    budget: new Later(() => readBudget(tx, id)),
    weekReviews: await readWeekReviews(tx, eq(weekReviews.householdId, id), names),
  };
}

type Condition = ReturnType<typeof and>;

/** Cooked dishes, oldest first, with what each took from the pantry. Undone ones too. */
async function readCookedMeals(tx: AppTransaction, householdId: string, names: ReadonlyMap<string, string>) {
  const ids = await tx.select({ id: cookedMeals.id }).from(cookedMeals).where(eq(cookedMeals.householdId, householdId)).orderBy(asc(cookedMeals.cookedAt), asc(cookedMeals.id));
  return inParts(ids.map(({ id }) => id), 500, async (part) => {
    const rows = await tx.select({
      id: cookedMeals.id, recipeId: cookedMeals.recipeId, mealPlanEntryId: cookedMeals.mealPlanEntryId, title: cookedMeals.title, servings: cookedMeals.servings,
      cookedAt: cookedMeals.cookedAt, cookedBy: cookedMeals.cookedByUserId, undoneAt: cookedMeals.undoneAt, undoneBy: cookedMeals.undoneByUserId,
    }).from(cookedMeals).where(inArray(cookedMeals.id, part)).orderBy(asc(cookedMeals.cookedAt), asc(cookedMeals.id));
    const taken = Map.groupBy(await tx.select({
      cookedMealId: cookedMealItems.cookedMealId, name: cookedMealItems.name, quantity: cookedMealItems.quantity, unit: cookedMealItems.unit,
      packageQuantity: cookedMealItems.packageQuantity, packageUnit: cookedMealItems.packageUnit, location: cookedMealItems.location, expiresOn: cookedMealItems.expiresOn,
    }).from(cookedMealItems).where(inArray(cookedMealItems.cookedMealId, part)).orderBy(asc(cookedMealItems.position)), ({ cookedMealId }) => cookedMealId);
    const name = (id: string | null) => id === null ? null : names.get(id) ?? null;
    return rows.map(({ cookedBy, undoneBy, ...meal }) => ({
      ...meal, cookedBy: name(cookedBy), undoneBy: name(undoneBy), taken: (taken.get(meal.id) ?? []).map(({ cookedMealId: _, ...item }) => item),
    }));
  });
}

/** Weekly reviews, oldest first. Someone who is no longer a member has no name here, only `null`. */
async function readWeekReviews(tx: AppTransaction, scope: Condition, names: ReadonlyMap<string, string>) {
  const rows = await tx.select({
    id: weekReviews.id, week: weekReviews.week, startedAt: weekReviews.startedAt, finishedAt: weekReviews.finishedAt, finishedBy: weekReviews.finishedByUserId,
  }).from(weekReviews).where(scope).orderBy(asc(weekReviews.week));
  const steps = Map.groupBy(await tx.select({
    reviewId: weekReviewSteps.reviewId, step: weekReviewSteps.step, status: weekReviewSteps.status, at: weekReviewSteps.at, by: weekReviewSteps.userId,
  }).from(weekReviewSteps).innerJoin(weekReviews, eq(weekReviewSteps.reviewId, weekReviews.id)).where(scope)
    .orderBy(asc(weekReviewSteps.at)), ({ reviewId }) => reviewId);
  const name = (id: string | null) => id === null ? null : names.get(id) ?? null;
  return rows.map(({ id, finishedBy, ...review }) => ({
    ...review, finishedBy: name(finishedBy),
    steps: (steps.get(id) ?? []).map(({ step, status, at, by }) => ({ step, status, at, by: name(by) })),
  }));
}

/** How many tasks or events are read at once: each may hold a long note. */
const longRows = 200;

/** `shape` leaves out what the file does not say about this list. */
async function readTasks<T>(tx: AppTransaction, scope: Condition, shape: (task: Awaited<ReturnType<typeof readTaskPart>>[number]) => T) {
  const ids = await tx.select({ id: tasks.id }).from(tasks).innerJoin(taskLists, eq(tasks.taskListId, taskLists.id))
    .where(scope).orderBy(asc(tasks.createdAt), asc(tasks.id));
  const series = await readSeries(tx, scope);
  return inParts(ids.map(({ id }) => id), longRows, async (part) => (await readTaskPart(tx, part, series)).map(shape));
}

type Series = Awaited<ReturnType<typeof readSeries>>;

async function readTaskPart(tx: AppTransaction, ids: string[], { repeats, people }: Series) {
  const rows = await tx.select({
    id: tasks.id, title: tasks.title, status: tasks.status, plannedFor: tasks.plannedFor, plannedTime: tasks.plannedTime,
    reminderMinutes: tasks.reminderMinutes, note: tasks.note,
    assignee: sql<string | null>`assignee.name`, completedAt: tasks.completedAt, createdAt: tasks.createdAt, updatedAt: tasks.updatedAt,
    seriesId: tasks.seriesId, seriesDay: tasks.seriesDay,
  }).from(tasks).innerJoin(taskLists, eq(tasks.taskListId, taskLists.id))
    .leftJoin(sql`lateral public.read_task_assignee(${tasks.id}) as assignee`, sql`true`)
    .where(inArray(tasks.id, ids)).orderBy(asc(tasks.createdAt), asc(tasks.id));
  const steps = Map.groupBy(await tx.select({ taskId: taskSteps.taskId, title: taskSteps.title, done: taskSteps.done }).from(taskSteps)
    .where(inArray(taskSteps.taskId, ids)).orderBy(asc(taskSteps.taskId), asc(taskSteps.position)), ({ taskId }) => taskId);
  return rows.map((task) => ({
    ...task, plannedTime: minutes(task.plannedTime),
    steps: (steps.get(task.id) ?? []).map(({ title, done }) => ({ title, done })),
    repeat: (task.seriesId && repeats.get(task.seriesId)) || null,
    turns: (task.seriesId && people.get(task.seriesId)?.map(({ name }) => name)) || null,
  }));
}

async function readSeries(tx: AppTransaction, scope: Condition) {
  const people = Map.groupBy(await tx.select({ seriesId: taskSeries.id, name: sql<string>`person.name` }).from(taskSeries)
    .innerJoin(taskLists, eq(taskSeries.taskListId, taskLists.id))
    .innerJoin(sql`lateral public.read_task_series_people(${taskSeries.id}) as person`, sql`person.is_active`)
    .where(scope).orderBy(asc(taskSeries.id), sql`person.queue_position`), ({ seriesId }) => seriesId);
  const series = await tx.select({
    id: taskSeries.id, repeatMode: taskSeries.repeatMode, startDay: taskSeries.startDay, repeatFrequency: taskSeries.repeatFrequency,
    repeatInterval: taskSeries.repeatInterval, repeatWeekdays: taskSeries.repeatWeekdays, repeatMonthly: taskSeries.repeatMonthly,
    repeatUntil: taskSeries.repeatUntil, repeatCount: taskSeries.repeatCount,
  }).from(taskSeries).innerJoin(taskLists, eq(taskSeries.taskListId, taskLists.id)).where(scope);
  const repeats = new Map(series.map(({ id, ...columns }) => {
    const rule = seriesRule(columns);
    return [id, rule.mode === "calendar"
      ? { mode: rule.mode, startDay: rule.startDay, ...rule.rule }
      : { mode: rule.mode, frequency: rule.frequency, interval: rule.interval }];
  }));
  return { repeats, people };
}

const minutes = (time: string | null) => time?.slice(0, 5) ?? null;

async function readEvents(tx: AppTransaction, scope: Condition) {
  const ids = await tx.select({ id: calendarEvents.id }).from(calendarEvents).where(scope).orderBy(asc(calendarEvents.day), asc(calendarEvents.id));
  return inParts(ids.map(({ id }) => id), longRows, (part) => readEventPart(tx, part));
}

async function readEventPart(tx: AppTransaction, ids: string[]) {
  const rows = await tx.select().from(calendarEvents).where(inArray(calendarEvents.id, ids)).orderBy(asc(calendarEvents.day), asc(calendarEvents.id));
  const exceptions = await tx.select(getTableColumns(calendarEventExceptions)).from(calendarEventExceptions)
    .where(inArray(calendarEventExceptions.eventId, ids)).orderBy(asc(calendarEventExceptions.occurrenceDay));
  const byEvent = Map.groupBy(exceptions, ({ eventId }) => eventId);
  return rows.map((event) => ({
    id: event.id, day: event.day, startTime: minutes(event.startTime), endTime: minutes(event.endTime),
    reminderMinutes: event.reminderMinutes,
    title: event.title, location: event.location, note: event.note,
    repeat: event.repeatFrequency && {
      frequency: event.repeatFrequency, interval: event.repeatInterval,
      weekdays: event.repeatWeekdays === null ? null : maskToWeekdays(event.repeatWeekdays),
      monthlyMode: event.repeatMonthly, until: event.repeatUntil, count: event.repeatCount,
    },
    exceptions: (byEvent.get(event.id) ?? []).map((exception) => exception.cancelled
      ? { occurrenceDay: exception.occurrenceDay, cancelled: true }
      : {
        occurrenceDay: exception.occurrenceDay, cancelled: false, day: exception.day, startTime: minutes(exception.startTime),
        endTime: minutes(exception.endTime), title: exception.title, location: exception.location, note: exception.note,
      }),
    createdAt: event.createdAt, updatedAt: event.updatedAt,
  }));
}

async function readRecipes(tx: AppTransaction, householdId: string) {
  const ids = await tx.select({ id: recipes.id }).from(recipes).where(eq(recipes.householdId, householdId)).orderBy(asc(recipes.title), asc(recipes.id));
  return inParts(ids.map(({ id }) => id), 50, (part) => readRecipePart(tx, part));
}

async function readRecipePart(tx: AppTransaction, ids: string[]) {
  const rows = await tx.select({
    id: recipes.id, title: recipes.title, servings: recipes.servings, prepMinutes: recipes.prepMinutes,
    instructions: recipes.instructions, sourceUrl: recipes.sourceUrl, sourceBook: recipes.sourceBook,
    sourcePage: recipes.sourcePage, sourcePageInFile: recipes.sourcePageInFile,
    createdAt: recipes.createdAt, updatedAt: recipes.updatedAt,
    photo: { id: recipePhotos.id, width: recipePhotos.width, height: recipePhotos.height },
  }).from(recipes).leftJoin(recipePhotos, eq(recipePhotos.recipeId, recipes.id)).where(inArray(recipes.id, ids)).orderBy(asc(recipes.title), asc(recipes.id));
  const ingredients = await tx.select({
    recipeId: recipeIngredients.recipeId, quantity: recipeIngredients.quantity, unit: recipeIngredients.unit,
    name: recipeIngredients.name, shoppingName: recipeIngredients.shoppingName, note: recipeIngredients.note,
    usuallyAtHome: recipeIngredients.usuallyAtHome,
  }).from(recipeIngredients).where(inArray(recipeIngredients.recipeId, ids)).orderBy(asc(recipeIngredients.position));
  const byRecipe = Map.groupBy(ingredients, ({ recipeId }) => recipeId);
  return rows.map(({ photo, ...recipe }) => ({
    ...recipe,
    // One picture at a time: read when its recipe is written and forgotten after it.
    photo: photo && new Later(() => readPhoto(tx, photo)),
    ingredients: (byRecipe.get(recipe.id) ?? []).map(({ recipeId: _, ...ingredient }) => ingredient),
  }));
}

async function readPhoto(tx: AppTransaction, { id, width, height }: { id: string; width: number; height: number }) {
  const [{ bytes }] = await tx.select({ bytes: recipePhotos.photo }).from(recipePhotos).where(eq(recipePhotos.id, id));
  return { mediaType: "image/jpeg", width, height, base64: bytes.toString("base64") };
}

const month = (day: string) => day.slice(0, 7);

/**
 * Amounts are strings of whole grosze: a JSON number would lose precision above 2^53. The journal and the goals' history
 * are closed to the application role: functions that check membership return the pool's contributions and the goals'
 * history, and goal plans are read month by month through the same function the screen uses.
 */
async function readBudget(tx: AppTransaction, householdId: string) {
  const months = await tx.select({ month: budgetMonths.month }).from(budgetMonths)
    .where(eq(budgetMonths.householdId, householdId)).orderBy(asc(budgetMonths.month));
  const limits = await tx.select().from(budgetLines).where(eq(budgetLines.householdId, householdId)).orderBy(asc(budgetLines.category));
  const contributions = await tx.select().from(monthlyContributionPlans).where(eq(monthlyContributionPlans.householdId, householdId))
    .orderBy(asc(monthlyContributionPlans.participantName), asc(monthlyContributionPlans.participantUserId));

  const purchases = await tx.select({
    id: expenses.id, date: expenses.expenseDate, title: expenses.title, category: expenses.category,
    amountMinor: expenses.amountMinor, payerName: expenses.payerName,
  }).from(expenses).where(eq(expenses.householdId, householdId)).orderBy(asc(expenses.expenseDate), asc(expenses.id));
  const { rows: goalPurchases } = await tx.execute<{ expenseId: string; goal: string }>(sql`
    select expense_id as "expenseId", goal_title as goal
    from public.read_household_expense_goals(${householdId}, '1000-01-01'::date, '9999-12-31'::date)
  `);
  const goalOf = new Map(goalPurchases.map(({ expenseId, goal }) => [expenseId, goal]));
  // Each correction belongs to one purchase, so reading the months with purchases finds every one of them once.
  const { rows: adjustments } = await tx.execute<{ expenseId: string; kind: string; date: string; amountMinor: string; reason: string | null }>(sql`
    select a.expense_id as "expenseId", a.kind, a.adjustment_date as date, a.amount_minor::text as "amountMinor", a.reason
    from (select distinct to_char(expense_date, 'YYYY-MM') as month from public.expenses where household_id = ${householdId}) as m
    cross join lateral public.read_household_expense_adjustments(${householdId}, (m.month || '-01')::date) as a
    where left(a.expense_date, 7) = m.month
    order by a.adjustment_date, a.id
  `);
  const adjustmentsOf = Map.groupBy(adjustments, ({ expenseId }) => expenseId);

  const { rows: [pool] } = await tx.execute<{ balance: string }>(sql`
    select balance_minor::text as balance from public.read_household_pool(${householdId}, '2000-01-01'::date)
  `);
  const { rows: poolContributions } = await tx.execute<{ month: string; amountMinor: string }>(sql`
    select to_char(m, 'YYYY-MM') as month, p.month_contributions_minor::text as "amountMinor"
    from generate_series(timestamp '2000-01-01', now()::timestamp + interval '1 day', interval '1 month') as m
    cross join lateral public.read_household_pool(${householdId}, m::date) as p
    where p.month_contributions_minor > 0 order by m
  `);
  const { rows: poolEntries } = await tx.execute<{ date: string; amountMinor: string; name: string | null }>(sql`
    select contribution_date as date, amount_minor::text as "amountMinor", name from public.read_household_pool_contributions(${householdId})
  `);
  const { rows: goalEvents } = await tx.execute<{ goalId: string; kind: string; amountMinor: string; expenseId: string | null; recordedAt: string }>(sql`
    select goal_id as "goalId", kind, amount_minor::text as "amountMinor", expense_id as "expenseId",
           to_char(recorded_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "recordedAt"
    from public.read_household_savings_history(${householdId})
  `);
  const { rows: goals } = await tx.execute<{ id: string; title: string; targetMinor: string; reservedMinor: string }>(sql`
    select id, title, target_minor::text as "targetMinor", reserved_minor::text as "reservedMinor"
    from public.read_household_savings_goals(${householdId}, '2000-01-01'::date)
  `);
  const { rows: goalPlans } = goals.length === 0 ? { rows: [] } : await tx.execute<{ goalId: string; month: string; amountMinor: string }>(sql`
    select g.id as "goalId", to_char(m, 'YYYY-MM') as month, g.planned_minor::text as "amountMinor"
    from generate_series(timestamp '2000-01-01', timestamp '2100-12-01', interval '1 month') as m
    cross join lateral public.read_household_savings_goals(${householdId}, m::date) as g
    where g.planned_minor > 0 order by m
  `);

  return {
    currency: "PLN",
    plans: months.map((plan) => ({
      month: month(plan.month),
      limits: limits.filter((line) => line.month === plan.month)
        .map(({ category, plannedMinor }) => ({ category, amountMinor: String(plannedMinor) })),
      contributions: contributions.filter((line) => line.month === plan.month)
        .map(({ participantName, plannedMinor }) => ({ name: participantName, amountMinor: String(plannedMinor) })),
    })),
    expenses: purchases.map(({ amountMinor, payerName, ...purchase }) => ({
      ...purchase,
      amountMinor: String(amountMinor),
      paidFrom: goalOf.has(purchase.id) ? "goal" : payerName === null ? "pool" : "member",
      payerName,
      goal: goalOf.get(purchase.id) ?? null,
      adjustments: (adjustmentsOf.get(purchase.id) ?? []).map(({ expenseId: _, ...adjustment }) => adjustment),
    })),
    pool: {
      balanceMinor: pool?.balance ?? "0",
      reservedMinor: String(goals.reduce((sum, goal) => sum + BigInt(goal.reservedMinor), 0n)),
      contributions: poolContributions,
      contributionEntries: poolEntries,
    },
    goals: goals.map((goal) => ({
      ...goal, plans: goalPlans.filter(({ goalId }) => goalId === goal.id).map(({ goalId: _, ...plan }) => plan),
      history: goalEvents.filter(({ goalId }) => goalId === goal.id).map(({ goalId: _, ...event }) => event),
    })),
    bills: await readRecurringBills(tx, householdId),
  };
}

/** Recurring bills with every version of their amount and schedule, and what happened to each settled term. */
async function readRecurringBills(tx: AppTransaction, householdId: string) {
  const { rows: members } = await tx.execute<{ userId: string; name: string }>(sql`
    select user_id as "userId", name from public.budget_household_members(${householdId})
  `);
  const nameOf = new Map(members.map(({ userId, name }) => [userId, name]));
  return (await readBills(tx, householdId)).map((bill) => ({
    id: bill.id, name: bill.name, category: bill.category, paidFrom: bill.payerId === null ? "pool" : "member",
    payerName: bill.payerId === null ? null : nameOf.get(bill.payerId) ?? null, note: bill.note, createdOn: bill.createdOn, lastDay: bill.lastDay,
    versions: bill.versions.map(({ amountMinor, ...version }) => ({ ...version, amountMinor: String(amountMinor) })),
    terms: bill.settlements.map((term) => ({
      month: term.month, dueOn: term.dueOn, status: term.status, expenseId: term.status === "paid" ? term.expenseId : null,
    })),
  }));
}

export type AccountExport = Awaited<ReturnType<typeof accountExport>>;

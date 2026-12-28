import "dotenv/config";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { headers } from "next/headers";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { member } from "../../src/db/auth-schema";
import { appPool, asUser } from "../../src/db/database";
import { weekReviewRejections, weekReviews, weekReviewSteps } from "../../src/db/week-review-schema";
import { auth, authDb } from "../../src/lib/auth";
import { todayInWarsaw, warsawInstant } from "../../src/lib/warsaw-date";
import { buildAccountExport } from "../../src/modules/account/export";
import { createRecipe } from "../../src/modules/kitchen/recipes";
import { listShoppingItems } from "../../src/modules/kitchen/shopping";
import { addMealPlanEntry, fillEmptyMeals, listMealPlan, listRecipeUses } from "../../src/modules/meal-plan/service";
import { defaultSettings } from "../../src/modules/notifications/settings-form";
import { getSettings, saveSettings } from "../../src/modules/notifications/settings";
import { reviewWindow, weekReviewInvitation } from "../../src/modules/notifications/sources/review";
import { addTask, listTasks, listTasksDoneBetween, setTaskStatus } from "../../src/modules/tasks/service";
import {
  addReviewShoppingAction, addToListAction, completeStepAction, decideTaskAction, planDishesAction, rejectDishAction, removePlannedDishAction,
} from "../../src/modules/week-review/actions";
import {
  completeStep, dismissReview, findWaitingReview, finishReview, readInvitation, readReview, rejectDish, reopenMeal, WeekReviewAccessError,
} from "../../src/modules/week-review/service";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({ headers: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error(`REDIRECT ${url}`); } }));

type Person = { id: string; name: string; email: string; headers: Headers };
async function account(name: string): Promise<Person> {
  const email = `${randomUUID()}@example.test`;
  const { headers: sent, response } = await auth.api.signUpEmail({ body: { name, email, password: randomUUID() }, returnHeaders: true });
  return { id: response.user.id, name, email, headers: new Headers({ cookie: sent.getSetCookie().map((entry) => entry.split(";")[0]).join("; ") }) };
}
async function household(owner: Person, ...others: Person[]) {
  const home = await auth.api.createOrganization({ headers: owner.headers, body: { name: "Dom testowy", slug: randomUUID() } });
  for (const { id } of others) await authDb.insert(member).values({ id: randomUUID(), organizationId: home!.id, userId: id, role: "member", createdAt: new Date() });
  return home!.id;
}
const as = (person: Person) => vi.mocked(headers).mockResolvedValue(person.headers as never);
function form(fields: Record<string, string | string[]>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) for (const item of [value].flat()) data.append(name, item);
  return data;
}

const week = "2026-12-07";
const [monday, tuesday, sunday] = [week, "2026-12-08", "2026-12-13"];
const today = todayInWarsaw();
let ola: Person;
let jan: Person;
let stranger: Person;
let home: string;
let strangersHome: string;

beforeAll(async () => { [ola, jan, stranger] = await Promise.all(["Ola", "Jan", "Obcy"].map(account)); strangersHome = await household(stranger); }, 30_000);
beforeEach(async () => { home = await household(ola, jan); });
afterAll(async () => { await Promise.all([appPool.end(), authDb.$client.end()]); });

const scope = (person: Person, householdId: string | undefined = home) => ({ userId: person.id, householdId, week });
const recipe = (title: string, ingredients = [{ name: "makaron", quantity: 250, unit: "g" as const }]) =>
  createRecipe(ola.id, home, { title, servings: 2, instructions: "", ingredients });

describe("the review of a household", () => {
  it("is one for everybody: two people at once get one row, and each step keeps the first one to go through it", async () => {
    expect(await readReview(scope(ola))).toEqual({ steps: [], finished: null, rejections: [] });
    await Promise.all([completeStep(scope(ola), "miniony", "done"), completeStep(scope(jan), "tydzien", "done"), completeStep(scope(jan), "miniony", "done")]);
    const { steps } = await readReview(scope(ola));
    expect(steps.map(({ step }) => step).sort()).toEqual(["miniony", "tydzien"]);
    expect(await readReview(scope(jan))).toEqual(await readReview(scope(ola)));
    expect(await asUser(ola.id, (tx) => tx.$count(weekReviews, eq(weekReviews.householdId, home)))).toBe(1);
  });

  it("lets a skipped step be done later, but not the other way round", async () => {
    await completeStep(scope(ola), "zakupy", "skipped");
    await completeStep(scope(jan), "zakupy", "done");
    await completeStep(scope(ola), "zakupy", "skipped");
    expect((await readReview(scope(ola))).steps).toMatchObject([{ step: "zakupy", status: "done", userId: jan.id }]);
  });

  it("is finished once, by the first one", async () => {
    await finishReview(scope(jan));
    const { finished } = await readReview(scope(ola));
    await finishReview(scope(ola));
    expect((await readReview(scope(ola))).finished).toEqual(finished);
    expect(finished?.userId).toBe(jan.id);
  });

  it("without a household is the person's own", async () => {
    const own = { userId: ola.id, week };
    await finishReview(own);
    expect((await readReview(own)).finished?.userId).toBe(ola.id);
    expect((await readReview({ userId: jan.id, week })).finished).toBeNull();
    expect((await readReview(scope(ola))).finished).toBeNull();
  });

  it("is closed to others, in the services and in the database", async () => {
    const soup = await recipe("Zupa");
    await rejectDish(scope(ola), { day: monday, slot: "obiad", recipeId: soup, closed: false });
    await completeStep(scope(ola), "miniony", "done");
    for (const attempt of [() => readReview(scope(stranger)), () => completeStep(scope(stranger), "miniony", "done"), () => finishReview(scope(stranger)), () => readInvitation(scope(stranger))]) {
      await expect(attempt()).rejects.toThrow(WeekReviewAccessError);
    }
    const [{ id }] = await asUser(ola.id, (tx) => tx.select({ id: weekReviews.id }).from(weekReviews).where(eq(weekReviews.householdId, home)));
    const seen = (table: typeof weekReviewSteps | typeof weekReviewRejections) => asUser(stranger.id, (tx) => tx.$count(table, eq(table.reviewId, id)));
    expect([await seen(weekReviewSteps), await seen(weekReviewRejections)]).toEqual([0, 0]);
    const refused = (operation: Promise<unknown>) => expect(operation.catch((error) => { throw error.cause ?? error; })).rejects.toMatchObject({ code: "42501" });
    await refused(asUser(stranger.id, (tx) => tx.insert(weekReviewSteps).values({ reviewId: id, step: "zakupy", status: "done", userId: stranger.id })));
    // Nobody signs for somebody else either.
    await refused(asUser(ola.id, (tx) => tx.insert(weekReviewSteps).values({ reviewId: id, step: "zakupy", status: "done", userId: jan.id })));
    await refused(asUser(ola.id, (tx) => tx.update(weekReviews).set({ finishedAt: new Date(), finishedByUserId: jan.id }).where(eq(weekReviews.id, id))));
    await finishReview(scope(ola));
    expect((await asUser(jan.id, (tx) => tx.update(weekReviews).set({ finishedAt: new Date(), finishedByUserId: jan.id }).where(eq(weekReviews.id, id)))).rowCount).toBe(0);
  });

  it("signs a step and leads on, and says so when the household is gone", async () => {
    as(ola);
    const step = { dom: home, week, step: "miniony", next: "tydzien", status: "done" };
    await expect(completeStepAction({}, form(step))).rejects.toThrow(`REDIRECT /przeglad?dom=${home}&tydzien=2026-W50&krok=tydzien`);
    await expect(completeStepAction({}, form(step))).rejects.toThrow("REDIRECT");
    expect((await readReview(scope(ola))).steps).toHaveLength(1);
    expect(await completeStepAction({}, form({ ...step, dom: strangersHome }))).toEqual({ error: "To gospodarstwo jest już niedostępne." });
    expect((await completeStepAction({}, form({ ...step, week: tuesday }))).error).toBeDefined();
  });
});

describe("decisions about tasks", () => {
  const empty = { results: {} };
  const task = (more: object = {}) => addTask(ola.id, { scope: "household", householdId: home, title: "Oddać książki", plannedFor: "2026-12-01", ...more } as never);
  const read = async (id: string, person = ola) => (await listTasks(person.id, home)).find((row) => row.id === id);
  const decide = (person: Person, fields: Record<string, string>) => { as(person); return decideTaskAction(empty, form({ title: "Oddać książki", seenDay: "2026-12-01", ...fields })); };

  it("moves once and does not write over somebody else's day", async () => {
    const id = await task();
    const move = { id, op: "move", day: tuesday };
    expect((await decide(ola, move)).results[id]).toMatchObject({ op: "move", day: tuesday });
    expect((await decide(ola, move)).error).toBeUndefined();
    expect((await decide(jan, { ...move, day: sunday })).error).toContain("nic nie nadpisano");
    expect((await read(id))?.plannedFor).toBe(tuesday);
    // Correcting one's own slip: from the day it is on now.
    expect((await decide(ola, { ...move, day: sunday, seenDay: tuesday })).error).toBeUndefined();
    expect((await read(id))?.plannedFor).toBe(sunday);
  });

  it("gives to a member once, never to an outsider", async () => {
    const id = await task({ assignedUserId: ola.id });
    const give = { id, op: "give", person: jan.id, seenPerson: ola.id };
    expect((await decide(ola, give)).results[id]).toMatchObject({ person: jan.id });
    expect((await decide(ola, give)).error).toBeUndefined();
    expect((await decide(ola, { ...give, person: stranger.id, seenPerson: jan.id })).error).toBeDefined();
    expect((await decide(ola, { ...give, person: ola.id, seenPerson: ola.id })).error).toContain("nic nie nadpisano");
    expect((await read(id))?.assignedUserId).toBe(jan.id);
  });

  it("passes the turn and keeps the order of those who take turns", async () => {
    const rule = { frequency: "weekly", interval: 1, weekdays: [2], monthlyMode: null, until: null, count: null };
    const id = await task({ repeat: { mode: "calendar", rule }, turns: [ola.id, jan.id] });
    expect((await decide(ola, { id, op: "give", person: jan.id, seenPerson: ola.id })).error).toBeUndefined();
    expect((await read(id))?.turns.map(({ userId }) => userId)).toEqual([jan.id, ola.id]);
  });

  it("skips, completes and deletes once", async () => {
    const rule = { frequency: "weekly", interval: 1, weekdays: [2], monthlyMode: null, until: null, count: null };
    const repeating = await task({ repeat: { mode: "calendar", rule } });
    await decide(ola, { id: repeating, op: "skip" });
    const next = (await read(repeating))?.plannedFor;
    expect((await decide(ola, { id: repeating, op: "skip" })).error).toBeUndefined();
    expect((await read(repeating))?.plannedFor).toBe(next);

    const done = await task();
    for (let again = 0; again < 2; again += 1) expect((await decide(ola, { id: done, op: "done" })).results[done].op).toBe("done");

    const gone = await task();
    expect((await decide(jan, { id: gone, op: "delete", seenDay: tuesday })).error).toBeDefined();
    expect(await read(gone)).toBeDefined();
    for (let again = 0; again < 2; again += 1) expect((await decide(jan, { id: gone, op: "delete" })).results[gone].op).toBe("delete");
    expect(await read(gone)).toBeUndefined();
  });

  it("leaves private tasks to their owner", async () => {
    const id = await addTask(ola.id, { scope: "personal", title: "Moje", plannedFor: "2026-12-01" });
    expect((await decide(jan, { id, op: "move", day: tuesday })).error).toBeDefined();
    await setTaskStatus(ola.id, { id, status: "DONE" });
    expect((await listTasksDoneBetween(ola.id, home, today, today)).map(({ title }) => title)).toContain("Moje");
    expect((await listTasksDoneBetween(jan.id, home, today, today)).map(({ title }) => title)).not.toContain("Moje");
    expect(await listTasksDoneBetween(ola.id, home, "2020-01-01", "2020-01-07")).toEqual([]);
  });
});

describe("dishes", () => {
  it("fill empty meals once and never replace what is planned", async () => {
    const [soup, stew] = [await recipe("Zupa"), await recipe("Gulasz")];
    await addMealPlanEntry(jan.id, home, { day: tuesday, slot: "obiad", title: "Pizza na mieście" });
    const meals = [{ day: monday, slot: "obiad" as const, recipeId: soup }, { day: tuesday, slot: "obiad" as const, recipeId: stew }, { day: sunday, slot: "obiad" as const, recipeId: randomUUID() }];
    expect((await fillEmptyMeals(ola.id, home, meals)).map(({ outcome }) => outcome)).toEqual(["planned", "taken", "gone"]);
    expect((await fillEmptyMeals(ola.id, home, meals))[0].outcome).toBe("already");
    expect((await listMealPlan(ola.id, home, monday, sunday)).map(({ title }) => title)).toEqual(["Zupa", "Pizza na mieście"]);
    expect(await listRecipeUses(ola.id, home, tuesday)).toEqual([{ recipeId: soup, slot: "obiad", lastDay: monday }]);
  });

  it("two people planning the same meal at once plan one dish", async () => {
    const [soup, stew] = [await recipe("Zupa"), await recipe("Gulasz")];
    const fill = (person: Person, recipeId: string) => fillEmptyMeals(person.id, home, [{ day: monday, slot: "kolacja", recipeId }]);
    const outcomes = (await Promise.all([fill(ola, soup), fill(jan, stew)])).flat().map(({ outcome }) => outcome);
    expect(outcomes.sort()).toEqual(["planned", "taken"]);
    expect(await listMealPlan(ola.id, home, monday, sunday)).toHaveLength(1);
  });

  it("stays on the step and says which meal somebody else has planned", async () => {
    const soup = await recipe("Zupa");
    await addMealPlanEntry(jan.id, home, { day: monday, slot: "obiad", title: "Pierogi od mamy" });
    as(ola);
    const base = { dom: home, week, step: "jadlospis", next: "zakupy" };
    expect((await planDishesAction({}, form({ ...base, dish: `${monday}|obiad|${soup}` }))).error).toContain("poniedziałek, obiad");
    expect((await readReview(scope(ola))).steps).toEqual([]);
    await expect(planDishesAction({}, form({ ...base, dish: `${tuesday}|obiad|${soup}` }))).rejects.toThrow("krok=zakupy");
    const planned = (await listMealPlan(ola.id, home, tuesday, tuesday))[0];
    for (let again = 0; again < 2; again += 1) expect((await removePlannedDishAction({}, form({ id: planned.id }))).error).toBeUndefined();
  });

  it("a refused dish is remembered once, for both; a closed meal can be opened again", async () => {
    const soup = await recipe("Zupa");
    const dish = { dom: home, week, day: monday, slot: "obiad", recipeId: soup };
    as(ola);
    await rejectDishAction({}, form(dish));
    as(jan);
    await rejectDishAction({}, form(dish));
    expect((await readReview(scope(jan))).rejections).toMatchObject([{ recipeId: soup, closed: false }]);
    await rejectDishAction({}, form({ ...dish, closed: "1" }));
    expect((await readReview(scope(ola))).rejections).toMatchObject([{ closed: true }]);
    await reopenMeal(scope(ola), { day: monday, slot: "obiad" });
    expect((await readReview(scope(ola))).rejections).toEqual([]);
  });
});

describe("shopping", () => {
  it("adds the week's needs and the quick add once, however often they are sent", async () => {
    const soup = await recipe("Zupa");
    const { id } = await addMealPlanEntry(ola.id, home, { day: monday, slot: "obiad", recipeId: soup });
    as(ola);
    const sent = form({ householdId: home, week: "2026-W50", monday: week, step: "zakupy", next: "podsumowanie", entry: id, sel_0: "on", name_0: "makaron", q_0: "250", unit_0: "g" });
    await expect(addReviewShoppingAction({}, sent)).rejects.toThrow("krok=podsumowanie");
    expect((await addReviewShoppingAction({}, sent)).notice).toContain("Nic nie dopisano drugi raz");

    const quick = form({ householdId: home, requestKey: randomUUID(), text: "mleko 2 l\nchleb" });
    for (let again = 0; again < 2; again += 1) expect((await addToListAction({}, quick)).notice).toContain("mleko, chleb");
    const list = (await listShoppingItems(ola.id, home)).map(({ name, quantity }) => [name, quantity]).sort();
    expect(list).toEqual([["chleb", null], ["makaron", 250], ["mleko", 2]]);
    as(stranger);
    expect((await addToListAction({}, quick)).error).toBeDefined();
  });
});

describe("the invitation", () => {
  const at = (day: string, time: string) => warsawInstant(day, time);
  const find = (person: Person, now: Date) => weekReviewInvitation.find({ userId: person.id, now, settings: { ...defaultSettings, quiet: null } });

  it("comes on Sunday at 18:00 about the next week, for four hours", () => {
    const window = reviewWindow(at("2026-12-06", "18:30"), defaultSettings)!;
    expect(window).toMatchObject({ week, due: at("2026-12-06", "18:00") });
    expect(reviewWindow(at("2026-12-06", "22:30"), defaultSettings)).toBeNull();
    expect(reviewWindow(at("2026-12-05", "18:30"), defaultSettings)).toBeNull();
    // In quiet hours it waits for the morning and is still about the same week.
    expect(reviewWindow(at("2026-12-07", "07:10"), { ...defaultSettings, reviewTime: "23:00" })).toMatchObject({ week, due: at("2026-12-07", "07:00") });
    // Chosen after the hour had passed: next time.
    expect(reviewWindow(at("2026-12-06", "18:30"), { ...defaultSettings, reviewSetAt: at("2026-12-06", "18:20") })).toBeNull();
  });

  it("never comes after the review is finished, nor to someone who said not this week", async () => {
    const now = at("2026-12-06", "18:05");
    const [notice] = await find(jan, now);
    expect(notice.key).toBe(`review:${week}`);
    expect(await notice.message()).toMatchObject({ path: expect.stringContaining("tydzien=2026-W50") });
    expect(await find(jan, at("2026-12-06", "17:55"))).toEqual([]);

    const [lonely] = [await account("Bez domu")];
    expect(await findWaitingReview(lonely.id, week)).toEqual({});
    await dismissReview(lonely.id, week);
    await dismissReview(lonely.id, "2026-11-30");
    expect(await findWaitingReview(lonely.id, week)).toBeNull();
    expect(await readInvitation({ userId: lonely.id, week })).toBeNull();
    expect(await readInvitation({ userId: lonely.id, week: "2026-12-14" })).toEqual({ started: false });

    const [ewa, piotr] = await Promise.all([account("Ewa"), account("Piotr")]);
    const theirs = await household(ewa, piotr);
    await finishReview({ userId: ewa.id, householdId: theirs, week });
    expect(await find(piotr, now)).toEqual([]);
    expect(await readInvitation({ userId: piotr.id, householdId: theirs, week })).toBeNull();
  });

  it("keeps the chosen day and time, also when an older page leaves them out", async () => {
    const input = { on: ["review" as const], digestTime: "07:30", quiet: null, hideContent: false };
    await saveSettings(ola.id, { ...input, reviewWeekday: 6, reviewTime: "10:00" });
    await saveSettings(ola.id, input);
    expect(await getSettings(ola.id)).toMatchObject({ reviewWeekday: 6, reviewTime: "10:00" });
  });
});

it("the export has the history of reviews, with names and without ids", async () => {
  await completeStep(scope(jan), "miniony", "done");
  await finishReview(scope(ola));
  await finishReview({ userId: jan.id, week });
  const data = await buildAccountExport(jan, [{ id: home, name: "Dom testowy" }]);
  expect(data.households[0].weekReviews).toMatchObject([{ week, finishedBy: "Ola", steps: [{ step: "miniony", by: "Jan" }, { step: "podsumowanie", by: "Ola" }] }]);
  expect(data.private.weekReviews).toMatchObject([{ week, finishedBy: "Jan" }]);
  expect(JSON.stringify([data.households[0].weekReviews, data.private.weekReviews])).not.toContain(ola.id);
  await authDb.delete(member).where(and(eq(member.organizationId, home), eq(member.userId, ola.id)));
  expect((await buildAccountExport(jan, [{ id: home, name: "Dom testowy" }])).households[0].weekReviews[0].finishedBy).toBeNull();
});

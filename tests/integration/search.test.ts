import "dotenv/config";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { appPool, asUser } from "../../src/db/database";
import { addDays } from "../../src/lib/iso-day";
import { auth, authDb } from "../../src/lib/auth";
import { todayInWarsaw } from "../../src/lib/warsaw-date";
import { createBill } from "../../src/modules/budget/bills/service";
import { recordExpense, recordExpenseAdjustment } from "../../src/modules/budget/expenses";
import { formatAmount } from "../../src/modules/budget/plan";
import { saveSavingsGoal } from "../../src/modules/budget/savings";
import { createCalendarEvent, updateCalendarEvent } from "../../src/modules/calendar/events";
import { recordReceiptPricesInTx } from "../../src/modules/kitchen/prices/service";
import { createRecipe } from "../../src/modules/kitchen/recipes";
import { addMealPlanEntry } from "../../src/modules/meal-plan/service";
import { addPantryItems } from "../../src/modules/pantry/service";
import { parseQuery } from "../../src/modules/search/query";
import { search, SearchAccessError } from "../../src/modules/search/service";
import type { SearchKind } from "../../src/modules/search/types";
import { addTask, setTaskStatus } from "../../src/modules/tasks/service";
import { newTaskSchema } from "../../src/modules/tasks/validation";

async function account(name: string) {
  const result = await auth.api.signUpEmail({ body: { name, email: `${randomUUID()}@example.test`, password: randomUUID() }, returnHeaders: true });
  return { id: result.response.user.id, headers: new Headers({ cookie: result.headers.getSetCookie().map((entry) => entry.split(";")[0]).join("; ") }) };
}
type Account = Awaited<ReturnType<typeof account>>;

const today = todayInWarsaw();
const task = (userId: string, data: Record<string, unknown>) => addTask(userId, newTaskSchema.parse({ scope: "personal", plannedFor: "", ...data }));

describe("search", () => {
  let owner: Account;
  let member: Account;
  let stranger: Account;
  let home: string;
  let other: string;

  async function household(who: Account, name: string) {
    const created = await auth.api.createOrganization({ headers: who.headers, body: { name, slug: randomUUID() } });
    if (!created) throw new Error("Missing test household");
    return created.id;
  }
  const expense = (householdId: string, who: Account, title: string, amountMinor: bigint) => recordExpense(who.id, {
    householdId, requestKey: randomUUID(), title, category: "transport", amountMinor, expenseDate: today, source: "private", payerId: who.id,
  });
  const find = (text: string, who = owner, householdId: string | undefined = home, kind: SearchKind | null = null) => search(who.id, { text, householdId, kind });
  /** What was found, as "kind: title". */
  async function titles(text: string, who = owner, householdId: string | undefined = home) {
    return (await find(text, who, householdId)).groups.flatMap(({ kind, hits }) => hits.map(({ title }) => `${kind}: ${title.text}`));
  }
  const only = async (text: string, kind: SearchKind) => (await find(text, owner, home, kind)).groups[0]?.hits ?? [];

  beforeAll(async () => {
    [owner, member, stranger] = await Promise.all([account("Iga testowa"), account("Jan testowy"), account("Gość testowy")]);
    home = await household(owner, "Dom szukania");
    other = await household(stranger, "Obcy dom");
    await authDb.execute(sql`insert into public.member (id, organization_id, user_id, role, created_at) values (${randomUUID()}, ${home}, ${member.id}, 'member', now())`);
  }, 20_000);
  afterAll(async () => { await Promise.all([appPool.end(), authDb.$client.end()]); });

  it("finds one word in every kind of thing, each leading to itself", async () => {
    await task(owner.id, { scope: "household", householdId: home, title: "Nakarmić żółwia", plannedFor: today, plannedTime: "17:00", assignedUserId: owner.id });
    await createCalendarEvent(owner.id, home, { visibility: "shared", title: "Wystawa żółwi", day: today, startTime: "10:00" } as never);
    const recipeId = await createRecipe(owner.id, home, { title: "Ciasto żółw", servings: 4, instructions: "Piec.", ingredients: [{ name: "mąka", quantity: 200, unit: "g" }] } as never);
    await addMealPlanEntry(owner.id, home, { day: today, slot: "obiad", recipeId, servings: 4 } as never);
    await addPantryItems(owner.id, home, [{ name: "Karma dla żółwia", quantity: 2, unit: "opak", expiresOn: null } as never]);
    await asUser(owner.id, (tx) => tx.execute(sql`insert into public.shopping_list_items (household_id, name, added_by_user_id) values (${home}, 'sałata dla żółwia', ${owner.id})`));
    await expense(home, owner, "Weterynarz żółwia", 12_050n);
    await createBill(owner.id, home, randomUUID(), { name: "Ubezpieczenie żółwia", category: "other", payerId: null, note: null, lastDay: null },
      { firstMonth: today.slice(0, 7), intervalMonths: 1, dueDay: 10, amountMinor: 3_300n, variable: false });
    await saveSavingsGoal(owner.id, { householdId: home, requestKey: randomUUID(), kind: "create", title: "Terrarium żółwia", targetMinor: 90_000n });
    const { rows: [paid] } = await asUser(owner.id, (tx) => tx.execute<{ id: string }>(sql`select id from public.expenses where household_id = ${home}`));
    await asUser(owner.id, (tx) => recordReceiptPricesInTx(tx, owner.id, home, paid.id, {
      seller: "Sklep", lines: [{ position: 0, name: "Witaminy żółw", receiptName: "WITAMINY ZOLW", quantity: 1, unit: "szt", amount: "1500", chosen: true }],
    } as never));

    const { groups, total, similar } = await find("zolw");
    expect(new Set(groups.map(({ kind }) => kind))).toEqual(new Set(["task", "event", "recipe", "meal", "shopping", "price", "pantry", "expense", "bill", "goal"]));
    expect([total, similar]).toEqual([10, false]);
    const hit = Object.fromEntries(groups.map(({ kind, hits }) => [kind, hits[0]]));
    expect(hit.task).toMatchObject({ details: ["dziś, 17:00", "Iga testowa"], scope: "shared", title: { marks: [[9, 13]] } });
    expect(hit.task.href).toBe(`/zadania?dom=${home}&zadanie=${hit.task.id}`);
    expect(hit.event.href).toBe(`/kalendarz?dom=${home}&panel=${today}&wydarzenie=${hit.event.id}`);
    expect(hit.recipe.href).toBe(`/przepisy/${recipeId}`);
    expect(hit.expense).toMatchObject({ amount: { text: formatAmount(12_050n), marks: [] }, details: ["dziś", "Transport", "Iga testowa"] });
    expect(hit.expense.href).toContain(`miesiac=${today.slice(0, 7)}&widok=wydatki&wynik=wydatek-${hit.expense.id}`);
    expect(hit.bill.href).toContain(`widok=oplaty&wynik=bill-${hit.bill.id}`);
    expect(hit.price.amount?.text).toBe(formatAmount(1_500n));

    // The recipe is also found by what goes into it, in another form of the word.
    expect((await only("mąki", "recipe"))[0].snippet).toEqual({ text: "mąka", marks: [[0, 4]] });
  });

  it("keeps private things to their owner and a household to its members", async () => {
    const secret = `tajne${randomUUID().slice(0, 6)}`;
    await task(owner.id, { title: `${secret} zadanie` });
    await task(owner.id, { scope: "household", householdId: home, title: `${secret} wspólne` });
    await createCalendarEvent(owner.id, home, { visibility: "private", title: `${secret} wizyta`, day: today } as never);
    await expense(home, owner, `${secret} wydatek`, 100n);
    await expense(other, stranger, `${secret} obcy`, 100n);

    expect(await titles(secret)).toEqual([`task: ${secret} wspólne`, `task: ${secret} zadanie`, `event: ${secret} wizyta`, `expense: ${secret} wydatek`]);
    expect(await titles(secret, member)).toEqual([`task: ${secret} wspólne`, `expense: ${secret} wydatek`]);
    expect(await titles(secret, stranger, other)).toEqual([`expense: ${secret} obcy`]);
    // Without a household only what is one's own.
    expect((await search(owner.id, { text: secret })).groups.map(({ kind, total }) => [kind, total])).toEqual([["task", 1], ["event", 1]]);
    await expect(find(secret, stranger, home)).rejects.toThrow(SearchAccessError);
  });

  it("finds done tasks, notes and steps, open ones first, and a repeating task once", async () => {
    const word = `sprawa${randomUUID().slice(0, 6).replace(/\d/g, "x")}`;
    const done = await task(owner.id, { title: `${word} stara` });
    await setTaskStatus(owner.id, { id: done, status: "DONE" });
    await task(owner.id, { title: `${word} nowa` });
    await task(owner.id, { title: "Remont", note: `Pierwsza linia\nzadzwonić: ${word}` });
    await task(owner.id, { title: "Zakup farby", steps: `wałek\nodcień ${word}` });
    const repeating = await task(owner.id, { title: `${word} co tydzień`, plannedFor: today, repeat: { mode: "completion", frequency: "weekly", interval: 1 } });
    await setTaskStatus(owner.id, { id: repeating, status: "DONE" });

    const hits = await only(word, "task");
    expect(hits.map(({ title }) => title.text).sort()).toEqual([`${word} co tydzień`, `${word} nowa`, `${word} stara`, "Zakup farby"].sort());
    expect(hits[2]).toMatchObject({ done: "zrobione dziś" });
    expect(hits[3].snippet?.text).toBe(`odcień ${word}`);
    expect((await find(word)).total).toBe(5);
    expect((await search(owner.id, { text: `zadzwonic ${word} remont`, householdId: home })).total).toBe(1);
  });

  it("shows a series once, on its nearest day, also when only one occurrence has the word", async () => {
    const start = addDays(today, -70);
    const { id } = await createCalendarEvent(owner.id, home, {
      visibility: "shared", title: "Trening pływacki", day: start, startTime: "18:00",
      repeat: { frequency: "daily", interval: 7, weekdays: null, monthlyMode: null, until: null, count: null },
    } as never);
    const [series] = await only("trening", "event");
    expect(series).toMatchObject({ id, details: ["dziś, 18:00", "co 7 dni"] });
    expect(series.href).toContain(`panel=${today}&wydarzenie=${id}&wystapienie=${today}`);

    const changed = addDays(today, 14);
    await updateCalendarEvent(owner.id, { id,
      visibility: "shared", title: "Zawody w Gdyni", day: changed, startTime: "18:00", scope: "only", occurrence: changed, repeat: { frequency: "daily", interval: 7, weekdays: null, monthlyMode: null, until: null, count: null },
    } as never);
    const [single] = await only("gdynia", "event");
    expect(single).toMatchObject({ id, title: { text: "Zawody w Gdyni" } });
    expect(single.href).toContain(`wystapienie=${changed}`);
  });

  it("finds an expense by its amount and says when it was cancelled", async () => {
    await expense(home, owner, "Paliwo na trasę", 7_777n);
    expect((await only("77,77", "expense")).map(({ title, amount }) => [title.text, amount])).toEqual([["Paliwo na trasę", { text: formatAmount(7_777n), marks: [[0, 8]] }]]);
    expect(await only("77", "expense")).toHaveLength(1);
    expect(await only("trasa 77,77 zł", "expense")).toHaveLength(1);
    expect(await only("77,78", "expense")).toEqual([]);
    const [{ id }] = await only("77,77", "expense");
    await recordExpenseAdjustment(owner.id, { householdId: home, expenseId: id, requestKey: randomUUID(), kind: "cancellation", reason: "pomyłka" });
    expect((await only("77,77", "expense"))[0].details).toContain("anulowany");
  });

  it("ranks like the matcher in memory, for accents, forms and special characters", async () => {
    const mark = randomUUID().slice(0, 6);
    for (const title of [`Ślimaki ${mark}`, `Karmić ślimaki ${mark}`, `Przyślimak ${mark}`, `100% (a.b) ${mark}`]) await task(owner.id, { title });
    expect((await only(`ślimak ${mark}`, "task")).map(({ title }) => title.text.split(" ")[0])).toEqual(["Karmić", "Ślimaki", "Przyślimak"]);
    expect((await only("slimak", "task"))[0].title.text).toBe(`Ślimaki ${mark}`);
    expect(await only(`(a.b) ${mark}`, "task")).toHaveLength(1);
    expect(await only(`(axb) ${mark}`, "task")).toEqual([]);
    expect(await only("\\ ' \" ; -- ((", "task")).toEqual([]);
  });

  it("tries one wrong letter only when nothing matches", async () => {
    await task(owner.id, { title: "Hipopotam w zoo" });
    expect(await find("hipoptam")).toMatchObject({ similar: true, total: 1 });
    expect(await find("hipopotam")).toMatchObject({ similar: false, total: 1 });
    expect(await find("qwertyuiop")).toMatchObject({ total: 0, groups: [] });
  });

  it("gives a page of one kind, with the whole count", async () => {
    const word = `seria${randomUUID().slice(0, 6)}`;
    for (let index = 0; index < 6; index += 1) await task(owner.id, { title: `${word} ${index}` });
    expect((await find(word)).groups[0]).toMatchObject({ total: 6, hits: { length: 4 } });
    expect((await search(owner.id, { text: word, householdId: home, kind: "task", limit: 30 })).groups[0].hits).toHaveLength(6);
  });

  it("finds screens by what people call them", async () => {
    for (const [text, href] of [["hasło", "#haslo"], ["powiadomienia", "#powiadomienia"], ["eksport", "#eksport"], ["konto", "#dane"]]) {
      expect((await only(text, "screen"))[0].href, text).toMatch(new RegExp(`^/konto\\?dom=.+${href}$`));
    }
  });

  it("does not put the text into an error", async () => {
    const broken = vi.spyOn(await import("../../src/modules/search/sources").then(({ searchSources }) => searchSources[0]), "find")
      .mockImplementation(async ({ tx }) => { await tx.execute(sql`select ${"sekretne szukanie"}::int`); return { total: 0, hits: [] }; });
    const error = await find("sekretne szukanie").catch((reason: Error) => reason) as Error;
    broken.mockRestore();
    expect(error).toBeInstanceOf(Error);
    expect(`${error.message} ${error.stack} ${JSON.stringify(error)} ${String(error.cause)}`).not.toContain("sekretne");
    expect(parseQuery("sekretne szukanie")).not.toBeNull();
  });
});

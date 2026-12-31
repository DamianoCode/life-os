import "dotenv/config";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { readdirSync, readFileSync } from "node:fs";
import { join as path } from "node:path";
import { eq } from "drizzle-orm";
import { headers } from "next/headers";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { invitation, member, organization, session as sessions, user } from "../../src/db/auth-schema";
import { appPool } from "../../src/db/database";
import { auth, authDb } from "../../src/lib/auth";
import { addDays } from "../../src/lib/iso-day";
import { themeCookie } from "../../src/lib/theme";
import { automaticLayout } from "../../src/modules/pulpit/cards";
import { weekOf } from "../../src/modules/meal-plan/week";
import {
  applicationTables, fullHome, household, monday, month, password, person, queryAs, secret, today, type FullHome, type Person,
} from "../fixtures/full-home";
import { photoForm } from "../fixtures/photo";

/*
 * Every Server Action and Route Handler, called by people who do not belong to the household, with the ids and values a
 * member would send. Nothing of the household may change and nothing of it may come back. Then the member sends the same:
 * it has to work, otherwise the refusal above would prove nothing. The list of entry points comes from the source, so a new
 * action or route without a probe here fails.
 */

/** Whose request it is, for each probe on its own: the actions' probes run side by side. */
const request = vi.hoisted(() => ({ as: undefined as unknown as AsyncLocalStorage<Headers> }));
request.as = new AsyncLocalStorage();
const cookieStore = vi.hoisted(() => ({ set: vi.fn(), delete: vi.fn() }));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => request.as.getStore()), cookies: async () => cookieStore }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error(`REDIRECT ${url}`); } }));
vi.mock("../../src/lib/mail", () => ({ sendMail: async () => {} }));

// Each probe fills a whole household first; the default 5 s is short on a busy machine.
vi.setConfig({ testTimeout: 30_000 });

const src = path(__dirname, "../../src");
const sources = readdirSync(src, { recursive: true, encoding: "utf8" }).map((file) => file.replaceAll("\\", "/"));
const read = (file: string) => readFileSync(path(src, file), "utf8");

type Fields = Record<string, string | string[] | Blob>;
function form(fields: Fields) {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) for (const item of [value].flat()) data.append(name, item);
  return data;
}

let ai: { calls: number; url: string; close: () => void };
let strangers: [string, Person | null][];
let former: Person;
let tables: string[];

beforeAll(async () => {
  // A provider on this machine that answers nothing useful and counts: a stranger must not cost a single call.
  const server = createServer((incoming, response) => { incoming.resume(); ai.calls += 1; response.writeHead(500).end(); });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  ai = { calls: 0, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, close: () => server.close() };
  Object.assign(process.env, { AI_PROVIDER: "openai-compatible", AI_BASE_URL: ai.url, AI_MODEL: "test", AI_API_KEY: "test" });
  const [other, homeless, left] = await Promise.all([person("Obcy"), person("Bez domu"), person("Były")]);
  await household(other, "Obcy dom");
  former = left;
  strangers = [["obcy", other], ["bez gospodarstwa", homeless], ["były domownik", left], ["niezalogowany", null]];
  tables = (await applicationTables()).map(({ name }) => name);
}, 60_000);
afterAll(async () => { ai.close(); await Promise.all([appPool.end(), authDb.$client.end()]); });

/** Everything of the household and its people that may be read, as text: tables, the ledger behind functions, accounts. */
async function snapshot({ owner, partner, home }: FullHome) {
  const { rows } = await queryAs(owner.id, [
    ...tables.map((table) => `select '${table}' as source, to_jsonb(t)::text as row from "${table}" t`),
    "select 'pool', to_jsonb(p)::text from public.read_household_pool($1, $2) p",
    "select 'goals', to_jsonb(g)::text from public.read_household_savings_goals($1, $2) g",
    "select 'goal events', to_jsonb(e)::text from public.read_household_savings_history($1) e",
    "select 'corrections', to_jsonb(a)::text from public.read_household_expense_adjustments($1, $2) a",
  ].join(" union all ") + " order by 1, 2", [home, `${month}-01`]);
  const people = await Promise.all([owner, partner].flatMap(({ id }) => [
    authDb.select().from(user).where(eq(user.id, id)), authDb.select({ id: sessions.id }).from(sessions).where(eq(sessions.userId, id)).orderBy(sessions.id),
  ]));
  const members = await authDb.select().from(member).where(eq(member.organizationId, home)).orderBy(member.id);
  const invited = await authDb.select().from(invitation).where(eq(invitation.organizationId, home)).orderBy(invitation.id);
  const homes = await authDb.select().from(organization).where(eq(organization.id, home));
  return JSON.stringify({ rows, people, members, invited, homes });
}

/** What came back, a redirect and a refusal by exception included. */
const outcome = (call: () => Promise<unknown>) => call().then((value) => JSON.stringify(value) ?? "", (error: Error) => {
  if (error.message.startsWith("REDIRECT ")) return error.message;
  throw error;
});

const actionFiles = sources.filter((file) => /\.tsx?$/.test(file) && /^["']use server["']/.test(read(file)));
const actionNames = actionFiles.flatMap((file) => [...read(file).matchAll(/^export (?:async function|const) (\w+)/gm)].map(([, name]) => `${file}#${name}`));

type Action = (...args: never[]) => Promise<unknown>;
type Probe = {
  /** The arguments, as the form of a member of this household would send them. */
  args: (full: FullHome) => unknown[] | Promise<unknown[]>;
  /** Works only on the caller's own things, so it may well succeed for a stranger; the household still must not notice. */
  own?: true;
  /** The member's call changes nothing that can be seen in the snapshot (a preview, a refusal that is right for them too). */
  quiet?: true;
};

const state = { requestKey: "", attempt: 0, results: {} };
const fields = (build: (full: FullHome) => Fields, options: Omit<Probe, "args"> = {}): Probe =>
  ({ args: (full) => { const requestKey = randomUUID(); return [{ ...state, requestKey }, form({ requestKey, householdId: full.home, ...build(full) })]; }, ...options });
const review = (build: (full: FullHome) => Fields = () => ({})) => fields((full) => ({ dom: full.home, week: monday, ...build(full) }));
const text = "wpis z sondy";
const bill = (full: FullHome) => ({ billId: full.openBill.id, revision: "1", month });
const event = (full: FullHome) => ({ id: full.single, title: text, day: today, visibility: "shared", revision: "1" });

const actions: Record<string, Probe> = {
  "app/actions.ts#createTaskAction": fields(() => ({ scope: "household", title: text, plannedFor: today, assignedUserId: "" })),
  "app/actions.ts#updateTaskAction": fields(({ task }) => ({ id: task, title: text, plannedFor: today, assignedUserId: "" })),
  "app/actions.ts#skipTaskAction": fields(({ repeating, repeatingDay }) => ({ id: repeating, seenDay: repeatingDay ?? "" })),
  "app/actions.ts#deleteTaskAction": fields(({ task }) => ({ id: task })),
  "app/actions.ts#setTaskStatusAction": fields(({ task }) => ({ id: task, status: "DONE" })),
  "app/actions.ts#addStepsAction": fields(({ task }) => ({ taskId: task, steps: text })),
  "app/actions.ts#changeStepAction": fields(({ task, step }) => ({ taskId: task, id: step, op: "delete" })),
  "app/actions.ts#createHouseholdAction": fields(() => ({ name: text }), { own: true, quiet: true }),
  // Before signing in; the secrets behind them are tested in registration.test.ts and app-invitations.test.ts.
  "app/logowanie/actions.ts#signUpAction": { args: ({ home, owner }) => [{ name: text, password, email: owner.email, invitationId: home, invitationSecret: "x".repeat(43) }], quiet: true },
  "app/logowanie/actions.ts#requestStartLinkAction": { args: ({ owner }) => [owner.email], own: true, quiet: true },
  "app/logowanie/actions.ts#appInvitationEmailAction": { args: () => ["x".repeat(43)], own: true, quiet: true },
  "modules/account/actions.ts#changeNameAction": fields(() => ({ name: text }), { own: true }),
  "modules/account/actions.ts#changePasswordAction": fields(() => ({ current: password, next: `nowe-${password}`, confirmation: `nowe-${password}`, revokeOthers: "on" }), { own: true }),
  "modules/account/actions.ts#revokeDevicesAction": fields(({ partner }) => ({ device: partner.sessionId }), { quiet: true }),
  // No session on purpose: only a cookie of the device that asks. What it may write is tested below.
  "modules/account/theme-action.ts#chooseThemeAction": { args: () => [form({ theme: "dark" })], own: true, quiet: true },
  "modules/budget/actions.ts#saveBudgetAction": fields(({ owner, partner }) => ({
    month, revision: "1", ...Object.fromEntries(["housing", "bills", "food", "transport", "other"].map((name) => [`limit:${name}`, "7"])),
    [`contribution:${owner.id}`]: "1", [`contribution:${partner.id}`]: "1",
  })),
  "modules/budget/bills/actions.ts#saveBillAction": fields((full) => ({ ...bill(full), name: text, category: "bills", payer: "pool" })),
  "modules/budget/bills/actions.ts#endBillAction": fields((full) => ({ ...bill(full), lastDay: today })),
  "modules/budget/bills/actions.ts#settleBillAction": fields((full) => ({ ...bill(full), intent: "skip" })),
  "modules/budget/expense-action.ts#addExpenseAction": fields(() => ({ month, title: text, category: "food", expenseDate: today, source: "pool", amount: "5" })),
  "modules/budget/expense-adjustment-action.ts#adjustExpenseAction": fields(({ expense }) => ({ expenseId: expense, kind: "cancellation", reason: text })),
  "modules/budget/pool-action.ts#addPoolContributionAction": fields(({ owner }) => ({ month, amount: "5", contributionDate: today, contributorId: owner.id })),
  "modules/budget/savings-action.ts#saveSavingsAction": fields(({ goal }) => ({ kind: "release", goalId: goal, amount: "5" })),
  "modules/calendar/actions.ts#createCalendarEventAction": fields(() => ({ title: text, day: today, visibility: "shared" })),
  "modules/calendar/actions.ts#updateCalendarEventAction": fields(event),
  "modules/calendar/actions.ts#deleteCalendarEventAction": fields(event),
  "modules/calendar/feed/actions.ts#calendarFeedAction": fields(() => ({ intent: "disable", version: "2020-01-01T00:00:00.000Z" }), { own: true, quiet: true }),
  "modules/cooking/actions.ts#cookAction": fields(({ meal, ingredient, leek }) => ({ entryId: meal, servings: "2", row: ingredient, [`take_${ingredient}`]: "on", [`amount_${ingredient}`]: "1", [`unit_${ingredient}`]: "szt", seen: `${leek.id}:${leek.revision}` })),
  "modules/cooking/actions.ts#undoCookingAction": fields(({ cooking }) => ({ id: cooking })),
  "modules/households/actions.ts#inviteHouseholdMember": fields(() => ({ email: `${randomUUID()}@example.test` })),
  "modules/households/actions.ts#cancelHouseholdInvitation": {
    async args({ home, owner }) {
      const id = randomUUID();
      await authDb.insert(invitation).values({ id, organizationId: home, email: `${id}@example.test`, role: "member", status: "pending", inviterId: owner.id, expiresAt: new Date(Date.now() + 60_000), createdAt: new Date() });
      return [{}, form({ householdId: home, id })];
    },
  },
  "modules/households/actions.ts#removeHouseholdMember": {
    async args({ home, partner }) {
      const members = await authDb.select().from(member).where(eq(member.organizationId, home));
      return [{}, form({ householdId: home, id: members.find(({ userId }) => userId === partner.id)!.id })];
    },
  },
  "modules/households/actions.ts#acceptHouseholdInvitation": {
    // For someone else: known to the owner, usable only by the invited address (household-invitations.spec.ts accepts one).
    async args({ home, owner }) {
      const id = randomUUID();
      await authDb.insert(invitation).values({ id, organizationId: home, email: `${id}@example.test`, role: "member", status: "pending", inviterId: owner.id, expiresAt: new Date(Date.now() + 60_000), createdAt: new Date() });
      return [{}, form({ id })];
    },
    quiet: true,
  },
  "modules/kitchen/actions.ts#createRecipeAction": fields(() => ({ title: text, servings: "2", instructions: "", ingredientsText: "sól" })),
  "modules/kitchen/actions.ts#updateRecipeAction": fields(({ recipe }) => ({ id: recipe, title: text, servings: "2", instructions: "", ingredientsText: "sól" })),
  "modules/kitchen/actions.ts#addRecipePhotoAction": fields(({ plainRecipe }) => ({ id: plainRecipe, ...photoForm() })),
  "modules/kitchen/actions.ts#deleteRecipeAction": fields(({ recipe }) => ({ id: recipe })),
  "modules/kitchen/prices/actions.ts#renameProductAction": fields(({ product }) => ({ productId: product, name: text })),
  "modules/kitchen/prices/actions.ts#joinProductsAction": fields(({ product, otherProduct }) => ({ productId: product, otherId: otherProduct })),
  // The product has one name, which cannot be split from it: also the member is told that there is nothing to split.
  "modules/kitchen/prices/actions.ts#splitNameAction": fields(({ product, nameKey }) => ({ productId: product, nameKey }), { quiet: true }),
  "modules/kitchen/prices/actions.ts#deletePriceAction": fields(({ product, price }) => ({ productId: product, entryId: price })),
  "modules/kitchen/prices/actions.ts#correctShopAction": fields(({ product, expense }) => ({ productId: product, expenseId: expense, shop: text, always: "on" })),
  "modules/kitchen/settlement-action.ts#settleShoppingExpenseAction": fields(({ bought }) => ({
    month, title: text, category: "food", expenseDate: today, source: "pool", amount: "5", item: `${bought.id}@${bought.checkedAt!.toISOString()}`,
  })),
  "modules/kitchen/shopping-actions.ts#addShoppingTextAction": fields(() => ({ text })),
  "modules/kitchen/shopping-actions.ts#addRecipeToListAction": fields(({ recipe, ingredient }) => ({
    recipeId: recipe, servings: "2", items: JSON.stringify([{ ingredientId: ingredient, name: text, quantity: 1, unit: "szt", rememberName: false }]),
  })),
  "modules/kitchen/shopping-actions.ts#setShoppingItemCheckedAction": fields(({ toBuy }) => ({ id: toBuy, checked: "true" })),
  "modules/kitchen/shopping-actions.ts#updateShoppingItemAction": fields(({ toBuy }) => ({ id: toBuy, name: text, quantity: "1", unit: "szt", aisle: "inne" })),
  "modules/kitchen/shopping-actions.ts#deleteShoppingItemAction": fields(({ toBuy }) => ({ id: toBuy })),
  "modules/kitchen/shopping-actions.ts#clearCheckedItemsAction": {
    async args({ owner, home }) {
      const { listShoppingItems } = await import("../../src/modules/kitchen/shopping");
      const shown = (await listShoppingItems(owner.id, home)).filter(({ checked }) => checked).map(({ id, settled }) => `${id}:${settled ? 1 : 0}`);
      return [{}, form({ householdId: home, shown })];
    },
  },
  "modules/meal-plan/actions.ts#addMealPlanEntryAction": fields(({ recipe }) => ({ day: today, slot: "obiad", recipeId: recipe })),
  "modules/meal-plan/actions.ts#moveMealPlanEntryAction": fields(({ meal }) => ({ id: meal, day: addDays(today, 1), slot: "obiad", position: "0" })),
  "modules/meal-plan/actions.ts#updateMealPlanEntryAction": fields(({ meal }) => ({ id: meal, servings: "7", note: text })),
  "modules/meal-plan/actions.ts#deleteMealPlanEntryAction": fields(({ meal }) => ({ id: meal })),
  "modules/meal-plan/actions.ts#addWeekToShoppingAction": fields(({ meal }) => ({ week: weekOf(today), entry: meal, sel_0: "on", name_0: text, q_0: "1", unit_0: "szt" })),
  "modules/meal-plan/actions.ts#previewMealPlanImportAction": fields(() => ({ json: planFile() }), { quiet: true }),
  "modules/meal-plan/actions.ts#commitMealPlanImportAction": fields(() => ({ raw: planFile(), mode: "replace" })),
  "modules/notifications/actions.ts#saveSettingsAction": fields(() => ({ on: ["task"], digestTime: "09:00" }), { own: true }),
  "modules/notifications/actions.ts#sendTestAction": { args: ({ browser }) => [browser.endpoint], quiet: true },
  "modules/pantry/actions.ts#savePantryReviewAction": fields(({ pantry }) => ({ [`q_${pantry.id}`]: "9", [`orig_${pantry.id}`]: "2", [`rev_${pantry.id}`]: String(pantry.revision) })),
  "modules/pantry/actions.ts#transferToPantryAction": fields(({ bought }) => ({ [`sel_${bought.id}`]: "on", [`q_${bought.id}`]: "1", [`unit_${bought.id}`]: "szt", [`pq_${bought.id}`]: "500", [`pu_${bought.id}`]: "g" })),
  "modules/pantry/actions.ts#addPantryTextAction": fields(() => ({ text })),
  "modules/pantry/actions.ts#adjustPantryAction": fields(({ pantry }) => ({ name: pantry.name, unit: pantry.unit ?? "", direction: "up" })),
  "modules/pantry/actions.ts#updatePantryItemAction": fields(({ pantry }) => ({ id: pantry.id, quantity: "9", packageQuantity: "1", packageUnit: "kg", location: "szafka", expiresOn: "", expectedRevision: String(pantry.revision) })),
  "modules/pantry/actions.ts#deletePantryItemAction": fields(({ pantry }) => ({ id: pantry.id })),
  "modules/pantry/actions.ts#addPantryToShoppingAction": fields(() => ({ name: text, unit: "szt" })),
  "modules/pulpit/actions.ts#saveDashboardLayoutAction": fields(() => ({ layout: JSON.stringify(automaticLayout(["today", "pool"])) }), { own: true }),
  "modules/pulpit/actions.ts#chooseCardsAction": { args: ({ home }) => [form({ widgets: ["goals"], dom: home })], own: true },
  // Administrators of the instance only: app-invitation-actions.test.ts.
  "modules/registration/app-invitation-actions.ts#inviteToAppAction": fields(() => ({ email: `${randomUUID()}@example.test` }), { quiet: true }),
  "modules/registration/app-invitation-actions.ts#appInvitationRowAction": fields(() => ({ email: `${randomUUID()}@example.test`, intent: "cancel" }), { quiet: true }),
  "modules/registration/app-invitation-actions.ts#householdRightAction": fields(({ partner }) => ({ email: partner.email, intent: "allow" }), { quiet: true }),
  "modules/week-review/actions.ts#completeStepAction": review(() => ({ step: "tydzien", next: "jadlospis" })),
  "modules/week-review/actions.ts#finishReviewAction": review(),
  "modules/week-review/actions.ts#dismissReviewAction": { ...review(), own: true },
  "modules/week-review/actions.ts#decideTaskAction": review(({ task }) => ({ id: task, op: "move", seenDay: today, day: addDays(today, 3) })),
  "modules/week-review/actions.ts#rejectDishAction": review(({ recipe }) => ({ day: today, slot: "obiad", recipeId: recipe })),
  "modules/week-review/actions.ts#reopenMealAction": review(() => ({ day: today, slot: "kolacja" })),
  "modules/week-review/actions.ts#planDishesAction": review(({ recipe }) => ({ only: `${addDays(monday, 6)}|kolacja|${recipe}` })),
  "modules/week-review/actions.ts#removePlannedDishAction": review(({ meal }) => ({ id: meal })),
  "modules/week-review/actions.ts#addReviewShoppingAction": fields(({ meal }) => ({ monday, week: weekOf(today), entry: meal, sel_0: "on", name_0: text, q_0: "1", unit_0: "szt", step: "zakupy", next: "podsumowanie" })),
  "modules/week-review/actions.ts#addToListAction": review(() => ({ text })),
};
const planFile = () => JSON.stringify({ format: "life-os/jadlospis", version: 1, days: [{ date: today, meals: [{ slot: "obiad", title: text }] }] });

describe("Server Actions", () => {
  it("all have a probe", () => {
    expect(actionNames.length).toBeGreaterThan(50);
    expect(actionNames.filter((name) => !(name in actions)), "add a probe to `actions`").toEqual([]);
    expect(Object.keys(actions).filter((name) => !actionNames.includes(name)), "gone from the source").toEqual([]);
  });

  it.concurrent.each(Object.entries(actions))("%s", async (name, probe) => {
    const [file, exported] = name.split("#");
    const action = (await import(/* @vite-ignore */ `../../src/${file}`) as Record<string, Action>)[exported];
    const full = await fullHome(former);
    const args = await probe.args(full) as never[];
    const before = await snapshot(full);
    const answers: Record<string, string> = {};
    for (const [who, stranger] of strangers) {
      // Their password changes for real; the next probe signs nobody in, the session stays with this device.
      const answer = await request.as.run(stranger?.headers ?? new Headers(), () => outcome(() => action(...probe.own && exported === "changePasswordAction" ? [args[0], form({ current: "nie-to-haslo-123", next: `nowe-${password}`, confirmation: `nowe-${password}` })] as never[] : args)));
      expect(answer, `${who}: something of the household came back`).not.toContain(secret);
      answers[who] = answer;
    }
    expect(await snapshot(full), `something in the household changed: ${JSON.stringify(answers)}`).toBe(before);
    const answer = await request.as.run(full.owner.headers, () => outcome(() => action(...args)));
    if (!probe.quiet) expect(await snapshot(full), `the member's own call did nothing: ${answer}`).not.toBe(before);
  });
});

describe("the choice of a theme, open to anyone", () => {
  it("sets its cookie to \"light\" or \"dark\" only, clears it for anything else, and asks neither the session nor the database", async () => {
    const { chooseThemeAction } = await import("../../src/modules/account/theme-action");
    const database = [vi.spyOn(Pool.prototype, "connect"), vi.spyOn(Pool.prototype, "query")];
    vi.mocked(headers).mockClear();
    try {
      for (const theme of ["light", "dark"]) {
        cookieStore.set.mockClear();
        cookieStore.delete.mockClear();
        await chooseThemeAction(form({ theme }));
        expect(cookieStore.set.mock.calls).toEqual([[themeCookie, theme, expect.objectContaining({ path: "/" })]]);
        expect(cookieStore.delete).not.toHaveBeenCalled();
      }
      cookieStore.set.mockClear();
      for (const fields of [{ theme: "" }, {}, { theme: "DARK" }, { theme: "dark; Domain=zly.example" }, { theme: "<script>" }, { theme: "x".repeat(10_000) }, { theme: photo() }] as Fields[]) {
        cookieStore.delete.mockClear();
        await chooseThemeAction(form(fields));
        expect(cookieStore.delete.mock.calls).toEqual([[themeCookie]]);
      }
      expect(cookieStore.set).not.toHaveBeenCalled();
      expect(headers).not.toHaveBeenCalled();
      for (const call of database) expect(call).not.toHaveBeenCalled();
    } finally {
      for (const call of database) call.mockRestore();
    }
  });
});

const routeFiles = sources.filter((file) => /(^|\/)route\.ts$/.test(file));
const photo = () => new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array(64).fill(0)])], "p.jpg", { type: "image/jpeg" });
type RouteProbe = { body: (full: FullHome) => unknown; own?: true; quiet?: true };
const json = (body: RouteProbe["body"], options: Omit<RouteProbe, "body"> = {}): RouteProbe => ({ body, ...options });
const posts: Record<string, RouteProbe> = {
  "app/budzet/paragon/route.ts": json(({ home }) => form({ householdId: home, file: photo() }), { quiet: true }),
  "app/zakupy/paragon/route.ts": json(({ home }) => form({ householdId: home, file: photo() }), { quiet: true }),
  // Reads only the text it is given, for anyone signed in and within the limits; the household is a yes or no.
  "app/dodaj/rozpoznaj/route.ts": json(() => ({ text, household: true }), { own: true, quiet: true }),
  "app/dodaj/zapis/route.ts": json(({ home, owner }) => ({ userId: owner.id, entries: [{ id: randomUUID(), kind: "pantry", data: { householdId: home, name: text, quantity: 1, unit: null, expiresOn: null } }] })),
  "app/konto/eksport/route.ts": json(() => ({}), { own: true, quiet: true }),
  "app/powiadomienia/subskrypcja/route.ts": json(({ browser }) => ({ op: "off", endpoint: browser.endpoint })),
  "app/powiadomienia/zrobione/route.ts": json(({ owner, task }) => ({ taskId: task, day: today, userId: owner.id })),
  "app/przepisy/import/fragment/route.ts": json(({ home }) => ({ householdId: home, pages: [{ page: 1, text: "Zupa\n1 por\nGotuj." }] }), { quiet: true }),
  // Port 81 is refused before any connection, so nothing leaves this machine, whoever asks.
  "app/przepisy/import/link/route.ts": json(({ home }) => ({ householdId: home, url: "http://127.0.0.1:81/" }), { quiet: true }),
  "app/przepisy/import/zapis/route.ts": json(({ home }) => ({
    householdId: home, requestKey: randomUUID(), book: text, allowDuplicates: [],
    recipes: [{ title: text, servings: 2, prepMinutes: null, instructions: "", sourcePage: null, sourcePageInFile: false, ingredients: [] }],
  })),
  "app/szukaj/wyniki/route.ts": json(({ home }) => ({ text: secret, householdId: home, kind: null }), { quiet: true }),
  "app/zakupy/zmiany/route.ts": json(({ home, owner }) => ({ householdId: home, userId: owner.id, changes: [{ id: randomUUID(), kind: "add", name: text, quantity: 1, unit: null }] })),
};
/** Handlers that only read, for the person signed in; each has a test of its own below. */
const reads = ["app/przepisy/zdjecie/[id]/[size]/route.ts", "app/przepisy/[id]/podglad/route.ts"];
/** Handlers without a session, each with the reason it needs none. */
const open: Record<string, string> = {
  "app/api/auth/[...all]/route.ts": "Better Auth: its endpoints are tested below, the size of a request in auth-body-limit.test.ts",
  "app/ikony/[plik]/route.ts": "the app's icons",
  "app/kalendarz/ics/[token]/route.ts": "the link is the secret; tested below",
  "app/powiadomienia/otworz/route.ts": "only redirects inside the app",
  "app/przepisy/udostepnij/route.ts": "only redirects inside the app",
  "app/zdrowie/proces/route.ts": "health, says nothing",
  "app/zdrowie/route.ts": "health, says nothing",
};

const base = "http://localhost:3000";
const sameSite = { origin: base, host: "localhost:3000", "sec-fetch-site": "same-origin" };
function post(route: string, headers: Record<string, string>, who: Person | null, body: unknown) {
  const sent = new Headers({ ...headers, cookie: who?.headers.get("cookie") ?? "" });
  const content = body instanceof FormData ? body : JSON.stringify(body);
  sent.set("content-length", String(content instanceof FormData ? 1000 : Buffer.byteLength(content)));
  if (!(content instanceof FormData)) sent.set("content-type", "application/json");
  return new Request(`${base}/${route.replace(/^app\/|\/route\.ts$/g, "")}`, { method: "POST", headers: sent, body: content });
}

describe("Route Handlers", () => {
  it("all have a probe", () => {
    const exported = Object.fromEntries(routeFiles.map((file) => [file, [...read(file).matchAll(/^export (?:async function|function|const) (GET|HEAD|POST|PUT|PATCH|DELETE)\b/gm)].map(([, method]) => method)]));
    expect(routeFiles.filter((file) => !(file in posts) && !(file in open) && !reads.includes(file)), "add a probe to `posts`, a test to `reads` or a reason to `open`").toEqual([]);
    // What changes something is a POST with a session; the others only read.
    for (const file of Object.keys(posts)) expect(exported[file], file).toEqual(["POST"]);
    for (const file of [...reads, ...Object.keys(open).filter((name) => !name.startsWith("app/api/auth/"))]) expect(exported[file].filter((method) => !["GET", "HEAD"].includes(method)), file).toEqual([]);
  });

  it.each(Object.entries(posts))("%s", async (file, probe) => {
    const { POST } = await import(/* @vite-ignore */ `../../src/${file}`) as { POST: (request: Request) => Promise<Response> };
    const full = await fullHome(former);
    const body = probe.body(full);
    const before = await snapshot(full);
    const paid = ai.calls;
    // From another site with the member's own cookie, however the browser says so.
    for (const headers of <Record<string, string>[]>[{ ...sameSite, origin: "https://zly.example", "sec-fetch-site": "cross-site" }, { ...sameSite, "sec-fetch-site": "same-site" }, { origin: "null", host: "localhost:3000" }, { host: "localhost:3000" }]) {
      expect((await POST(post(file, headers, full.owner, body))).status, JSON.stringify(headers)).toBe(403);
    }
    for (const [who, stranger] of strangers) {
      const response = await POST(post(file, sameSite, stranger, body));
      const answer = await response.text();
      if (!stranger) expect(response.status).toBe(401);
      else if (!probe.own && !file.includes("subskrypcja")) expect(response.status, `${who}: ${answer}`).toBeOneOf([400, 403, 409]);
      expect(answer, `${who}: something of the household came back`).not.toContain(secret);
      expect(response.headers.get("cache-control"), who).toBe("no-store");
      if (!probe.own) expect(ai.calls, `${who}: a paid call`).toBe(paid);
    }
    expect(await snapshot(full)).toBe(before);
    const response = await POST(post(file, sameSite, full.owner, body));
    const answer = await response.text();
    if (!probe.quiet) expect(await snapshot(full), `the member's own call did nothing: ${answer}`).not.toBe(before);
    if (file.includes("szukaj") || file.includes("eksport")) expect(answer).toContain(secret);
    if (file.includes("paragon") || file.includes("fragment")) expect(ai.calls, `the member's read never reached the provider: ${answer}`).toBeGreaterThan(paid);
  });

  it("give a recipe's photo to its household alone, and to others the answer for a photo that does not exist", async () => {
    const { GET } = await import("../../src/app/przepisy/zdjecie/[id]/[size]/route");
    const full = await fullHome(former);
    const ask = async (who: Person | null, id: string, size: string) => {
      const response = await GET(new Request(`${base}/przepisy/zdjecie/${id}/${size}`, { headers: who?.headers }), { params: Promise.resolve({ id, size }) });
      return { status: response.status, headers: [...response.headers], body: await response.text() };
    };
    for (const size of ["duze", "male"]) {
      const unknown = await ask(full.owner, randomUUID(), size);
      expect(unknown.status).toBe(404);
      for (const [who, stranger] of strangers) expect(await ask(stranger, full.photo, size), who).toEqual(unknown);
      for (const member of [full.owner, full.partner]) expect((await ask(member, full.photo, size)).status).toBe(200);
    }
  });

  it("give a recipe's preview to its household alone, and to others the answer for a recipe that does not exist", async () => {
    const { GET } = await import("../../src/app/przepisy/[id]/podglad/route");
    const full = await fullHome(former);
    const { addPantryItems } = await import("../../src/modules/pantry/service");
    // On top of the four that cooking left in the full home.
    await addPantryItems(full.owner.id, full.home, [{ name: `${secret} por`, quantity: 3, unit: "szt", expiresOn: null }]);
    const ask = async (who: Person | null, id: string) => {
      const response = await GET(new Request(`${base}/przepisy/${id}/podglad`, { headers: who?.headers }), { params: Promise.resolve({ id }) });
      return { status: response.status, headers: [...response.headers], body: await response.text() };
    };
    const unknown = await ask(full.owner, randomUUID());
    expect(unknown).toMatchObject({ status: 404, body: "{}" });
    expect(await ask(full.owner, "nie-uuid")).toEqual(unknown);
    for (const [who, stranger] of strangers) expect(await ask(stranger, full.recipe), who).toEqual(stranger ? unknown : { ...unknown, status: 401 });
    for (const member of [full.owner, full.partner]) {
      const answer = await ask(member, full.recipe);
      expect(answer.status).toBe(200);
      expect(answer.body).toContain(secret);
      // Of the pantry only this recipe's products, and of them only what comparing needs.
      expect(JSON.parse(answer.body).pantry).toEqual({
        stock: [{ name: `${secret} por`, quantity: 7, unit: "szt", packageQuantity: null, packageUnit: null }], href: `/zapasy?dom=${full.home}`,
      });
      expect(answer.headers).toContainEqual(["cache-control", "no-store"]);
    }
  });

  it("give a former member's calendar link nothing of the household, and a wrong link nothing at all", async () => {
    const { GET } = await import("../../src/app/kalendarz/ics/[token]/route");
    const full = await fullHome(former);
    const feed = async (token: string) => {
      const response = await GET(new Request(`${base}/kalendarz/ics/x`), { params: Promise.resolve({ token: `${token}.ics` }) });
      return { status: response.status, body: (await response.text()).replaceAll("\r\n ", "") };
    };
    const own = await feed(full.feedToken);
    expect(own).toMatchObject({ status: 200, body: expect.stringContaining(`${secret} wydarzenie`) });
    const left = await feed(full.formerFeedToken);
    expect(left.status).toBe(200);
    expect(left.body).not.toContain(secret);
    expect((await feed("x".repeat(43))).status).toBe(404);
  });
});

describe("Better Auth's own endpoints", () => {
  const call = async (endpoint: string, who: Person | null, body?: object) => {
    const response = await auth.handler(new Request(`${process.env.BETTER_AUTH_URL}/api/auth${endpoint}`, {
      method: body ? "POST" : "GET", body: body && JSON.stringify(body),
      headers: { ...(who ? { cookie: who.headers.get("cookie")! } : {}), origin: process.env.BETTER_AUTH_URL!, "content-type": "application/json" },
    }));
    return { status: response.status, body: await response.text() };
  };

  it("tell strangers nothing about a household and let them change nothing", async () => {
    const full = await fullHome(former);
    const { home, owner, partner } = full;
    const before = await snapshot(full);
    const [{ id: partnerMember }] = (await authDb.select().from(member).where(eq(member.organizationId, home))).filter(({ userId }) => userId === partner.id);
    for (const [who, stranger] of strangers) {
      for (const [endpoint, body] of [
        [`/organization/get-full-organization?organizationId=${home}`], [`/organization/get-organization?organizationId=${home}`], [`/organization/list-members?organizationId=${home}`],
        [`/organization/list-invitations?organizationId=${home}`], [`/organization/get-active-member-role?organizationId=${home}`],
        ["/organization/set-active", { organizationId: home }], ["/organization/update", { organizationId: home, data: { name: text } }],
        ["/organization/delete", { organizationId: home }], ["/organization/leave", { organizationId: home }],
        ["/organization/remove-member", { organizationId: home, memberIdOrEmail: partnerMember }],
        ["/organization/update-member-role", { organizationId: home, memberId: partnerMember, role: "owner" }],
        ["/organization/invite-member", { organizationId: home, email: "a@example.test", role: "owner" }],
      ] as [string, object?][]) {
        const answer = await call(endpoint, stranger, body);
        expect(answer.status, `${who} ${endpoint}: ${answer.body}`).toBeGreaterThanOrEqual(400);
        expect(answer.body, `${who} ${endpoint}`).not.toContain(secret);
        expect(answer.body, `${who} ${endpoint}`).not.toContain(owner.email);
      }
    }
    // An ordinary member cannot raise themselves, throw the owner out or invite.
    const mine = (await authDb.select().from(member).where(eq(member.organizationId, home))).find(({ userId }) => userId === owner.id)!.id;
    for (const [endpoint, body] of [
      ["/organization/update-member-role", { organizationId: home, memberId: partnerMember, role: "owner" }],
      ["/organization/remove-member", { organizationId: home, memberIdOrEmail: mine }], ["/organization/update", { organizationId: home, data: { name: text } }],
      ["/organization/delete", { organizationId: home }], ["/organization/invite-member", { organizationId: home, email: "a@example.test", role: "owner" }],
    ] as [string, object][]) expect((await call(endpoint, partner, body)).status, `member ${endpoint}`).toBeGreaterThanOrEqual(400);
    expect(await snapshot(full)).toBe(before);
  });

  it("leave to the server what the account screen does", async () => {
    const someone = await person("Konto");
    for (const [endpoint, body] of [
      ["/list-sessions"], ["/update-user", { name: text }], ["/change-password", { currentPassword: password, newPassword: `nowe-${password}` }], ["/verify-password", { password }],
      ["/revoke-sessions", {}], ["/revoke-other-sessions", {}], ["/revoke-session", { token: "x" }], ["/change-email", { newEmail: "a@example.test" }],
      ["/delete-user", { password }], ["/verify-email?token=x"], ["/send-verification-email", { email: someone.email }],
    ] as [string, object?][]) {
      const answer = await call(endpoint, someone, body);
      expect(answer.status, `${endpoint}: ${answer.body}`).toBeGreaterThanOrEqual(400);
    }
    expect(await authDb.select({ email: user.email, name: user.name }).from(user).where(eq(user.id, someone.id))).toEqual([{ email: someone.email, name: "Konto" }]);
  });
});

import "dotenv/config";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { member, session, user } from "../../src/db/auth-schema";
import { calendarEventExceptions } from "../../src/db/calendar-schema";
import { appPool, asUser } from "../../src/db/database";
import { shoppingListItems } from "../../src/db/kitchen-schema";
import { pantryItems } from "../../src/db/pantry-schema";
import { auth, authDb } from "../../src/lib/auth";
import { todayInWarsaw } from "../../src/lib/warsaw-date";
import { passwordChangedSubject } from "../../src/lib/password-mail";
import { buildAccountExport } from "../fixtures/account-export";
import {
  changeName, changePassword, listDevices, passwordAttemptLimits, revokeDevice, revokeOtherDevices,
} from "../../src/modules/account/service";
import { createBill, settleTerm } from "../../src/modules/budget/bills/service";
import { recordExpense, recordExpenseAdjustment } from "../../src/modules/budget/expenses";
import { recordPoolContribution } from "../../src/modules/budget/pool";
import { saveSavingsGoal } from "../../src/modules/budget/savings";
import { lastDayOfMonth } from "../../src/modules/budget/plan";
import { saveBudgetPlan } from "../../src/modules/budget/service";
import { createCalendarFeed } from "../../src/modules/calendar/feed/service";
import { hashFeedToken } from "../../src/modules/calendar/feed/token";
import { createCalendarEvent } from "../../src/modules/calendar/events";
import { createRecipe } from "../../src/modules/kitchen/recipes";
import { addMealPlanEntry } from "../../src/modules/meal-plan/service";
import { signUpWithProof } from "../../src/modules/registration/service";
import { addTask } from "../../src/modules/tasks/service";

// The notice about a changed password; its failure must not undo the change.
const mail = vi.hoisted(() => ({ send: vi.fn(async (_to: string, _subject: string, _message: string) => {}) }));
vi.mock("../../src/lib/mail", () => ({ sendMail: mail.send }));

const iPhone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1";
const cookieOf = (headers: Headers) => headers.getSetCookie().map((entry) => entry.split(";")[0]).join("; ");

async function account(name: string) {
  const email = `${randomUUID()}@example.test`;
  const password = randomUUID();
  const { headers, response } = await auth.api.signUpEmail({ body: { name, email, password }, returnHeaders: true });
  return { id: response.user.id, name, email, password, headers: new Headers({ cookie: cookieOf(headers) }) };
}
type Account = Awaited<ReturnType<typeof account>>;

async function signIn({ email }: Account, password: string, userAgent = iPhone) {
  const { headers } = await auth.api.signInEmail({
    body: { email, password }, headers: new Headers({ "user-agent": userAgent }), returnHeaders: true,
  });
  return new Headers({ cookie: cookieOf(headers) });
}

const sessionOf = (headers: Headers) => auth.api.getSession({ headers });
const current = async (headers: Headers) => {
  const found = await sessionOf(headers);
  if (!found) throw new Error("No session");
  return { userId: found.user.id, sessionId: found.session.id };
};

afterAll(async () => {
  await Promise.all([appPool.end(), authDb.$client.end()]);
});

describe("devices", () => {
  it("lists active sessions without tokens, also for a sign-in older than Better Auth's fresh age", async () => {
    const person = await account("Iga");
    const phone = await signIn(person, person.password);
    const expired = await signIn(person, person.password);
    const { sessionId } = await current(person.headers);
    await authDb.update(session).set({ createdAt: new Date(Date.now() - 3 * 86_400_000) }).where(eq(session.id, sessionId));
    await authDb.update(session).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(session.id, (await current(expired)).sessionId));

    const devices = await listDevices(person.id, sessionId);
    expect(devices.map(({ name, current }) => [name, current])).toEqual([["Nieznane urządzenie", true], ["iPhone · Safari", false]]);
    expect(devices[0].signedInAt.getTime()).toBeLessThan(Date.now() - 2 * 86_400_000);
    const tokens = await authDb.select({ token: session.token }).from(session).where(eq(session.userId, person.id));
    for (const { token } of tokens) expect(JSON.stringify(devices)).not.toContain(token);
    expect(await sessionOf(phone)).not.toBeNull();
  });

  it("stays signed in for 60 days from the last use, in the database and in the browser", async () => {
    const day = 86_400_000;
    const person = await account("Iga");
    const { sessionId } = await current(person.headers);
    const expiry = async () => (await authDb.select({ at: session.expiresAt }).from(session).where(eq(session.id, sessionId)))[0].at.getTime();
    const keep = () => auth.handler(new Request(new URL("/api/auth/get-session", process.env.BETTER_AUTH_URL), {
      method: "POST", body: "{}",
      headers: { cookie: person.headers.get("cookie")!, origin: new URL(process.env.BETTER_AUTH_URL!).origin, "content-type": "application/json" },
    }));
    expect(Math.abs(await expiry() - Date.now() - 60 * day)).toBeLessThan(60_000);

    // Used within the last day: nothing to extend.
    expect((await keep()).headers.getSetCookie()).toEqual([]);

    // Last used 30 days ago. A page only reads it, as it could not give the browser the new cookie.
    const old = Date.now() + 30 * day;
    await authDb.update(session).set({ expiresAt: new Date(old) }).where(eq(session.id, sessionId));
    expect(await sessionOf(person.headers)).not.toBeNull();
    expect(await expiry()).toBe(old);

    const response = await keep();
    expect(response.status).toBe(200);
    expect(response.headers.getSetCookie().join()).toMatch(/session_token=[^;]+;.*Max-Age=5184000/);
    expect(Math.abs(await expiry() - Date.now() - 60 * day)).toBeLessThan(60_000);
  });

  it("starts with no device: signing up leaves no session behind", async () => {
    const email = `${randomUUID()}@example.test`;
    expect(await signUpWithProof({ name: "Iga", email, password: randomUUID() })).toEqual({ ok: true, email });
    const [person] = await authDb.select({ id: user.id }).from(user).where(eq(user.email, email));
    expect(await listDevices(person.id, "")).toEqual([]);
  });

  it("signs out one device, which loses access at once, and never this one", async () => {
    const person = await account("Iga");
    const phone = await signIn(person, person.password);
    const tablet = await signIn(person, person.password);
    const here = await current(person.headers);

    expect(await revokeDevice(person.headers, here, here.sessionId)).toBe("current");
    const phoneId = (await current(phone)).sessionId;
    expect(await revokeDevice(person.headers, here, phoneId)).toBe("revoked");
    expect(await sessionOf(phone)).toBeNull();
    expect(await revokeDevice(person.headers, here, phoneId)).toBe("gone");
    expect(await sessionOf(tablet)).not.toBeNull();

    await revokeOtherDevices(person.headers);
    expect(await sessionOf(tablet)).toBeNull();
    expect(await sessionOf(person.headers)).not.toBeNull();
  });

  it("does not sign out another person's device", async () => {
    const [person, stranger] = await Promise.all([account("Iga"), account("Obca")]);
    const target = (await current(stranger.headers)).sessionId;
    expect(await revokeDevice(person.headers, await current(person.headers), target)).toBe("gone");
    for (const id of ["", null, { id: target }]) {
      expect(await revokeDevice(person.headers, await current(person.headers), id)).toBe("gone");
    }
    await revokeOtherDevices(person.headers);
    expect(await sessionOf(stranger.headers)).not.toBeNull();
  });

  it("keeps the session and password endpoints off HTTP", async () => {
    const person = await account("Iga");
    const base = process.env.BETTER_AUTH_URL!;
    const call = (path: string, method: string, body?: unknown) => auth.handler(new Request(new URL(`/api/auth${path}`, base), {
      method, headers: { cookie: person.headers.get("cookie")!, origin: base, "content-type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    }));
    expect((await call("/get-session", "GET")).status).toBe(200);
    expect((await call("/list-sessions", "GET")).status).toBe(404);
    for (const path of ["/revoke-session", "/revoke-sessions", "/revoke-other-sessions", "/change-password", "/verify-password", "/update-user"]) {
      expect((await call(path, "POST", {})).status, path).toBe(404);
    }
  });
});

describe("name and password", () => {
  it("changes the name within its limits", async () => {
    const person = await account("Iga");
    expect(await changeName(person.headers, "  Iga Nowa ")).toBe(true);
    for (const name of ["   ", "x".repeat(65), null]) expect(await changeName(person.headers, name)).toBe(false);
    expect((await sessionOf(person.headers))?.user.name).toBe("Iga Nowa");
  });

  it("refuses a wrong current password and a bad new one, and changes nothing", async () => {
    const person = await account("Iga");
    const next = randomUUID();
    mail.send.mockClear();
    const change = (input: Partial<Parameters<typeof changePassword>[2]>) => changePassword(person.headers, person, {
      current: person.password, next, confirmation: input.next ?? next, revokeOthers: true, ...input,
    });
    expect(await change({ current: randomUUID() })).toEqual({ ok: false, reason: "wrong" });
    expect(await change({ current: "" })).toEqual({ ok: false, reason: "wrong" });
    expect(await change({ next: "x".repeat(11) })).toEqual({ ok: false, reason: "length" });
    expect(await change({ next: "x".repeat(129) })).toEqual({ ok: false, reason: "length" });
    expect(await change({ confirmation: "inne" })).toEqual({ ok: false, reason: "mismatch" });
    expect(await change({ next: person.password })).toEqual({ ok: false, reason: "same" });
    expect(mail.send).not.toHaveBeenCalled();
    expect(await sessionOf(person.headers)).not.toBeNull();
    await signIn(person, person.password);
  });

  it("changes the password, replaces this session, ends the others and says so by e-mail", async () => {
    const person = await account("Iga");
    const phone = await signIn(person, person.password);
    const next = randomUUID();
    mail.send.mockClear();
    mail.send.mockRejectedValueOnce(new Error("SMTP down"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await changePassword(person.headers, person, { current: person.password, next, confirmation: next, revokeOthers: true });
    if (!result.ok) throw new Error(result.reason);
    await vi.waitFor(() => expect(log).toHaveBeenCalledWith("[account] Password change e-mail delivery failed"));
    log.mockRestore();

    expect(await sessionOf(phone)).toBeNull();
    expect(await sessionOf(person.headers)).toBeNull();
    const renewed = new Headers({ cookie: cookieOf(result.headers) });
    expect((await sessionOf(renewed))?.user.id).toBe(person.id);
    await expect(signIn(person, person.password)).rejects.toThrow();
    await signIn(person, next);

    const [to, subject, message] = mail.send.mock.calls[0];
    expect([to, subject]).toEqual([person.email, passwordChangedSubject]);
    for (const secret of [person.password, next, "token"]) expect(message).not.toContain(secret);
  });

  it("can leave the other devices signed in", async () => {
    const person = await account("Iga");
    const phone = await signIn(person, person.password);
    const next = randomUUID();
    expect((await changePassword(person.headers, person, { current: person.password, next, confirmation: next, revokeOthers: false })).ok).toBe(true);
    expect(await sessionOf(phone)).not.toBeNull();
    expect(await sessionOf(person.headers)).not.toBeNull();
  });

  it("limits guesses of the current password per account, also in parallel", async () => {
    const [person, other] = await Promise.all([account("Iga"), account("Ola")]);
    const next = randomUUID();
    const change = (who: Account, guess: string) => changePassword(who.headers, who, { current: guess, next, confirmation: next, revokeOthers: false });
    const { max } = passwordAttemptLimits[0];
    const answers = await Promise.all(Array.from({ length: max + 2 }, () => change(person, randomUUID())));
    expect(answers.filter((answer) => !answer.ok && answer.reason === "wrong")).toHaveLength(max);
    // Even the right password waits now; another account does not.
    expect(await change(person, person.password)).toMatchObject({ ok: false, reason: "limit" });
    expect((await change(other, other.password)).ok).toBe(true);
  });
});

describe("data export", () => {
  const huge = 99_999_999_999_999n;
  let owner: Account;
  let mate: Account;
  let stranger: Account;
  let home: string;
  let feedToken: string;

  async function createHousehold(person: Account, name: string) {
    const created = await auth.api.createOrganization({ headers: person.headers, body: { name, slug: randomUUID() } });
    if (!created) throw new Error("No household");
    return created.id;
  }
  const exported = async (person: Account) => buildAccountExport(person, await auth.api.listOrganizations({ headers: person.headers }));
  const today = todayInWarsaw();
  const month = today.slice(0, 7);

  beforeAll(async () => {
    [owner, mate, stranger] = await Promise.all([account("Właścicielka"), account("Domownik"), account("Obca")]);
    home = await createHousehold(owner, "Dom eksportu");
    const otherHome = await createHousehold(stranger, "CUDZY DOM");
    await authDb.insert(member).values({ id: randomUUID(), organizationId: home, userId: mate.id, role: "member", createdAt: new Date() });

    await addTask(owner.id, { scope: "personal", title: "Moje prywatne zadanie", plannedFor: null });
    await addTask(owner.id, { scope: "household", householdId: home, title: "Wspólne zadanie", plannedFor: today, assignedUserId: mate.id });
    await addTask(mate.id, { scope: "personal", title: "SEKRET domownika", plannedFor: null });
    await addTask(stranger.id, { scope: "household", householdId: otherHome, title: "CUDZE zadanie", plannedFor: null, assignedUserId: null });

    const event = { day: today, startTime: "10:00", endTime: null, location: null, note: null };
    await createCalendarEvent(owner.id, undefined, { ...event, title: "Moje prywatne wydarzenie", visibility: "private" });
    const { id: series } = await createCalendarEvent(owner.id, home, {
      ...event, title: "Wspólna seria", visibility: "shared",
      repeat: { frequency: "daily", interval: 1, weekdays: null, monthlyMode: null, until: null, count: 3 },
    });
    await asUser(owner.id, (tx) => tx.insert(calendarEventExceptions).values({ eventId: series, occurrenceDay: today, cancelled: true }));
    // Private, but added inside the shared household: still only its author's.
    await createCalendarEvent(mate.id, home, { ...event, title: "SEKRET wydarzenie domownika", visibility: "private" });
    await createCalendarEvent(stranger.id, otherHome, { ...event, title: "CUDZE wydarzenie", visibility: "shared" });

    const recipe = (title: string) => ({
      title, servings: 2, instructions: "Gotuj.", ingredients: [{ name: "dynia", quantity: 1.125, unit: "kg" as const }],
    });
    const recipeId = await createRecipe(mate.id, home, recipe("Zupa z dyni"));
    await createRecipe(stranger.id, otherHome, recipe("CUDZA zupa"));
    await addMealPlanEntry(owner.id, home, { day: today, slot: "obiad", recipeId });
    await addMealPlanEntry(stranger.id, otherHome, { day: today, slot: "obiad", title: "CUDZY obiad", servings: 2 });
    for (const [person, household, name] of [[owner, home, "mleko"], [stranger, otherHome, "CUDZE mleko"]] as const) {
      await asUser(person.id, async (tx) => {
        await tx.insert(shoppingListItems).values({ householdId: household, name, quantity: 9_999_999.999, unit: "l", addedByUserId: person.id });
        await tx.insert(pantryItems).values({ householdId: household, name, quantity: 0.125, unit: "opak", packageQuantity: 0.75, packageUnit: "l", addedByUserId: person.id });
      });
    }

    const zero = { housing: 0n, bills: 0n, food: huge, transport: 0n, other: 0n };
    await saveBudgetPlan(owner.id, { householdId: home, month, revision: 0, limits: zero, contributions: new Map([[owner.id, 12_345n], [mate.id, 0n]]) });
    const pay = (householdId: string, contributorId: string, amountMinor: bigint) => recordPoolContribution(contributorId, {
      householdId, requestKey: randomUUID(), amountMinor, contributionDate: today, contributorId,
    });
    expect(await pay(home, owner.id, huge)).toBe("saved");
    expect(await pay(home, mate.id, huge)).toBe("saved");
    expect(await pay(otherHome, stranger.id, 777n)).toBe("saved");
    const goalKey = { householdId: home, requestKey: randomUUID() };
    expect(await saveSavingsGoal(owner.id, { ...goalKey, kind: "create", title: "Rower", targetMinor: huge })).toBe("saved");
    const { rows: [goal] } = await asUser(owner.id, (tx) => tx.execute<{ id: string }>(sql`
      select id from public.read_household_savings_goals(${home}, ${`${month}-01`}::date)
    `));
    expect(await saveSavingsGoal(owner.id, { householdId: home, requestKey: randomUUID(), kind: "reserve", goalId: goal.id, amountMinor: 500n })).toBe("saved");
    expect(await saveSavingsGoal(owner.id, { householdId: home, requestKey: randomUUID(), kind: "plan", goalId: goal.id, month, amountMinor: 300n, expectedMinor: 0n })).toBe("saved");

    const buy = { householdId: home, category: "food" as const, expenseDate: today };
    expect(await recordExpense(mate.id, { ...buy, requestKey: randomUUID(), title: "Prywatnie", amountMinor: 1_001n, source: "private", payerId: mate.id })).toBe("saved");
    expect(await recordExpense(owner.id, { ...buy, requestKey: randomUUID(), title: "Z puli", amountMinor: 200n, source: "pool" })).toBe("saved");
    expect(await recordExpense(owner.id, { ...buy, requestKey: randomUUID(), title: "Z celu", amountMinor: 100n, source: "goal", goalId: goal.id })).toBe("saved");
    expect(await recordExpense(stranger.id, {
      ...buy, householdId: otherHome, requestKey: randomUUID(), title: "CUDZY zakup", amountMinor: 1n, source: "private", payerId: stranger.id,
    })).toBe("saved");
    const { households: [{ budget }] } = await exported(owner);
    const bought = budget.expenses.find(({ title }) => title === "Prywatnie")!;
    expect(await recordExpenseAdjustment(owner.id, {
      householdId: home, expenseId: bought.id, requestKey: randomUUID(), kind: "refund", amountMinor: 1n, date: today,
    })).toBe("saved");

    const rent = { category: "housing" as const, payerId: mate.id, note: null, lastDay: null };
    const monthly = { firstMonth: month, dueDay: 31, intervalMonths: 1, amountMinor: 1n, variable: false };
    expect(await createBill(owner.id, home, randomUUID(), { ...rent, name: "Czynsz" }, monthly)).toBe("saved");
    expect(await createBill(stranger.id, otherHome, randomUUID(), { ...rent, payerId: null, name: "CUDZY czynsz" }, monthly)).toBe("saved");
    const { households: [{ budget: { bills } }] } = await exported(owner);
    expect((await settleTerm(owner.id, { householdId: home, billId: bills[0].id, month, kind: "skip" })).result).toBe("saved");

    feedToken = (await createCalendarFeed(owner.id))!;
  }, 60_000);

  it("holds my private data and my household's shared data", async () => {
    const data = await exported(owner);
    expect(data).toMatchObject({ format: "life-os/eksport", version: 1, account: { name: "Właścicielka", email: owner.email } });
    expect(data.private.tasks.map(({ title }) => title)).toEqual(["Moje prywatne zadanie"]);
    expect(data.private.events.map(({ title }) => title)).toEqual(["Moje prywatne wydarzenie"]);
    expect(data.households).toHaveLength(1);
    const [house] = data.households;
    expect(house).toMatchObject({
      name: "Dom eksportu",
      members: [{ name: "Domownik", me: false }, { name: "Właścicielka", me: true }],
      tasks: [{ title: "Wspólne zadanie", plannedFor: today, assignee: "Domownik" }],
      events: [{
        title: "Wspólna seria", startTime: "10:00", repeat: { frequency: "daily", count: 3 },
        exceptions: [{ occurrenceDay: today, cancelled: true }],
      }],
      recipes: [{ title: "Zupa z dyni", ingredients: [{ name: "dynia", quantity: 1.125, unit: "kg" }] }],
      mealPlan: [{ title: "Zupa z dyni", slot: "obiad", recipeId: house.recipes[0].id }],
      shoppingList: [{ name: "mleko", quantity: 9_999_999.999 }],
      pantry: [{ name: "mleko", quantity: 0.125, packageQuantity: 0.75, packageUnit: "l" }],
    });
  });

  it("keeps every amount exact, as text", async () => {
    const { budget } = JSON.parse(JSON.stringify(await exported(owner))).households[0];
    expect(budget.plans).toHaveLength(1);
    expect(budget.plans[0]).toMatchObject({ month, contributions: [{ name: "Domownik", amountMinor: "0" }, { name: "Właścicielka", amountMinor: "12345" }] });
    expect(budget.plans[0].limits).toContainEqual({ category: "food", amountMinor: String(huge) });
    // Twice the largest single amount, less the purchases from the pool and from the goal.
    expect(budget.pool).toEqual({
      balanceMinor: String(2n * huge - 300n), reservedMinor: "400", contributions: [{ month, amountMinor: String(2n * huge) }],
      contributionEntries: [{ date: today, amountMinor: String(huge), name: "Właścicielka" }, { date: today, amountMinor: String(huge), name: "Domownik" }],
    });
    expect(budget.goals).toMatchObject([{ title: "Rower", targetMinor: String(huge), reservedMinor: "400", plans: [{ month, amountMinor: "300" }] }]);
    const at = expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
    expect(budget.goals[0].history).toEqual([
      { kind: "reserve", amountMinor: "500", expenseId: null, recordedAt: at },
      { kind: "purchase", amountMinor: "-100", expenseId: budget.expenses.find(({ title }: { title: string }) => title === "Z celu").id, recordedAt: at },
    ]);
    expect(budget.bills).toEqual([{
      id: expect.any(String), name: "Czynsz", category: "housing", paidFrom: "member", payerName: "Domownik", note: null, createdOn: today, lastDay: null,
      versions: [{ fromMonth: month, firstMonth: month, intervalMonths: 1, dueDay: 31, amountMinor: "1", variable: false }],
      terms: [{ month, dueOn: lastDayOfMonth(month), status: "skipped", expenseId: null }],
    }]);
    const byTitle = Object.fromEntries(budget.expenses.map((expense: { title: string }) => [expense.title, expense]));
    expect(byTitle).toMatchObject({
      Prywatnie: { amountMinor: "1001", paidFrom: "member", payerName: "Domownik", goal: null, adjustments: [{ kind: "refund", date: today, amountMinor: "1" }] },
      "Z puli": { amountMinor: "200", paidFrom: "pool", payerName: null, goal: null, adjustments: [] },
      "Z celu": { amountMinor: "100", paidFrom: "goal", payerName: null, goal: "Rower", adjustments: [] },
    });
  });

  it("holds nobody else's data and no secrets", async () => {
    const text = JSON.stringify(await exported(owner));
    expect(text).not.toMatch(/SEKRET|CUDZ/);
    const secrets = await authDb.execute<{ value: string }>(sql`
      select token as value from public.session where user_id in (${owner.id}, ${mate.id})
      union all select password from public.account where user_id in (${owner.id}, ${mate.id})
    `);
    for (const secret of [
      ...secrets.rows.map(({ value }) => value), owner.password, feedToken, hashFeedToken(feedToken),
      owner.id, mate.id, mate.email, stranger.id, stranger.email, home,
    ]) expect(text).not.toContain(secret);
    expect(text).not.toMatch(/token|password|hash|requestKey|kalendarz\/ics/i);
  });

  it("leaves out a household the person does not belong to, even when asked for it by id", async () => {
    const data = await buildAccountExport(stranger, [{ id: home, name: "Dom eksportu" }]);
    expect(data.households).toEqual([]);
    expect(JSON.stringify(data)).not.toMatch(/Wspóln|Zupa z dyni|Rower/);
  });

  it("names a contributor who left only as the household knew them", async () => {
    // In a household of its own, so the amounts the other tests check stay as they are.
    const leaver = await account("Dawne imię");
    const own = await createHousehold(leaver, "Dom z byłym");
    await authDb.insert(member).values({ id: randomUUID(), organizationId: own, userId: owner.id, role: "member", createdAt: new Date() });
    const names = async () => (await buildAccountExport(owner, [{ id: own, name: "Dom z byłym" }])).households[0]
      .budget.pool.contributionEntries.map(({ name }) => name);
    expect(await recordPoolContribution(leaver.id, {
      householdId: own, requestKey: randomUUID(), amountMinor: 5n, contributionDate: today, contributorId: leaver.id,
    })).toBe("saved");
    expect(await names()).toEqual(["Dawne imię"]);
    expect(await recordExpense(leaver.id, {
      householdId: own, requestKey: randomUUID(), title: "Zakup", category: "food", expenseDate: today, amountMinor: 1n, source: "private", payerId: leaver.id,
    })).toBe("saved");
    await changeName(leaver.headers, "Nowe imię");
    await authDb.delete(member).where(eq(member.userId, leaver.id));
    expect(await names()).toEqual(["Dawne imię"]);
  });

  it("drops the household's data once membership ends", async () => {
    const leaver = await account("Były domownik");
    await authDb.insert(member).values({ id: randomUUID(), organizationId: home, userId: leaver.id, role: "member", createdAt: new Date() });
    expect((await exported(leaver)).households).toHaveLength(1);
    await authDb.delete(member).where(eq(member.userId, leaver.id));
    expect(await buildAccountExport(leaver, [{ id: home, name: "Dom eksportu" }])).toMatchObject({ private: { tasks: [], events: [] }, households: [] });
  });
});

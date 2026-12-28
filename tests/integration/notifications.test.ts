import "dotenv/config";
import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { member, session as sessions } from "../../src/db/auth-schema";
import { appPool, asUser, db } from "../../src/db/database";
import { mealPlanEntries } from "../../src/db/meal-plan-schema";
import { pushDeliveries, pushSubscriptions } from "../../src/db/notification-schema";
import { pantryItems } from "../../src/db/pantry-schema";
import { tasks } from "../../src/db/task-schema";
import { auth, authDb } from "../../src/lib/auth";
import { addDays } from "../../src/lib/iso-day";
import { timeInWarsaw, todayInWarsaw, warsawInstant } from "../../src/lib/warsaw-date";
import { createBill, endBill, listBills, settleTerm } from "../../src/modules/budget/bills/service";
import { createCalendarEvent, deleteCalendarEvent, updateCalendarEvent } from "../../src/modules/calendar/events";
import { deliverDue, leaseMs, type DeliverOptions } from "../../src/modules/notifications/deliver";
import { completeFromNotification } from "../../src/modules/notifications/done";
import type { SendResult, Sending, Target } from "../../src/modules/notifications/send";
import { getSettings, saveSettings } from "../../src/modules/notifications/settings";
import type { SettingsInput } from "../../src/modules/notifications/settings-form";
import { listRecipients, removeSubscription, saveSubscription, subscriptionLimit } from "../../src/modules/notifications/subscriptions";
import { addTask, deleteTask, setTaskStatus, skipTask, updateTask } from "../../src/modules/tasks/service";
import type { NewTask, UpdateTask } from "../../src/modules/tasks/validation";
import { pushBrowser } from "../fixtures/push-browser";

type Person = { id: string; email: string; password: string; headers: Headers; sessionId: string };

async function signIn(email: string, password: string) {
  const { headers, response } = await auth.api.signInEmail({ body: { email, password }, returnHeaders: true });
  const cookie = headers.getSetCookie().map((entry) => entry.split(";")[0]).join("; ");
  const [{ id }] = await authDb.select({ id: sessions.id }).from(sessions).where(eq(sessions.token, response.token));
  return { headers: new Headers({ cookie }), sessionId: id };
}

async function account(name: string): Promise<Person> {
  const email = `${randomUUID()}@example.test`;
  const password = randomUUID();
  const { user } = await auth.api.signUpEmail({ body: { name, email, password } });
  return { id: user.id, email, password, ...await signIn(email, password) };
}

/** A household of the first person with the others in it. */
async function household(owner: Person, ...others: Person[]) {
  const home = await auth.api.createOrganization({ headers: owner.headers, body: { name: "Dom testowy", slug: `dom-${randomUUID()}` } });
  if (!home) throw new Error("No household");
  for (const { id } of others) {
    await authDb.insert(member).values({ id: randomUUID(), organizationId: home.id, userId: id, role: "member", createdAt: new Date() });
  }
  return home.id;
}

async function turnOn({ id, sessionId }: Person) {
  const browser = pushBrowser();
  expect(await saveSubscription({ id, sessionId }, browser)).toBe(true);
  return browser;
}

const everything: SettingsInput = { on: ["digest", "task", "event", "bill", "assigned"], digestTime: "07:30", quiet: null, hideContent: false };

/** Far enough from now that nothing here is "already past" when it is written down. */
const day = addDays(todayInWarsaw(), 5);
const at = (time: string, on = day) => warsawInstant(on, time);

/** A push service that remembers what went to whom. */
function recorder(answer: (target: Target, sending: Sending) => SendResult | Promise<SendResult> = () => ({ outcome: "sent" })) {
  const sent: (Sending & { endpoint: string })[] = [];
  const send: DeliverOptions["send"] = async (target, sending) => {
    sent.push({ ...sending, endpoint: target.endpoint });
    return answer(target, sending);
  };
  return { sent, send, titles: () => sent.map(({ userId, message }) => [userId, message.title]).sort() };
}
const run = (now: Date, only: readonly Person[], send: DeliverOptions["send"], more: Partial<DeliverOptions> = {}) =>
  deliverDue({ now: () => now, only: only.map(({ id }) => id), send, log: (line) => { throw new Error(line); }, ...more });

const deliveries = (userId: string) => asUser(userId, (tx) => tx.select().from(pushDeliveries).where(eq(pushDeliveries.userId, userId)));
const personal = (task: Partial<NewTask> = {}) => ({ scope: "personal", title: "Leki", plannedFor: day, plannedTime: "15:00", ...task }) as NewTask;
const edit = (id: string, change: Partial<UpdateTask>) => ({ id, title: "Leki", plannedFor: day, ...change }) as UpdateTask;

async function sqlCode(operation: Promise<unknown>) {
  try {
    await operation;
    return null;
  } catch (error) {
    const cause = error as { cause?: { code?: string }; code?: string };
    return cause.cause?.code ?? cause.code ?? "unknown";
  }
}

afterAll(async () => { await Promise.all([appPool.end(), authDb.$client.end()]); });

describe("browsers and sessions", () => {
  let ola: Person;
  let jan: Person;
  beforeEach(async () => { [ola, jan] = await Promise.all([account("Ola"), account("Jan")]); }, 30_000);
  const browsersOf = async ({ id }: Person) => (await listRecipients()).get(id)?.length ?? 0;

  it("are visible and changeable only to their owner (RLS), and unknown to the function's caller beyond ids", async () => {
    const browser = await turnOn(ola);
    const seen = await asUser(jan.id, (tx) => tx.execute(sql`select * from public.push_subscriptions`));
    expect(seen.rows).toEqual([]);
    expect((await db.execute(sql`select * from public.push_subscriptions`)).rows).toEqual([]);
    expect((await asUser(jan.id, (tx) => tx.execute(sql`delete from public.push_subscriptions where user_id = ${ola.id}`))).rowCount).toBe(0);
    await removeSubscription(jan.id, browser.endpoint);
    expect(await browsersOf(ola)).toBe(1);
    expect(await sqlCode(asUser(jan.id, (tx) => tx.insert(pushSubscriptions).values({ ...pushBrowser(), userId: ola.id, sessionId: ola.sessionId })))).toBe("42501");
    const { fields } = await db.execute(sql`select * from public.push_recipients()`);
    expect(fields.map(({ name }) => name)).toEqual(["user_id", "subscription_id"]);
    // Someone else's session does not make one a recipient.
    await asUser(jan.id, (tx) => tx.insert(pushSubscriptions).values({ userId: jan.id, sessionId: (ola.sessionId), endpoint: pushBrowser().endpoint, p256dh: browser.p256dh, auth: browser.auth }))
      .catch(() => {});
    expect(await browsersOf(jan)).toBe(0);
  });

  it("end with signing out, a remote sign-out, a new password and an expired session", async () => {
    await turnOn(ola);
    await auth.api.signOut({ headers: ola.headers });
    expect(await browsersOf(ola)).toBe(0);

    const phone = { ...ola, ...await signIn(ola.email, ola.password) };
    const computer = { ...ola, ...await signIn(ola.email, ola.password) };
    await turnOn(phone);
    await turnOn(computer);
    expect(await browsersOf(ola)).toBe(2);
    await auth.api.revokeOtherSessions({ headers: computer.headers });
    expect(await browsersOf(ola)).toBe(1);
    await authDb.update(sessions).set({ expiresAt: new Date(Date.now() - 60_000) }).where(eq(sessions.id, computer.sessionId));
    expect(await browsersOf(ola)).toBe(0);

    const again = { ...ola, ...await signIn(ola.email, ola.password) };
    await turnOn(again);
    await auth.api.changePassword({ headers: again.headers, body: { currentPassword: ola.password, newPassword: randomUUID(), revokeOtherSessions: true } });
    expect(await browsersOf(ola)).toBe(0);
    // A session that is gone cannot get a browser back.
    expect(await saveSubscription({ id: ola.id, sessionId: again.sessionId }, pushBrowser())).toBe(false);
  });

  it("move with the person to a new session, and to another account that proves it has the browser", async () => {
    const browser = await turnOn(ola);
    const later = { ...ola, ...await signIn(ola.email, ola.password) };
    expect(await saveSubscription({ id: ola.id, sessionId: later.sessionId }, browser)).toBe(true);
    expect(await browsersOf(ola)).toBe(1);

    // Knowing the address alone takes nothing over.
    expect(await saveSubscription({ id: jan.id, sessionId: jan.sessionId }, { ...pushBrowser(), endpoint: browser.endpoint })).toBe(false);
    expect([await browsersOf(ola), await browsersOf(jan)]).toEqual([1, 0]);
    expect(await saveSubscription({ id: jan.id, sessionId: jan.sessionId }, browser)).toBe(true);
    expect([await browsersOf(ola), await browsersOf(jan)]).toEqual([0, 1]);
  });

  it(`are at most ${subscriptionLimit}: the longest unseen one goes`, async () => {
    const first = await turnOn(ola);
    for (let count = 0; count < subscriptionLimit; count += 1) await turnOn({ ...ola, ...await signIn(ola.email, ola.password) });
    expect(await browsersOf(ola)).toBe(subscriptionLimit);
    const left = await asUser(ola.id, (tx) => tx.select({ endpoint: pushSubscriptions.endpoint }).from(pushSubscriptions));
    expect(left.map(({ endpoint }) => endpoint)).not.toContain(first.endpoint);
  }, 30_000);

  it("settings belong to one person and keep kinds this version does not know", async () => {
    await asUser(ola.id, (tx) => tx.execute(sql`insert into public.notification_settings (user_id, muted_kinds) values (${ola.id}, '{przyszly}')`));
    await saveSettings(ola.id, { ...everything, on: ["task"], quiet: { from: "23:00", to: "06:00" }, hideContent: true });
    expect(await getSettings(ola.id)).toMatchObject({ muted: ["digest", "event", "bill", "assigned", "review", "przyszly"], quiet: { from: "23:00", to: "06:00" }, hideContent: true });
    expect(await getSettings(jan.id)).toMatchObject({ muted: [], digestTime: "07:30", quiet: { from: "22:00", to: "07:00" } });
    expect(await sqlCode(asUser(jan.id, (tx) => tx.execute(sql`insert into public.notification_settings (user_id) values (${ola.id})`)))).toBe("42501");
  });
});

describe("who gets what", () => {
  let ola: Person;
  let jan: Person;
  let ewa: Person;
  let home: string;
  beforeEach(async () => {
    [ola, jan, ewa] = await Promise.all([account("Ola"), account("Jan"), account("Ewa")]);
    home = await household(ola, jan);
    await household(ewa);
    for (const person of [ola, jan, ewa]) {
      await turnOn(person);
      await saveSettings(person.id, everything);
    }
  }, 30_000);
  const all = () => [ola, jan, ewa];
  const shared = (task: Partial<NewTask> = {}) => ({ scope: "household", householdId: home, title: "Śmieci", plannedFor: day, plannedTime: "15:00", ...task }) as NewTask;

  it("a private task only its owner; a shared one its person, or everyone at home", async () => {
    await addTask(ola.id, personal());
    await addTask(ola.id, shared());
    await addTask(ola.id, shared({ title: "Zakupy Jana", assignedUserId: jan.id } as Partial<NewTask>));
    const { send, titles, sent } = recorder();
    await run(new Date(at("15:00").getTime() - 1), all(), send);
    expect(titles().filter(([, title]) => title !== "Nowe zadanie dla Ciebie")).toEqual([]);
    await run(at("15:00"), all(), send);
    await run(at("15:01"), all(), send);
    const timed = sent.filter(({ key }) => key.startsWith("task:"));
    expect(timed.map(({ userId, message }) => [userId, message.title]).sort()).toEqual([
      [ola.id, "Leki"], [ola.id, "Śmieci"], [jan.id, "Śmieci"], [jan.id, "Zakupy Jana"],
    ].sort());
    expect(timed.find(({ message }) => message.title === "Zakupy Jana")).toMatchObject({
      urgent: true, message: { body: "Dziś o 15:00", path: expect.stringContaining(`/zadania?dom=${home}&zadanie=`), task: { day } },
    });
  });

  it("a member who left gets nothing more, and their task goes to everyone at home", async () => {
    await addTask(ola.id, shared({ assignedUserId: jan.id } as Partial<NewTask>));
    await createCalendarEvent(ola.id, home, { day, title: "Wywiadówka", startTime: "15:00", endTime: null, visibility: "shared" });
    await authDb.delete(member).where(and(eq(member.organizationId, home), eq(member.userId, jan.id)));
    const { send, titles } = recorder();
    await run(at("15:00"), all(), send);
    expect(titles()).toEqual([[ola.id, "Wywiadówka"], [ola.id, "Śmieci"]].sort());
  });

  it("private events only their author; shared ones everyone at home, 15 minutes before", async () => {
    await createCalendarEvent(jan.id, home, { day, title: "Niespodzianka", startTime: "18:00", endTime: "19:30", location: "Kino", visibility: "private" });
    await createCalendarEvent(jan.id, home, { day, title: "Kolacja", startTime: "18:00", endTime: null, visibility: "shared" });
    await createCalendarEvent(jan.id, home, { day, title: "Cały dzień", startTime: null, endTime: null, visibility: "shared" });
    const { send, titles, sent } = recorder();
    await run(at("17:44"), all(), send);
    expect(sent).toEqual([]);
    await run(at("17:45"), all(), send);
    expect(titles()).toEqual([[jan.id, "Niespodzianka"], [jan.id, "Kolacja"], [ola.id, "Kolacja"]].sort());
    expect(sent.find(({ message }) => message.title === "Niespodzianka")!.message.body).toBe("Dziś o 18:00–19:30\nKino");
  });

  it("being given a task tells the person, never the one who did it", async () => {
    const soon = () => new Date(Date.now() + 90_000);
    await addTask(ola.id, shared({ plannedTime: null, assignedUserId: jan.id } as Partial<NewTask>));
    await addTask(ola.id, shared({ title: "Moje", plannedTime: null, assignedUserId: ola.id } as Partial<NewTask>));
    const back = await addTask(ola.id, shared({ title: "Pomyłka", plannedTime: null, assignedUserId: jan.id } as Partial<NewTask>));
    await updateTask(ola.id, { id: back, title: "Pomyłka", plannedFor: day, assignedUserId: null } as UpdateTask);
    const only: SettingsInput = { ...everything, on: ["assigned"] };
    for (const person of all()) await saveSettings(person.id, only);
    const { send, sent } = recorder();
    await run(new Date(), all(), send);
    expect(sent).toEqual([]);
    await run(soon(), all(), send);
    await run(soon(), all(), send);
    expect(sent.map(({ userId, message }) => [userId, message.title, message.body.split("\n")[0]])).toEqual([[jan.id, "Nowe zadanie dla Ciebie", "Śmieci"]]);
  });

  it("a turn passed on tells the next person; the same person's next time is no news", async () => {
    for (const person of all()) await saveSettings(person.id, { ...everything, on: ["assigned"] });
    const repeat = { mode: "completion", frequency: "daily", interval: 7 } as const;
    const turns = await addTask(ola.id, shared({ title: "Kosze", plannedTime: null, repeat, turns: [ola.id, jan.id] } as Partial<NewTask>));
    const always = await addTask(jan.id, shared({ title: "Trawnik", plannedTime: null, repeat, assignedUserId: jan.id } as Partial<NewTask>));
    await setTaskStatus(ola.id, { id: turns, status: "DONE" });
    await setTaskStatus(ola.id, { id: always, status: "DONE" });
    const { send, sent } = recorder();
    await run(new Date(Date.now() + 90_000), all(), send);
    expect(sent.map(({ userId, message }) => [userId, message.title, message.body.split("\n")[0]])).toEqual([[jan.id, "Twoja kolej", "Kosze"]]);
  });

  it("the digest holds one's own day from every household, and does not come when empty", async () => {
    await addTask(ola.id, personal({ title: "Sekret Oli", plannedTime: null }));
    await addTask(ola.id, shared({ title: "Wspólne", plannedTime: null }));
    await addTask(ola.id, shared({ title: "Tylko Jana", plannedTime: null, plannedFor: addDays(day, -1), assignedUserId: jan.id } as Partial<NewTask>));
    await createCalendarEvent(ola.id, home, { day, title: "Imieniny", startTime: null, endTime: null, visibility: "shared" });
    await asUser(ola.id, async (tx) => {
      await tx.insert(mealPlanEntries).values({ householdId: home, day, slot: "obiad", position: 0, title: "Pierogi", servings: 2, createdByUserId: ola.id });
      await tx.insert(pantryItems).values([
        { householdId: home, name: "mleko", quantity: 1, expiresOn: addDays(day, 1), addedByUserId: ola.id },
        { householdId: home, name: "zjedzone", quantity: 0, expiresOn: day, addedByUserId: ola.id },
        { householdId: home, name: "ryż", quantity: 1, expiresOn: addDays(day, 30), addedByUserId: ola.id },
      ]);
    });
    for (const person of all()) await saveSettings(person.id, { ...everything, on: ["digest"] });
    const { send, sent } = recorder();
    await run(at("07:29"), all(), send);
    expect(sent).toEqual([]);
    await run(at("07:30"), all(), send);
    await run(at("08:30"), all(), send);
    const text = new Map(sent.map(({ userId, message }) => [userId, message]));
    expect(sent).toHaveLength(2);
    expect(text.get(ola.id)).toMatchObject({ title: "Dziś: 2 zadania, 1 wydarzenie" });
    expect(text.get(ola.id)!.body).toMatch(/^Imieniny\nZadania: .*Sekret Oli.*\nJadłospis: Pierogi\nKończy się termin: mleko \(jutro\)$/);
    expect(text.get(jan.id)!.body).toBe("Imieniny\nZadania: Wspólne\nZaległe: Tylko Jana\nJadłospis: Pierogi\nKończy się termin: mleko (jutro)");
    // Ewa has nothing and gets nothing; the day is settled, not asked about again.
    expect((await deliveries(ewa.id)).map(({ status }) => status)).toEqual(["dropped"]);
  });
});

describe("recurring bills", () => {
  let ola: Person;
  let jan: Person;
  let ewa: Person;
  let home: string;
  const month = day.slice(0, 7);
  beforeEach(async () => {
    [ola, jan, ewa] = await Promise.all([account("Ola"), account("Jan"), account("Ewa")]);
    home = await household(ola, jan);
    for (const person of [ola, jan, ewa]) {
      await turnOn(person);
      await saveSettings(person.id, { ...everything, on: ["bill", "digest"] });
    }
  }, 30_000);
  const add = async (name: string, payerId: string | null = null, dueOn = day) => {
    expect(await createBill(ola.id, home, randomUUID(), { name, category: "housing", payerId, note: null, lastDay: null }, {
      firstMonth: dueOn.slice(0, 7), intervalMonths: 1, dueDay: Number(dueOn.slice(8)), amountMinor: 123_456n, variable: false,
    })).toBe("saved");
    return (await listBills(ola.id, home)).find((bill) => bill.name === name)!;
  };

  it("remind the evening before, once for the day, whoever pays or everyone; without amounts", async () => {
    await add("Czynsz");
    const power = await add("Prąd", jan.id);
    await add("Woda", ola.id);
    const { send, sent } = recorder();
    const eve = addDays(day, -1);
    await run(at("17:59", eve), [ola, jan, ewa], send);
    expect(sent).toEqual([]);
    await run(at("18:00", eve), [ola, jan, ewa], send);
    await run(at("19:00", eve), [ola, jan, ewa], send);
    expect(sent.map(({ userId, message, urgent }) => [userId, message.title, message.body, urgent]).sort()).toEqual([
      [ola.id, "Jutro termin opłat (2)", "Czynsz\nWoda", false], [jan.id, "Jutro termin opłat (2)", "Czynsz\nPrąd", false],
    ].sort());
    expect(JSON.stringify(sent.map(({ message }) => message))).not.toMatch(/(?<![\w-])1234(?![\w-])|1 234|zł/);
    expect(sent[0].message.path).toBe(`/budzet?dom=${home}&miesiac=${month}&widok=oplaty`);
    expect(power.payerId).toBe(jan.id);
  });

  it("paid, skipped and ended ones do not remind; the digest has today's and overdue ones", async () => {
    const [paid, skipped, ended] = [await add("Zapłacona", ola.id), await add("Pominięta"), await add("Zakończona")];
    await add("Zostaje");
    expect((await settleTerm(ola.id, { householdId: home, billId: paid.id, month, kind: "pay-usual", requestKey: randomUUID(), expectedMinor: 123_456n })).result).toBe("saved");
    expect((await settleTerm(ola.id, { householdId: home, billId: skipped.id, month, kind: "skip" })).result).toBe("saved");
    expect(await endBill(ola.id, home, ended.id, ended.revision, addDays(day, -1))).toBe("saved");
    const { send, sent } = recorder();
    await run(at("18:00", addDays(day, -1)), [ola], send);
    await run(at("07:30"), [ola], send);
    await run(at("07:30", addDays(day, 1)), [ola], send);
    expect(sent.map(({ message }) => [message.title, message.body])).toEqual([
      ["Jutro termin opłaty", "Zostaje"], ["Dziś: 1 opłata", "Opłaty: Zostaje"], ["Dziś: 1 opłata", "Opłaty: Zostaje (zaległa)"],
    ]);
  });

  it("wait for the end of the quiet hours, can be turned off, and end with the membership", async () => {
    await add("Czynsz", jan.id);
    await saveSettings(jan.id, { ...everything, on: ["bill"], quiet: { from: "17:00", to: "08:00" } });
    const { send, sent } = recorder();
    await run(at("20:00", addDays(day, -1)), [jan], send);
    expect(sent).toEqual([]);
    await run(at("08:00"), [jan], send);
    expect(sent.map(({ message }) => message.title)).toEqual(["Dziś termin opłaty"]);
    const later = async () => { await run(at("18:00", addDays(day, -1)), [ola, jan], send); return sent.splice(0).map(({ userId }) => userId); };
    sent.splice(0);
    // Ola is not the payer until Jan leaves; then the bill is everyone's.
    await saveSettings(jan.id, { ...everything, on: [] });
    expect(await later()).toEqual([]);
    await authDb.delete(member).where(and(eq(member.organizationId, home), eq(member.userId, jan.id)));
    await saveSettings(jan.id, { ...everything, on: ["bill"] });
    expect(await later()).toEqual([ola.id]);
  });
});

describe("one person's reminders", () => {
  let ola: Person;
  beforeEach(async () => {
    ola = await account("Ola");
    await turnOn(ola);
    await saveSettings(ola.id, everything);
  }, 30_000);

  it("follow the task: done, moved, deleted, turned off", async () => {
    const done = await addTask(ola.id, personal({ title: "Zrobione" }));
    const moved = await addTask(ola.id, personal({ title: "Przełożone" }));
    const deleted = await addTask(ola.id, personal({ title: "Usunięte" }));
    await addTask(ola.id, personal({ title: "Bez przypomnienia", reminder: -1 }));
    await addTask(ola.id, personal({ title: "Godzinę wcześniej", reminder: 60 }));
    await setTaskStatus(ola.id, { id: done, status: "DONE" });
    await updateTask(ola.id, edit(moved, { title: "Przełożone", plannedTime: "17:00" }));
    await deleteTask(ola.id, { id: deleted });
    const { send, sent } = recorder();
    for (const time of ["14:00", "15:00", "15:30", "17:00", "17:10"]) await run(at(time), [ola], send);
    expect(sent.map(({ message, now }) => [timeInWarsaw(now), message.title])).toEqual([["14:00", "Godzinę wcześniej"], ["17:00", "Przełożone"]]);
  });

  it("completing it just before the sending stops it", async () => {
    const [first, second] = [await addTask(ola.id, personal({ title: "A" })), await addTask(ola.id, personal({ title: "B" }))];
    const { send, sent } = recorder();
    // While one is being sent, both get done; the other was already waiting in the queue.
    await run(at("15:00"), [ola], async (target, sending) => {
      for (const id of [first, second]) await setTaskStatus(ola.id, { id, status: "DONE" });
      return send(target, sending);
    });
    expect(sent).toHaveLength(1);
    expect((await deliveries(ola.id)).map(({ status }) => status).sort()).toEqual(["dropped", "sent"]);
  });

  it("late ones come for an hour, not after; what was set for the past does not come at all", async () => {
    await addTask(ola.id, personal());
    const { send, sent } = recorder();
    await run(at("16:01"), [ola], send);
    expect(sent).toEqual([]);
    await run(at("16:00"), [ola], send);
    expect(sent).toHaveLength(1);

    // Written down after its own time.
    const now = new Date();
    await addTask(ola.id, personal({ title: "Już po", plannedFor: todayInWarsaw(new Date(now.getTime() - 120_000)), plannedTime: timeInWarsaw(new Date(now.getTime() - 120_000)) }));
    await run(now, [ola], send);
    expect(sent.filter(({ message }) => message.title === "Już po")).toEqual([]);
  });

  it("go with a repeating task to its next times", async () => {
    const id = await addTask(ola.id, personal({ reminder: 30, repeat: { mode: "calendar", rule: { frequency: "daily", interval: 1, weekdays: null, monthlyMode: null, until: null, count: null } } }));
    const { send, sent } = recorder();
    await run(at("14:30"), [ola], send);
    await setTaskStatus(ola.id, { id, status: "DONE" });
    const next = addDays(day, 1);
    await run(at("14:30", next), [ola], send);
    const [open] = await asUser(ola.id, (tx) => tx.select({ id: tasks.id }).from(tasks).where(eq(tasks.status, "TODO")));
    await skipTask(ola.id, { id: open.id });
    await run(at("14:30", addDays(day, 2)), [ola], send);
    expect(sent.map(({ message }) => message.task?.day)).toEqual([day, next, addDays(day, 2)]);
  });

  it("go with a repeating event, with its changed and deleted dates", async () => {
    const repeat = { frequency: "daily" as const, interval: 1 };
    const fields = { title: "Joga", startTime: "18:00", endTime: null, visibility: "private" as const, repeat };
    const { id } = await createCalendarEvent(ola.id, undefined, { ...fields, day, reminder: 0 });
    const [second, third, fourth] = [1, 2, 3].map((days) => addDays(day, days));
    await updateCalendarEvent(ola.id, { ...fields, id, occurrence: second, scope: "only", day: second, startTime: "20:00", title: "Joga u Ewy" });
    await deleteCalendarEvent(ola.id, { id, occurrence: third, scope: "only" });
    await expect(updateCalendarEvent(ola.id, { ...fields, id, occurrence: fourth, scope: "only", day: fourth, reminder: 30 })).rejects.toThrow("Przypomnienie zmienisz");
    await updateCalendarEvent(ola.id, { ...fields, id, occurrence: fourth, scope: "following", day: fourth, reminder: 30 });
    const { send, sent } = recorder();
    for (const on of [day, second, third, fourth]) for (const time of ["17:30", "18:00", "20:00"]) await run(at(time, on), [ola], send);
    expect(sent.map(({ message, now }) => [todayInWarsaw(now), timeInWarsaw(now), message.title])).toEqual([
      [day, "18:00", "Joga"], [second, "20:00", "Joga u Ewy"], [fourth, "17:30", "Joga"],
    ]);
    expect(sent[1].message.path).toBe(`/kalendarz?panel=${second}&wydarzenie=${id}&wystapienie=${second}`);
  });

  it("quiet hours hold everything but reminders a person set the time of", async () => {
    await addTask(ola.id, personal({ title: "Nocne leki", plannedTime: "23:30" }));
    await addTask(ola.id, personal({ title: "Bez godziny", plannedTime: null, plannedFor: addDays(day, 1) }));
    await saveSettings(ola.id, { ...everything, digestTime: "05:00", quiet: { from: "22:00", to: "07:00" } });
    const { send, sent } = recorder();
    await run(at("23:30"), [ola], send);
    const morning = addDays(day, 1);
    for (const time of ["05:00", "06:59", "07:00", "07:30"]) await run(at(time, morning), [ola], send);
    expect(sent.map(({ message, now, urgent }) => [timeInWarsaw(now), message.title, urgent])).toEqual([
      ["23:30", "Nocne leki", true], ["07:00", "Dziś: 1 zadanie, 1 zaległe", false],
    ]);
  });

  it("turned off kinds do not come, and „Ukryj treść” says nothing", async () => {
    const id = await addTask(ola.id, personal());
    await saveSettings(ola.id, { ...everything, on: ["event"] });
    const { send, sent } = recorder();
    await run(at("15:00"), [ola], send);
    expect(sent).toEqual([]);
    await saveSettings(ola.id, { ...everything, hideContent: true });
    await run(at("15:01"), [ola], send);
    expect(sent.map(({ message }) => message)).toEqual([{ title: "Life OS", body: "Masz przypomnienie.", path: `/zadania?zadanie=${id}` }]);
  });

  it("„Zrobione” completes once, and leaves a task that has moved on alone", async () => {
    const id = await addTask(ola.id, personal({ repeat: { mode: "completion", frequency: "daily", interval: 3 } }));
    const jan = await account("Jan");
    expect(await completeFromNotification(jan.id, id, day)).toBe("gone");
    expect(await completeFromNotification(ola.id, id, addDays(day, 1))).toBe("changed");
    expect(await completeFromNotification(ola.id, id, day)).toBe("done");
    expect(await completeFromNotification(ola.id, id, day)).toBe("done");
    const rows = await asUser(ola.id, (tx) => tx.select({ status: tasks.status }).from(tasks));
    expect(rows.map(({ status }) => status).sort()).toEqual(["DONE", "TODO"]);
  });
});

describe("the queue", () => {
  let ola: Person;
  beforeEach(async () => {
    ola = await account("Ola");
    await saveSettings(ola.id, { ...everything, on: ["task"] });
  }, 30_000);
  const second = async () => turnOn({ ...ola, ...await signIn(ola.email, ola.password) });
  const later = (ms: number) => new Date(at("15:00").getTime() + ms);

  it("a crash in the middle of sending repeats only what was cut off, under the same tag", async () => {
    const [one, two] = [await turnOn(ola), await second()];
    await addTask(ola.id, personal());
    const { send, sent } = recorder();
    let count = 0;
    // The process dies after the push service took the second message and before that was written down.
    const crash = run(later(0), [ola], async (target, sending) => {
      count += 1;
      await send(target, sending);
      if (count === 2) throw new Error("crash");
      return { outcome: "sent" };
    }, { log: () => {} });
    await crash;
    expect(sent.map(({ endpoint }) => endpoint).sort()).toEqual([one.endpoint, two.endpoint].sort());
    await run(later(leaseMs - 1000), [ola], send);
    expect(sent).toHaveLength(2);
    await run(later(leaseMs), [ola], send);
    await run(later(leaseMs + 60_000), [ola], send);
    expect(sent).toHaveLength(3);
    expect(sent[2]).toMatchObject({ endpoint: sent[1].endpoint, key: sent[1].key });
  });

  it("two processes at once send everything once", async () => {
    await turnOn(ola);
    await second();
    for (const title of ["A", "B", "C", "D"]) await addTask(ola.id, personal({ title }));
    const { send, sent } = recorder(async () => {
      await new Promise((resolve) => { setTimeout(resolve, 5); });
      return { outcome: "sent" };
    });
    await Promise.all([1, 2, 3].map(() => run(later(0), [ola], send)));
    expect(sent).toHaveLength(8);
    expect(new Set(sent.map(({ endpoint, key }) => `${endpoint} ${key}`)).size).toBe(8);
  });

  it("a failing push service is asked again with growing pauses, as long as it makes sense", async () => {
    await turnOn(ola);
    await addTask(ola.id, personal());
    const tries: number[] = [];
    const send = async (_: Target, { now }: Sending): Promise<SendResult> => {
      tries.push((now.getTime() - at("15:00").getTime()) / 1000);
      return { outcome: "retry", status: 503, afterMs: tries.length === 1 ? 90_000 : null };
    };
    for (let seconds = 0; seconds <= 3700; seconds += 30) await run(later(seconds * 1000), [ola], send, { log: () => {} });
    // Retry-After (90 s) first, then 1, 2, 5 and 15 minutes; nothing after an hour.
    expect(tries).toEqual([0, 90, 150, 270, 570, 1470, 2370, 3270]);
    expect((await deliveries(ola.id)).map(({ status }) => status)).toEqual(["pending"]);
    await run(later(2 * 3600_000), [ola], send);
    expect((await deliveries(ola.id)).map(({ status }) => status)).toEqual(["dropped"]);
  }, 60_000);

  it("a browser that unsubscribed is forgotten, the other one still gets its copy", async () => {
    const [one, two] = [await turnOn(ola), await second()];
    await addTask(ola.id, personal());
    const { send, sent } = recorder(({ endpoint }) => endpoint === one.endpoint ? { outcome: "gone" } : { outcome: "sent" });
    await run(later(0), [ola], send);
    expect(sent).toHaveLength(2);
    const left = await asUser(ola.id, (tx) => tx.select({ endpoint: pushSubscriptions.endpoint }).from(pushSubscriptions));
    expect(left).toEqual([{ endpoint: two.endpoint }]);
  });

  it("stops between messages when the server is closing, and the next start goes on", async () => {
    await turnOn(ola);
    for (const title of ["A", "B", "C"]) await addTask(ola.id, personal({ title }));
    const { send, sent } = recorder();
    await run(later(0), [ola], send, { stopped: () => sent.length > 0 });
    expect(sent).toHaveLength(1);
    await run(later(5000), [ola], send);
    expect(sent.map(({ message }) => message.title).sort()).toEqual(["A", "B", "C"]);
  });

  it("one broken source does not stop the others, and the log has no content", async () => {
    await turnOn(ola);
    await addTask(ola.id, personal({ title: "Tajne leki" }));
    const { taskReminders } = await import("../../src/modules/notifications/sources/tasks");
    const lines: string[] = [];
    const { send, sent } = recorder(() => ({ outcome: "retry", status: 500, afterMs: null }));
    await run(later(0), [ola], send, {
      log: (line) => { lines.push(line); },
      sources: [{ kind: "zepsute", timed: true, find: async () => { throw new Error("select 'Tajne leki'"); } }, taskReminders],
    });
    expect(sent).toHaveLength(1);
    expect(lines).toHaveLength(2);
    expect(lines.join("\n")).not.toMatch(/Tajne|googleapis|@/);
  });

  it("its rows are the person's own, and young ones cannot be deleted", async () => {
    await turnOn(ola);
    await addTask(ola.id, personal());
    await run(later(0), [ola], recorder().send);
    const jan = await account("Jan");
    expect((await asUser(jan.id, (tx) => tx.select().from(pushDeliveries)))).toEqual([]);
    const deleted = await asUser(ola.id, (tx) => tx.delete(pushDeliveries).where(eq(pushDeliveries.userId, ola.id)));
    expect(deleted.rowCount).toBe(0);
  });
});

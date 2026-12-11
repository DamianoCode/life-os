import "dotenv/config";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { appPool, asUser } from "../../src/db/database";
import { auth, authDb } from "../../src/lib/auth";
import { requiredEnv } from "../../src/lib/env";
import {
  CalendarEventAccessError, CalendarEventConflictError, CalendarEventInputError, createCalendarEvent, deleteCalendarEvent, getCalendarEvent,
  listEventCalendarItems, updateCalendarEvent,
} from "../../src/modules/calendar/events";
import { listCalendarItems } from "../../src/modules/calendar/service";

async function account(name: string) {
  const email = `${randomUUID()}@example.test`;
  const { headers, response } = await auth.api.signUpEmail({
    body: { name, email, password: randomUUID() }, returnHeaders: true,
  });
  const cookie = headers.getSetCookie().map((entry) => entry.split(";")[0]).join("; ");
  return { id: response.user.id, email, headers: new Headers({ cookie }) };
}

const inspection = new Pool({ connectionString: requiredEnv("MIGRATION_DATABASE_URL"), max: 1 });

/** Tuesdays from 2027-03-02 (a Tuesday), 09:00–10:00. */
const weekly = {
  day: "2027-03-02", title: "Basen", startTime: "09:00", endTime: "10:00", location: "Pływalnia",
  repeat: { frequency: "weekly" as const, interval: 1, weekdays: [2] },
};
const march = { from: "2027-03-01", to: "2027-03-31" };
const edit = (id: string, occurrence: string, scope: "only" | "following" | "all", overrides: Record<string, unknown> = {}) => ({
  ...weekly, day: occurrence, id, occurrence, scope, visibility: "shared" as const, ...overrides,
});

async function shown(userId: string, householdId: string | undefined, from = march.from, to = march.to) {
  return (await listEventCalendarItems(userId, householdId, from, to)).map(({ date, title, time, occurrence }) => [date, title, time, occurrence]);
}

/** The household's series as stored, read by a member (the tables force RLS, also for their owner role). */
async function seriesRows(userId: string, householdId: string) {
  const { rows } = await asUser(userId, (tx) => tx.execute<{ day: string; repeat_until: string | null; repeat_count: number | null; title: string }>(sql`
    select to_char(day, 'YYYY-MM-DD') as day, to_char(repeat_until, 'YYYY-MM-DD') as repeat_until, repeat_count, title
    from public.calendar_events where household_id = ${householdId} order by day
  `));
  return rows;
}

describe("repeating calendar events", () => {
  let owner: Awaited<ReturnType<typeof account>>;
  let member: Awaited<ReturnType<typeof account>>;
  let stranger: Awaited<ReturnType<typeof account>>;

  /** A fresh household per test, so ranges and series never mix between tests. */
  async function household() {
    const home = await auth.api.createOrganization({ headers: owner.headers, body: { name: "Dom z basenem", slug: randomUUID() } });
    if (!home) throw new Error("Missing test household");
    await auth.api.addMember({ body: { organizationId: home.id, userId: member.id, role: "member" } });
    return home.id;
  }

  beforeAll(async () => {
    [owner, member, stranger] = await Promise.all([account("Właściciel"), account("Domownik"), account("Obca osoba")]);
  }, 30_000);

  afterAll(async () => {
    await Promise.all([appPool.end(), authDb.$client.end(), inspection.end()]);
  });

  it("expands a series only within the range and opens single occurrences", async () => {
    const home = await household();
    const { id } = await createCalendarEvent(owner.id, home, { ...weekly, repeat: { ...weekly.repeat, count: 6 } });
    await expect(shown(member.id, home)).resolves.toEqual([
      ["2027-03-02", "Basen", "09:00", "2027-03-02"], ["2027-03-09", "Basen", "09:00", "2027-03-09"],
      ["2027-03-16", "Basen", "09:00", "2027-03-16"], ["2027-03-23", "Basen", "09:00", "2027-03-23"],
      ["2027-03-30", "Basen", "09:00", "2027-03-30"],
    ]);
    await expect(shown(member.id, home, "2027-04-01", "2027-04-30")).resolves.toEqual([["2027-04-06", "Basen", "09:00", "2027-04-06"]]);
    await expect(shown(member.id, home, "2027-04-07", "2027-05-18")).resolves.toEqual([]);
    const [first] = await listEventCalendarItems(owner.id, home, "2027-03-09", "2027-03-09");
    expect(first.href).toBe(`/kalendarz?dom=${home}&panel=2027-03-09&wydarzenie=${id}&wystapienie=2027-03-09`);
    await expect(getCalendarEvent(member.id, id, "2027-03-09")).resolves.toMatchObject({
      day: "2027-03-02", rule: { frequency: "weekly", weekdays: [2], count: 6 },
      occurrence: { day: "2027-03-09", occurrence: "2027-03-09", changed: false }, exceptionCount: 0,
    });
    await expect(getCalendarEvent(member.id, id, "2027-03-10")).resolves.toBeNull();
    await expect(getCalendarEvent(member.id, id, "2027-04-13")).resolves.toBeNull();
    // The Pulpit's "Najbliższe 7 dni" reads the same snapshot.
    await expect(listCalendarItems(member.id, home, "2027-03-08", "2027-03-14", ["event"])).resolves.toMatchObject({
      items: [{ id, date: "2027-03-09", occurrence: "2027-03-09" }],
    });
  });

  it("changes or deletes only one occurrence, and moves one into another range", async () => {
    const home = await household();
    const { id } = await createCalendarEvent(owner.id, home, weekly);
    await updateCalendarEvent(member.id, edit(id, "2027-03-09", "only", { day: "2027-03-09", title: "Basen z Olą", startTime: "11:00", endTime: null }));
    await deleteCalendarEvent(member.id, { id, occurrence: "2027-03-16", scope: "only" });
    await updateCalendarEvent(owner.id, edit(id, "2027-03-30", "only", { day: "2027-04-01" }));
    await expect(shown(owner.id, home)).resolves.toEqual([
      ["2027-03-02", "Basen", "09:00", "2027-03-02"], ["2027-03-09", "Basen z Olą", "11:00", "2027-03-09"],
      ["2027-03-23", "Basen", "09:00", "2027-03-23"],
    ]);
    await expect(shown(owner.id, home, "2027-04-01", "2027-04-07")).resolves.toEqual([
      ["2027-04-01", "Basen", "09:00", "2027-03-30"], ["2027-04-06", "Basen", "09:00", "2027-04-06"],
    ]);
    await expect(getCalendarEvent(owner.id, id, "2027-03-16")).resolves.toBeNull();
    await expect(getCalendarEvent(owner.id, id, "2027-03-30")).resolves.toMatchObject({ occurrence: { day: "2027-04-01", changed: true }, exceptionCount: 3 });
    // Back to the series' own values: the exception goes away.
    await updateCalendarEvent(owner.id, edit(id, "2027-03-30", "only", { day: "2027-03-30" }));
    await expect(getCalendarEvent(owner.id, id, "2027-03-30")).resolves.toMatchObject({ occurrence: { changed: false }, exceptionCount: 2 });
    // One occurrence cannot change the rule or the visibility.
    await expect(updateCalendarEvent(owner.id, edit(id, "2027-03-23", "only", { repeat: { ...weekly.repeat, interval: 2 } })))
      .rejects.toBeInstanceOf(CalendarEventInputError);
    await expect(updateCalendarEvent(owner.id, edit(id, "2027-03-23", "following", { visibility: "private" })))
      .rejects.toThrow("Widoczność zmienisz tylko dla wszystkich wydarzeń serii.");
    await expect(deleteCalendarEvent(owner.id, { id, occurrence: "2027-03-16", scope: "only" })).rejects.toBeInstanceOf(CalendarEventAccessError);
  });

  it("splits a series for 'to i następne' on a middle, the first and the last occurrence", async () => {
    const home = await household();
    const { id } = await createCalendarEvent(owner.id, home, { ...weekly, repeat: { ...weekly.repeat, count: 5 } });
    await deleteCalendarEvent(owner.id, { id, occurrence: "2027-03-23", scope: "only" });
    await updateCalendarEvent(member.id, edit(id, "2027-03-16", "following", {
      title: "Basen rano", startTime: "07:00", endTime: "08:00", repeat: { ...weekly.repeat, count: 5 },
    }));
    await expect(seriesRows(owner.id, home)).resolves.toEqual([
      { day: "2027-03-02", repeat_until: "2027-03-15", repeat_count: null, title: "Basen" },
      { day: "2027-03-16", repeat_until: null, repeat_count: 3, title: "Basen rano" },
    ]);
    // The cancelled 23rd stays cancelled in the new series; five occurrences in total, as before.
    await expect(shown(owner.id, home, "2027-03-01", "2027-04-11")).resolves.toEqual([
      ["2027-03-02", "Basen", "09:00", "2027-03-02"], ["2027-03-09", "Basen", "09:00", "2027-03-09"],
      ["2027-03-16", "Basen rano", "07:00", "2027-03-16"], ["2027-03-30", "Basen rano", "07:00", "2027-03-30"],
    ]);

    const [, next] = await listEventCalendarItems(owner.id, home, "2027-03-16", "2027-03-30");
    const tailId = next.id;
    // The last occurrence: the series keeps the earlier ones, the new one has a single occurrence.
    await updateCalendarEvent(owner.id, edit(tailId, "2027-03-30", "following", {
      day: "2027-03-30", title: "Ostatni basen", repeat: { ...weekly.repeat, count: 3 },
    }));
    await expect(shown(owner.id, home, "2027-03-15", "2027-04-25")).resolves.toEqual([
      ["2027-03-16", "Basen rano", "07:00", "2027-03-16"], ["2027-03-30", "Ostatni basen", "09:00", "2027-03-30"],
    ]);
    // The first occurrence means the whole series.
    await updateCalendarEvent(owner.id, edit(id, "2027-03-02", "following", { title: "Cała seria", repeat: { ...weekly.repeat, until: "2027-03-15" } }));
    await expect(seriesRows(owner.id, home)).resolves.toHaveLength(3);
    await expect(shown(owner.id, home, "2027-03-01", "2027-03-14")).resolves.toEqual([
      ["2027-03-02", "Cała seria", "09:00", "2027-03-02"], ["2027-03-09", "Cała seria", "09:00", "2027-03-09"],
    ]);

    // Deleting "to i następne" ends the series the day before; from the first occurrence it deletes it.
    await deleteCalendarEvent(owner.id, { id, occurrence: "2027-03-09", scope: "following" });
    await expect(shown(owner.id, home, "2027-03-01", "2027-03-14")).resolves.toEqual([["2027-03-02", "Cała seria", "09:00", "2027-03-02"]]);
    await deleteCalendarEvent(owner.id, { id, occurrence: "2027-03-02", scope: "following" });
    await expect(getCalendarEvent(owner.id, id)).resolves.toBeNull();
  });

  it("asks before 'Wszystkie' drops changed occurrences that no longer fit, then drops them", async () => {
    const home = await household();
    const { id } = await createCalendarEvent(owner.id, home, weekly);
    await updateCalendarEvent(owner.id, edit(id, "2027-03-09", "only", { title: "Zmieniony" }));
    await deleteCalendarEvent(owner.id, { id, occurrence: "2027-03-16", scope: "only" });
    const everyOther = { ...weekly.repeat, interval: 2 };
    await expect(updateCalendarEvent(owner.id, edit(id, "2027-03-23", "all", { repeat: everyOther })))
      .resolves.toEqual({ status: "confirm", dropped: 1, restored: 0, token: "z2027-03-09" });
    await expect(getCalendarEvent(owner.id, id)).resolves.toMatchObject({ rule: { interval: 1 }, exceptionCount: 2 });
    // A confirmation given for other dates asks again.
    await expect(updateCalendarEvent(owner.id, edit(id, "2027-03-23", "all", { repeat: everyOther, confirmDrop: "z2027-03-16" })))
      .resolves.toMatchObject({ status: "confirm" });
    await expect(updateCalendarEvent(owner.id, edit(id, "2027-03-23", "all", { repeat: everyOther, title: "Co dwa tygodnie", confirmDrop: "z2027-03-09" })))
      .resolves.toEqual({ status: "saved", day: "2027-03-23", dropped: 1, restored: 0 });
    // The 9th no longer exists; the cancelled 16th still is cancelled; a changed title follows only where it was kept.
    await expect(shown(owner.id, home)).resolves.toEqual([
      ["2027-03-02", "Co dwa tygodnie", "09:00", "2027-03-02"], ["2027-03-30", "Co dwa tygodnie", "09:00", "2027-03-30"],
    ]);
    // Moving the opened occurrence by a week moves the whole series by a week, and the cancelled 16th moves along.
    await expect(updateCalendarEvent(owner.id, edit(id, "2027-03-30", "all", { day: "2027-04-06", repeat: everyOther, title: "Co dwa tygodnie" })))
      .resolves.toEqual({ status: "saved", day: "2027-04-06", dropped: 0, restored: 0 });
    await expect(getCalendarEvent(owner.id, id)).resolves.toMatchObject({ day: "2027-03-09", exceptionCount: 1 });
    await expect(shown(owner.id, home)).resolves.toEqual([["2027-03-09", "Co dwa tygodnie", "09:00", "2027-03-09"]]);
    // A rule that would not start on its own day is a field error.
    await expect(updateCalendarEvent(owner.id, edit(id, "2027-03-09", "all", { day: "2027-03-09", repeat: { ...everyOther, weekdays: [1] } })))
      .rejects.toMatchObject({ field: "repeatWeekdays" });
  });

  it("keeps exceptions of a private series away from other members, also at the SQL boundary", async () => {
    const home = await household();
    const { id } = await createCalendarEvent(owner.id, home, { ...weekly, visibility: "private" });
    await updateCalendarEvent(owner.id, edit(id, "2027-03-09", "only", { visibility: "private", title: "Tajny basen" }));
    const exceptions = sql`select count(*)::int as count from public.calendar_event_exceptions where event_id = ${id}`;
    await expect(asUser(owner.id, (tx) => tx.execute(exceptions))).resolves.toMatchObject({ rows: [{ count: 1 }] });
    for (const viewer of [member, stranger]) {
      await expect(shown(viewer.id, home)).resolves.toEqual([]);
      await expect(getCalendarEvent(viewer.id, id, "2027-03-09")).resolves.toBeNull();
      await expect(asUser(viewer.id, (tx) => tx.execute(exceptions))).resolves.toMatchObject({ rows: [{ count: 0 }] });
      await expect(asUser(viewer.id, (tx) => tx.execute(sql`
        insert into public.calendar_event_exceptions (event_id, occurrence_day, cancelled) values (${id}, '2027-03-16', true)
      `))).rejects.toMatchObject({ cause: { code: "42501" } });
      await expect(asUser(viewer.id, (tx) => tx.execute(sql`
        update public.calendar_event_exceptions set title = 'Cudzy' where event_id = ${id}
      `))).resolves.toMatchObject({ rowCount: 0 });
      await expect(updateCalendarEvent(viewer.id, edit(id, "2027-03-16", "only", { visibility: "private" })))
        .rejects.toBeInstanceOf(CalendarEventAccessError);
      await expect(deleteCalendarEvent(viewer.id, { id, occurrence: "2027-03-16", scope: "only" }))
        .rejects.toBeInstanceOf(CalendarEventAccessError);
    }
    // Shared series: members see and change exceptions, strangers do not.
    const shared = await createCalendarEvent(owner.id, home, weekly);
    await deleteCalendarEvent(member.id, { id: shared.id, occurrence: "2027-03-09", scope: "only" });
    const sharedExceptions = sql`select count(*)::int as count from public.calendar_event_exceptions where event_id = ${shared.id}`;
    await expect(asUser(owner.id, (tx) => tx.execute(sharedExceptions))).resolves.toMatchObject({ rows: [{ count: 1 }] });
    await expect(asUser(stranger.id, (tx) => tx.execute(sharedExceptions))).resolves.toMatchObject({ rows: [{ count: 0 }] });

    // Deleting a series takes its exceptions with it (the cascade is not stopped by the exceptions' RLS).
    await deleteCalendarEvent(owner.id, id);
    await deleteCalendarEvent(member.id, shared.id);
    const { rows } = await inspection.query(`select confdeltype from pg_constraint
      where conrelid = 'public.calendar_event_exceptions'::regclass and contype = 'f'`);
    expect(rows).toEqual([{ confdeltype: "c" }]);
  });

  it("rejects broken rules in the database", async () => {
    const home = await household();
    // A rule also needs its end day (0028), or that CHECK, first by name, would answer instead of the one tested.
    const insert = (columns: string) => {
      const [names, values] = columns.split("=");
      const [withEnd, endValue] = names.includes("repeat_frequency") && !names.includes("repeat_end_day")
        ? [`${names}, repeat_end_day`, `${values}, '2100-12-31'`] : [names, values];
      return asUser(owner.id, (tx) => tx.execute(sql.raw(`
        insert into public.calendar_events (household_id, owner_user_id, visibility, day, title, ${withEnd})
        values ('${home}', '${owner.id}', 'shared', '2027-03-02', 'Zła reguła', ${endValue})
      `)));
    };
    for (const [columns, constraint] of [
      ["repeat_frequency=('weekly')", "calendar_event_repeat_weekdays"],
      ["repeat_weekdays=(1)", "calendar_event_repeat_weekdays"],
      ["repeat_frequency, repeat_weekdays='weekly', 1", "calendar_event_repeat_weekdays"],
      ["repeat_frequency, repeat_monthly='monthly', 'last_weekday'", "calendar_event_repeat_monthly"],
      ["repeat_frequency, repeat_interval='daily', 100", "calendar_event_repeat_interval"],
      ["repeat_frequency, repeat_until, repeat_count='daily', '2027-04-01', 3", "calendar_event_repeat_end"],
      ["repeat_frequency, repeat_until='daily', '2027-03-01'", "calendar_event_repeat_until"],
      ["repeat_frequency, repeat_count='daily', 1000", "calendar_event_repeat_count"],
      ["repeat_frequency, repeat_end_day='daily', null", "calendar_event_repeat_end_day"],
      ["repeat_frequency, repeat_end_day='daily', '2027-03-01'", "calendar_event_repeat_end_day"],
      ["repeat_end_day=('2027-03-05')", "calendar_event_repeat_end_day"],
    ] as const) {
      await expect(insert(columns), columns).rejects.toMatchObject({ cause: { code: "23514", constraint } });
    }
  });

  it("refuses a form opened on an older revision: a split never comes back as duplicates", async () => {
    const home = await household();
    const daily = { day: "2027-01-05", title: "Leki", repeat: { frequency: "daily" as const, interval: 1, count: 6 } };
    const { id } = await createCalendarEvent(owner.id, home, daily);
    const seen = (await getCalendarEvent(owner.id, id))!.revision;
    const form = (occurrence: string, overrides: Record<string, unknown> = {}) => ({
      ...daily, id, occurrence, day: occurrence, scope: "following" as const, visibility: "shared" as const, revision: seen, ...overrides,
    });

    // A third transaction holds the series; A's save must wait for it (the lock is what orders the two saves).
    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    let locked!: () => void;
    const lockTaken = new Promise<void>((resolve) => { locked = resolve; });
    const holder = asUser(owner.id, async (tx) => {
      await tx.execute(sql`select id from public.calendar_events where id = ${id} for update`);
      locked();
      await held;
    });
    await lockTaken;
    const first = updateCalendarEvent(member.id, form("2027-01-09", { title: "Leki wieczorem" }));
    try {
      // A row lock waited for shows as an ungranted lock on the holder's transaction (pg_locks is visible to all roles).
      await expect.poll(async () => (await inspection.query(
        "select count(*)::int as waiting from pg_locks where not granted and locktype in ('transactionid', 'tuple')",
      )).rows[0].waiting, { timeout: 5000 }).toBeGreaterThan(0);
    } finally {
      release();
      await holder;
    }
    await expect(first).resolves.toMatchObject({ status: "saved", day: "2027-01-09" });

    // B opened the same revision and saves "to i następne" from the 7th with the old COUNT=6.
    await expect(updateCalendarEvent(owner.id, form("2027-01-07", { title: "Leki rano" })))
      .rejects.toBeInstanceOf(CalendarEventConflictError);
    await expect(deleteCalendarEvent(owner.id, { id, occurrence: "2027-01-07", scope: "only", revision: seen }))
      .rejects.toThrow("Seria zmieniła się w międzyczasie.");
    const january = (await listEventCalendarItems(owner.id, home, "2027-01-01", "2027-01-31")).map(({ date }) => date);
    expect(january).toEqual(["2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08", "2027-01-09", "2027-01-10"]);

    // A confirmation is tied to the revision too: a save in between makes the confirmed form stale.
    const fresh = (await getCalendarEvent(owner.id, id))!;
    await updateCalendarEvent(owner.id, form("2027-01-06", { scope: "only", title: "Inna godzina", startTime: "07:00", revision: fresh.revision, repeat: fresh.rule }));
    const asking = await updateCalendarEvent(owner.id, form("2027-01-05", {
      scope: "all", revision: fresh.revision + 1, repeat: { frequency: "daily", interval: 2, until: "2027-01-08" },
    }));
    expect(asking).toMatchObject({ status: "confirm", dropped: 1, token: "z2027-01-06" });
    await deleteCalendarEvent(member.id, { id, occurrence: "2027-01-07", scope: "only", revision: fresh.revision + 1 });
    await expect(updateCalendarEvent(owner.id, form("2027-01-05", {
      scope: "all", revision: fresh.revision + 1, repeat: { frequency: "daily", interval: 2, until: "2027-01-08" },
      confirmDrop: asking.status === "confirm" ? asking.token : "",
    }))).rejects.toBeInstanceOf(CalendarEventConflictError);
    await expect(getCalendarEvent(owner.id, id)).resolves.toMatchObject({ rule: { interval: 1, until: "2027-01-08" }, exceptionCount: 2 });
  }, 20_000);

  it("edits an already changed occurrence for all or following: only the edited fields reach the series", async () => {
    const home = await household();
    const { id } = await createCalendarEvent(owner.id, home, weekly);
    // The 9th is at 11:00 under its own title; the user opens it, changes only the title and saves for all.
    await updateCalendarEvent(owner.id, edit(id, "2027-03-09", "only", { title: "Wyjątek", startTime: "11:00", endTime: null }));
    await expect(updateCalendarEvent(owner.id, edit(id, "2027-03-09", "all", { title: "Nowy tytuł", startTime: "11:00", endTime: null })))
      .resolves.toMatchObject({ status: "saved", day: "2027-03-09", dropped: 0 });
    await expect(shown(owner.id, home, "2027-03-01", "2027-03-16")).resolves.toEqual([
      ["2027-03-02", "Nowy tytuł", "09:00", "2027-03-02"], ["2027-03-09", "Nowy tytuł", "09:00", "2027-03-09"],
      ["2027-03-16", "Nowy tytuł", "09:00", "2027-03-16"],
    ]);
    await expect(getCalendarEvent(owner.id, id)).resolves.toMatchObject({ exceptionCount: 0 });

    // A moved occurrence (rule date 23rd, shown on the 24th) moved one more day for "to i następne": the new series
    // starts on the 24th (its rule date + 1), and the service says where the opened occurrence is now.
    await updateCalendarEvent(owner.id, edit(id, "2027-03-23", "only", { day: "2027-03-24", title: "Przeniesiony" }));
    await expect(updateCalendarEvent(owner.id, edit(id, "2027-03-23", "following", {
      day: "2027-03-25", title: "Przeniesiony", location: "Nowa pływalnia", repeat: { ...weekly.repeat, weekdays: [3] },
    }))).resolves.toMatchObject({ status: "saved", day: "2027-03-24" });
    await expect(shown(owner.id, home, "2027-03-15", "2027-04-04")).resolves.toEqual([
      ["2027-03-16", "Nowy tytuł", "09:00", "2027-03-16"], ["2027-03-24", "Nowy tytuł", "09:00", "2027-03-24"],
      ["2027-03-31", "Nowy tytuł", "09:00", "2027-03-31"],
    ]);
    const [tail] = await listEventCalendarItems(owner.id, home, "2027-03-24", "2027-03-24");
    await expect(getCalendarEvent(owner.id, tail.id)).resolves.toMatchObject({ location: "Nowa pływalnia", day: "2027-03-24", exceptionCount: 0 });
  });

  it("returns a day field error when a moved series would start before 2000", async () => {
    const home = await household();
    const { id } = await createCalendarEvent(owner.id, home, { ...weekly, day: "2000-01-04", repeat: { ...weekly.repeat, count: 3 } });
    await expect(updateCalendarEvent(owner.id, edit(id, "2000-01-11", "all", { day: "2000-01-04", repeat: { ...weekly.repeat, count: 3 } })))
      .rejects.toMatchObject({ field: "day", message: "Data musi być w latach 2000–2100." });
  });

  it("cuts events past 1000 in calendar order and says so", async () => {
    const home = await household();
    for (let index = 0; index < 24; index += 1) {
      await createCalendarEvent(owner.id, home, { day: "2027-05-01", title: `Seria ${String(index).padStart(2, "0")}`, repeat: { frequency: "daily", interval: 1 } });
    }
    const { items, truncated } = await listCalendarItems(owner.id, home, "2027-05-01", "2027-06-11", ["event"]);
    expect(truncated).toBe(true);
    expect(items).toHaveLength(1000);
    expect(items[0]).toMatchObject({ date: "2027-05-01", title: "Seria 00" });
    expect(items[999]).toMatchObject({ date: "2027-06-11", title: "Seria 15" });
    await expect(listCalendarItems(owner.id, home, "2027-05-01", "2027-05-31", ["event"])).resolves.toMatchObject({ truncated: false });
  }, 30_000);

  it("rolls back 'to i następne' completely when the new series cannot be saved", async () => {
    const home = await household();
    const { id } = await createCalendarEvent(owner.id, home, weekly);
    await deleteCalendarEvent(owner.id, { id, occurrence: "2027-03-23", scope: "only" });
    const marker = `Awaria ${randomUUID()}`;
    const trigger = `fail_${randomUUID().replaceAll("-", "")}`;
    await inspection.query(`
      create function public.${trigger}() returns trigger language plpgsql as $$
      begin raise exception 'simulated failure'; end $$;
      create trigger ${trigger} before insert on public.calendar_events
        for each row when (new.title = '${marker}') execute function public.${trigger}();
    `);
    try {
      await expect(updateCalendarEvent(owner.id, edit(id, "2027-03-16", "following", { title: marker })))
        .rejects.toThrow();
    } finally {
      await inspection.query(`drop trigger ${trigger} on public.calendar_events; drop function public.${trigger}();`);
    }
    await expect(seriesRows(owner.id, home)).resolves.toEqual([{ day: "2027-03-02", repeat_until: null, repeat_count: null, title: "Basen" }]);
    await expect(getCalendarEvent(owner.id, id)).resolves.toMatchObject({ exceptionCount: 1 });
    await expect(shown(owner.id, home)).resolves.toHaveLength(4);
  });
});

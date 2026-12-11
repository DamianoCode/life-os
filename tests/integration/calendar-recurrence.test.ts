import "dotenv/config";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { appPool, asUser } from "../../src/db/database";
import { auth, authDb } from "../../src/lib/auth";
import { requiredEnv } from "../../src/lib/env";
import {
  CalendarEventAccessError, CalendarEventInputError, createCalendarEvent, deleteCalendarEvent, getCalendarEvent,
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
      .resolves.toEqual({ status: "confirm", drop: 1 });
    await expect(getCalendarEvent(owner.id, id)).resolves.toMatchObject({ rule: { interval: 1 }, exceptionCount: 2 });
    await expect(updateCalendarEvent(owner.id, edit(id, "2027-03-23", "all", { repeat: everyOther, title: "Co dwa tygodnie", confirmDrop: true })))
      .resolves.toEqual({ status: "saved", dropped: 1 });
    // The 9th no longer exists; the cancelled 16th still is cancelled; a changed title follows only where it was kept.
    await expect(shown(owner.id, home)).resolves.toEqual([
      ["2027-03-02", "Co dwa tygodnie", "09:00", "2027-03-02"], ["2027-03-30", "Co dwa tygodnie", "09:00", "2027-03-30"],
    ]);
    // Moving the opened occurrence by a week moves the whole series by a week.
    await updateCalendarEvent(owner.id, edit(id, "2027-03-30", "all", { day: "2027-04-06", repeat: everyOther, title: "Co dwa tygodnie", confirmDrop: true }));
    await expect(getCalendarEvent(owner.id, id)).resolves.toMatchObject({ day: "2027-03-09" });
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
    const insert = (columns: string) => asUser(owner.id, (tx) => tx.execute(sql.raw(`
      insert into public.calendar_events (household_id, owner_user_id, visibility, day, title, ${columns.split("=")[0]})
      values ('${home}', '${owner.id}', 'shared', '2027-03-02', 'Zła reguła', ${columns.split("=")[1]})
    `)));
    for (const [columns, constraint] of [
      ["repeat_frequency=('weekly')", "calendar_event_repeat_weekdays"],
      ["repeat_weekdays=(1)", "calendar_event_repeat_weekdays"],
      ["repeat_frequency, repeat_weekdays='weekly', 1", "calendar_event_repeat_weekdays"],
      ["repeat_frequency, repeat_monthly='monthly', 'last_weekday'", "calendar_event_repeat_monthly"],
      ["repeat_frequency, repeat_interval='daily', 100", "calendar_event_repeat_interval"],
      ["repeat_frequency, repeat_until, repeat_count='daily', '2027-04-01', 3", "calendar_event_repeat_end"],
      ["repeat_frequency, repeat_until='daily', '2027-03-01'", "calendar_event_repeat_until"],
      ["repeat_frequency, repeat_count='daily', 1000", "calendar_event_repeat_count"],
    ] as const) {
      await expect(insert(columns), columns).rejects.toMatchObject({ cause: { code: "23514", constraint } });
    }
  });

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

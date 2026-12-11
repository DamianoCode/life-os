import "dotenv/config";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { appPool, asUser } from "../../src/db/database";
import { auth, authDb } from "../../src/lib/auth";
import {
  CalendarEventAccessError, createCalendarEvent, deleteCalendarEvent, getCalendarEvent, listEventCalendarItems,
  updateCalendarEvent,
} from "../../src/modules/calendar/events";
import { listCalendarItems } from "../../src/modules/calendar/service";
import { addTask } from "../../src/modules/tasks/service";

async function account(name: string) {
  const email = `${randomUUID()}@example.test`;
  const { headers, response } = await auth.api.signUpEmail({
    body: { name, email, password: randomUUID() }, returnHeaders: true,
  });
  const cookie = headers.getSetCookie().map((entry) => entry.split(";")[0]).join("; ");
  return { id: response.user.id, email, headers: new Headers({ cookie }) };
}

async function createHousehold(owner: Awaited<ReturnType<typeof account>>) {
  const home = await auth.api.createOrganization({
    headers: owner.headers, body: { name: "Kalendarz domu", slug: randomUUID() },
  });
  if (!home) throw new Error("Missing test household");
  return home.id;
}

const day = "2026-03-29"; // Warsaw daylight saving transition. Event times remain local wall-clock values.
const input = { day, title: "Wizyta" };

describe("calendar event access", () => {
  let owner: Awaited<ReturnType<typeof account>>;
  let member: Awaited<ReturnType<typeof account>>;
  let former: Awaited<ReturnType<typeof account>>;
  let stranger: Awaited<ReturnType<typeof account>>;
  let home: string;
  let otherHome: string;

  beforeAll(async () => {
    [owner, member, former, stranger] = await Promise.all([
      account("Właściciel"), account("Domownik"), account("Były domownik"), account("Obca osoba"),
    ]);
    home = await createHousehold(owner);
    otherHome = await createHousehold(owner);
    for (const user of [member, former]) {
      await auth.api.addMember({ body: { organizationId: home, userId: user.id, role: "member" } });
    }
  }, 30_000);

  afterAll(async () => {
    await Promise.all([appPool.end(), authDb.$client.end()]);
  });

  it("allows the author and other active members to edit and delete shared events", async () => {
    const { id } = await createCalendarEvent(member.id, home, {
      ...input, startTime: "02:30", endTime: "03:30", location: "Gabinet", note: "Dokumenty",
    });
    await expect(getCalendarEvent(owner.id, id)).resolves.toMatchObject({
      id, householdId: home, ownerUserId: member.id, visibility: "shared",
      day, startTime: "02:30", endTime: "03:30", location: "Gabinet", note: "Dokumenty",
    });
    await expect(getCalendarEvent(stranger.id, id)).resolves.toBeNull();
    await expect(updateCalendarEvent(stranger.id, { ...input, id, visibility: "shared" }))
      .rejects.toBeInstanceOf(CalendarEventAccessError);
    await expect(deleteCalendarEvent(stranger.id, id)).rejects.toBeInstanceOf(CalendarEventAccessError);
    await updateCalendarEvent(owner.id, { ...input, id, visibility: "shared", title: "Przełożona" });
    await expect(getCalendarEvent(member.id, id)).resolves.toMatchObject({
      title: "Przełożona", ownerUserId: member.id, startTime: null, endTime: null, location: null, note: null,
    });
    await expect(updateCalendarEvent(owner.id, { ...input, id, visibility: "private" }))
      .rejects.toBeInstanceOf(CalendarEventAccessError);
    await deleteCalendarEvent(owner.id, id);
    await expect(getCalendarEvent(member.id, id)).resolves.toBeNull();

    const own = await createCalendarEvent(member.id, home, input);
    await updateCalendarEvent(member.id, { ...input, id: own.id, visibility: "shared", title: "Zmieniony tytuł" });
    await expect(getCalendarEvent(owner.id, own.id)).resolves.toMatchObject({ title: "Zmieniony tytuł" });
    await deleteCalendarEvent(member.id, own.id);
    await expect(getCalendarEvent(owner.id, own.id)).resolves.toBeNull();
  });

  it("lets only the author see or change a private household event, including at the SQL boundary", async () => {
    const { id } = await createCalendarEvent(owner.id, home, { ...input, visibility: "private" });
    const databaseQuery = sql`select current_user as role, exists (
      select 1 from public.calendar_events where id = ${id}
    ) as visible`;
    for (const viewer of [member, stranger]) {
      await expect(getCalendarEvent(viewer.id, id)).resolves.toBeNull();
      await expect(listEventCalendarItems(viewer.id, home, day, day)).resolves.toEqual([]);
      await expect(asUser(viewer.id, (tx) => tx.execute(databaseQuery)))
        .resolves.toMatchObject({ rows: [{ role: "life_app", visible: false }] });
      await expect(updateCalendarEvent(viewer.id, { ...input, id, visibility: "private" }))
        .rejects.toBeInstanceOf(CalendarEventAccessError);
      await expect(deleteCalendarEvent(viewer.id, id)).rejects.toBeInstanceOf(CalendarEventAccessError);
    }
    await expect(asUser(owner.id, (tx) => tx.execute(databaseQuery)))
      .resolves.toMatchObject({ rows: [{ role: "life_app", visible: true }] });
    await updateCalendarEvent(owner.id, { ...input, id, visibility: "shared" });
    await expect(getCalendarEvent(member.id, id)).resolves.toMatchObject({ visibility: "shared" });
    await updateCalendarEvent(owner.id, { ...input, id, visibility: "private" });
    await expect(getCalendarEvent(member.id, id)).resolves.toBeNull();
    await deleteCalendarEvent(owner.id, id);
  });

  it("supports personal events without a household and blocks publication without a household", async () => {
    const { id } = await createCalendarEvent(stranger.id, undefined, { ...input, startTime: "08:15" });
    await expect(getCalendarEvent(stranger.id, id)).resolves.toMatchObject({
      id, householdId: null, visibility: "private",
    });
    await expect(listEventCalendarItems(stranger.id, undefined, day, day)).resolves.toEqual([{
      kind: "event", id, date: day, title: input.title, private: true, time: "08:15", endTime: null, location: null, occurrence: null,
      href: `/kalendarz?panel=${day}&wydarzenie=${id}`,
    }]);
    await expect(updateCalendarEvent(stranger.id, { ...input, id, visibility: "shared" }))
      .rejects.toThrow("Wydarzenie wspólne wymaga gospodarstwa.");
    await expect(asUser(stranger.id, (tx) => tx.execute(sql`
      update public.calendar_events set visibility = 'shared' where id = ${id}
    `))).rejects.toMatchObject({ cause: { code: "42501" } });
    await deleteCalendarEvent(stranger.id, id);
  });

  it("revokes shared access on departure and preserves the former member's own private event", async () => {
    const shared = await createCalendarEvent(former.id, home, input);
    const personal = await createCalendarEvent(former.id, home, { ...input, visibility: "private" });
    await auth.api.removeMember({
      headers: owner.headers, body: { organizationId: home, memberIdOrEmail: former.email },
    });
    await expect(getCalendarEvent(former.id, shared.id)).resolves.toBeNull();
    await expect(deleteCalendarEvent(former.id, shared.id)).rejects.toBeInstanceOf(CalendarEventAccessError);
    await expect(listCalendarItems(former.id, home, day, day, ["event"])).resolves.toMatchObject({
      householdAccessible: false, items: [{ id: personal.id, private: true }],
    });
    await expect(listEventCalendarItems(former.id, undefined, day, day)).resolves.toMatchObject([{ id: personal.id }]);
    await updateCalendarEvent(former.id, { ...input, id: personal.id, visibility: "private", title: "Moje wydarzenie" });
    await expect(getCalendarEvent(former.id, personal.id)).resolves.toMatchObject({ title: "Moje wydarzenie" });
    await expect(updateCalendarEvent(former.id, { ...input, id: personal.id, visibility: "shared" }))
      .rejects.toBeInstanceOf(CalendarEventAccessError);
    await deleteCalendarEvent(former.id, personal.id);
    await deleteCalendarEvent(owner.id, shared.id);
  });

  it("rejects foreign household inserts, forged authorship, and changing the owner or household directly", async () => {
    for (const visibility of ["shared", "private"] as const) {
      await expect(createCalendarEvent(stranger.id, home, { ...input, visibility }))
        .rejects.toBeInstanceOf(CalendarEventAccessError);
      await expect(asUser(stranger.id, (tx) => tx.execute(sql`
        insert into public.calendar_events (household_id, owner_user_id, visibility, day, title)
        values (${home}, ${stranger.id}, ${visibility}, ${day}, 'Obcy dom')
      `))).rejects.toMatchObject({ cause: { code: "42501" } });
    }
    await expect(asUser(member.id, (tx) => tx.execute(sql`
      insert into public.calendar_events (household_id, owner_user_id, visibility, day, title)
      values (${home}, ${owner.id}, 'shared', ${day}, 'Fałszywy autor')
    `))).rejects.toMatchObject({ cause: { code: "42501" } });

    const { id } = await createCalendarEvent(owner.id, home, input);
    for (const field of [sql`owner_user_id = ${member.id}`, sql`household_id = ${otherHome}`]) {
      await expect(asUser(owner.id, (tx) => tx.execute(sql`
        update public.calendar_events set ${field} where id = ${id}
      `))).rejects.toMatchObject({ cause: { code: "42501" } });
    }
    await deleteCalendarEvent(owner.id, id);
  });

  it("rejects missing, equal or later starts for events with an end in the service and database", async () => {
    const { id } = await createCalendarEvent(owner.id, home, input);
    for (const startTime of [null, "10:00", "10:01"]) {
      const event = { ...input, startTime, endTime: "10:00", visibility: "shared" as const };
      await expect(createCalendarEvent(owner.id, home, event)).rejects.toThrow("Koniec musi być po początku.");
      await expect(updateCalendarEvent(owner.id, { ...event, id })).rejects.toThrow("Koniec musi być po początku.");
      await expect(asUser(owner.id, (tx) => tx.execute(sql`
        insert into public.calendar_events (household_id, owner_user_id, visibility, day, title, start_time, end_time)
        values (${home}, ${owner.id}, 'shared', ${day}, 'Błędna godzina', ${startTime}, '10:00')
      `))).rejects.toMatchObject({ cause: { code: "23514", constraint: "calendar_event_time_order" } });
      await expect(asUser(owner.id, (tx) => tx.execute(sql`
        update public.calendar_events set start_time = ${startTime}, end_time = '10:00' where id = ${id}
      `))).rejects.toMatchObject({ cause: { code: "23514", constraint: "calendar_event_time_order" } });
    }
    await deleteCalendarEvent(owner.id, id);
  });

  it("merges events in calendar order, respects range and scope, and keeps private events from any household", async () => {
    const task = await addTask(owner.id, { scope: "personal", title: "Zadanie", plannedFor: day });
    const later = await createCalendarEvent(owner.id, home, { ...input, title: "Późniejsze", startTime: "13:45" });
    const early = await createCalendarEvent(owner.id, otherHome, {
      ...input, title: "Prywatne w drugim domu", visibility: "private", startTime: "09:09", endTime: "09:45",
    });
    const allDay = await createCalendarEvent(owner.id, undefined, { ...input, title: "Cały dzień" });
    await createCalendarEvent(owner.id, otherHome, { ...input, title: "Wspólne w drugim domu" });
    const nextDay = await createCalendarEvent(owner.id, home, { ...input, day: "2026-03-30" });
    await createCalendarEvent(owner.id, home, { ...input, day: "2026-03-28" });
    await createCalendarEvent(owner.id, home, { ...input, day: "2026-03-31" });

    const { items, householdAccessible } = await listCalendarItems(owner.id, home, day, "2026-03-30");
    expect(householdAccessible).toBe(true);
    expect(items.map(({ id }) => id)).toEqual([early.id, later.id, allDay.id, task, nextDay.id]);
    expect(items[0]).toMatchObject({
      kind: "event", private: true, time: "09:09", endTime: "09:45",
      href: `/kalendarz?dom=${home}&panel=${day}&wydarzenie=${early.id}`,
    });
    await expect(listEventCalendarItems(owner.id, home, day, day)).resolves.toMatchObject([
      { id: early.id }, { id: later.id }, { id: allDay.id },
    ]);
    await expect(listCalendarItems(owner.id, undefined, day, day, ["event"])).resolves.toMatchObject({
      householdAccessible: true, items: [{ id: early.id }, { id: allDay.id }],
    });
    await expect(listEventCalendarItems(owner.id, home, day, "2026-05-10")).rejects.toThrow(RangeError);
  });
});

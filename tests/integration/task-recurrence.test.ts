import "dotenv/config";
import { randomUUID } from "node:crypto";
import type { QueryResultRow } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { member, organization } from "../../src/db/auth-schema";
import { appPool } from "../../src/db/database";
import { auth, authDb } from "../../src/lib/auth";
import { todayInWarsaw } from "../../src/lib/warsaw-date";
import { buildAccountExport } from "../fixtures/account-export";
import type { RepeatRule } from "../../src/modules/calendar/recurrence";
import { listTaskCalendarItems } from "../../src/modules/tasks/calendar";
import { repeatFrom, repeatToken, type TaskRepeat } from "../../src/modules/tasks/repeat";
import {
  addTask, deleteTask, listCompletedTasks, listTasks, resumeSeries, setTaskStatus, skipTask, TaskAccessError, TaskConflictError,
  TaskReopenError, TaskRepeatEndError, updateTask, type TaskRow,
} from "../../src/modules/tasks/service";

async function account(name: string) {
  const email = `${randomUUID()}@example.test`;
  const result = await auth.api.signUpEmail({ body: { name, email, password: randomUUID() }, returnHeaders: true });
  const cookie = result.headers.getSetCookie().map((entry) => entry.split(";")[0]).join("; ");
  return { id: result.response.user.id, name, email, headers: new Headers({ cookie }) };
}
type Account = Awaited<ReturnType<typeof account>>;

async function household(owner: Account, ...members: Account[]) {
  // Written directly: one owner has a household per test here, more than a person may start.
  const home = { id: randomUUID() };
  await authDb.insert(organization).values({ id: home.id, name: "Dom cykliczny", slug: home.id, createdAt: new Date() });
  await authDb.insert(member).values({ id: randomUUID(), organizationId: home.id, userId: owner.id, role: "owner", createdAt: new Date() });
  for (const member of members) {
    const invitation = await auth.api.createInvitation({ headers: owner.headers, body: { email: member.email, organizationId: home.id, role: "member" } });
    await auth.api.acceptInvitation({ headers: member.headers, body: { invitationId: invitation.id } });
  }
  return home.id;
}

/** SQL as the application role, committed. */
async function sqlAs<Row extends QueryResultRow>(userId: string, query: string, params: unknown[] = []) {
  const client = await appPool.connect();
  try {
    await client.query("begin");
    await client.query("select set_config('life_os.user_id', $1, true)", [userId]);
    const result = await client.query<Row>(query, params);
    await client.query("commit");
    return result;
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}

const calendar = (change: Partial<RepeatRule>): TaskRepeat => ({
  mode: "calendar", rule: { frequency: "daily", interval: 1, weekdays: null, monthlyMode: null, until: null, count: null, ...change },
});
const tuesdays = calendar({ frequency: "weekly", weekdays: [2] });
const everyTwoWeeks: TaskRepeat = { mode: "completion", frequency: "daily", interval: 14 };
const tuesday = "2026-12-08";
const token = (row: TaskRow) => repeatToken(row.series && repeatFrom(row.series, row.seriesDay));

describe("recurring tasks", () => {
  let owner: Account;
  let member: Account;
  let outsider: Account;
  let home: string;

  beforeAll(async () => {
    [owner, member, outsider] = await Promise.all([account("Iga cykliczna"), account("Olek cykliczny"), account("Gość cykliczny")]);
  }, 20_000);
  beforeEach(async () => {
    home = await household(owner, member);
  });
  afterAll(async () => {
    await Promise.all([appPool.end(), authDb.$client.end()]);
  });

  const open = async (userId = owner.id) => (await listTasks(userId, home, { openOnly: true })).filter((task) => task.householdId === home);
  const only = async () => {
    const rows = await open();
    expect(rows).toHaveLength(1);
    return rows[0];
  };
  const done = async () => (await listCompletedTasks(owner.id, { householdId: home, scope: "household", limit: 50 })).rows;
  const add = (repeat: TaskRepeat | null, change: { plannedFor?: string | null; assignedUserId?: string } = {}) => addTask(owner.id, {
    scope: "household", householdId: home, title: "Podlać kwiaty", plannedFor: tuesday, repeat, ...change,
  }, tuesday);
  const complete = (id: string, today: string, userId = owner.id) => setTaskStatus(userId, { id, status: "DONE" }, today);
  const reopen = (id: string) => setTaskStatus(owner.id, { id, status: "TODO" });

  it("records a completion and creates the next occurrence with the same title and person", async () => {
    const id = await add(tuesdays, { assignedUserId: member.id });
    await complete(id, tuesday, member.id);
    expect(await only()).toMatchObject({
      title: "Podlać kwiaty", plannedFor: "2026-12-15", seriesDay: "2026-12-15", assignedUserId: member.id,
      lastDoneOn: todayInWarsaw(), lastDoneBy: "Olek cykliczny",
    });
    expect(await done()).toEqual([expect.objectContaining({ id, status: "DONE" })]);
  });

  it("counts from the day it was done, and leaves no backlog of the calendar's days", async () => {
    await complete(await add(everyTwoWeeks), "2026-12-20");
    expect(await only()).toMatchObject({ plannedFor: "2027-01-03", seriesDay: null });
    home = await household(owner);
    await complete(await add(tuesdays), "2026-12-30");
    expect(await only()).toMatchObject({ plannedFor: "2027-01-05" });
  });

  it("creates one next occurrence for a repeated and a simultaneous completion", async () => {
    const id = await add(tuesdays);
    await Promise.all([complete(id, tuesday), complete(id, tuesday, member.id), complete(id, tuesday), complete(id, tuesday, member.id)]);
    await complete(id, tuesday);
    const next = await only();
    expect(next.plannedFor).toBe("2026-12-15");
    // A late repeat of the first request, after the next one was completed as well.
    await complete(next.id, "2026-12-15");
    await complete(id, "2026-12-15");
    expect(await only()).toMatchObject({ plannedFor: "2026-12-22" });
    expect(await done()).toHaveLength(2);
  });

  it("lets the database refuse a second open occurrence and a second successor", async () => {
    const id = await add(tuesdays);
    await complete(id, tuesday);
    await expect(sqlAs(owner.id, "update tasks set status = 'TODO', completed_at = null where id = $1", [id]))
      .rejects.toMatchObject({ code: "23505", constraint: "tasks_series_open_unique" });
    await expect(sqlAs(owner.id, `insert into tasks (task_list_id, title, created_by_user_id, previous_task_id)
      select task_list_id, 'Drugie', $1, id from tasks where id = $2`, [owner.id, id]))
      .rejects.toMatchObject({ code: "23505", constraint: "tasks_previous_task_unique" });
  });

  it("undoes a completion and takes the untouched next occurrence back", async () => {
    const id = await add(tuesdays);
    await complete(id, tuesday);
    await Promise.all([reopen(id), reopen(id)]);
    expect(await only()).toMatchObject({ id, plannedFor: tuesday, status: "TODO" });
    await complete(id, tuesday);
    expect(await only()).toMatchObject({ plannedFor: "2026-12-15" });
  });

  it("keeps the completion when the next occurrence was changed or completed", async () => {
    const id = await add(tuesdays);
    await complete(id, tuesday);
    const next = await only();
    await updateTask(member.id, { id: next.id, title: "Podlać kwiaty i zioła", plannedFor: next.plannedFor });
    await expect(reopen(id)).rejects.toMatchObject({ reason: "changed", day: "2026-12-15" });
    await complete(next.id, "2026-12-15");
    await expect(reopen(id)).rejects.toBeInstanceOf(TaskReopenError);
    expect(await only()).toMatchObject({ title: "Podlać kwiaty i zioła", plannedFor: "2026-12-22" });
    expect(await done()).toHaveLength(2);
    // The latest completion can still be undone.
    await reopen(next.id);
    expect(await only()).toMatchObject({ id: next.id });
  });

  it("never leaves two open occurrences when an undo races with completing the next one", async () => {
    const id = await add(tuesdays);
    await complete(id, tuesday);
    const next = await only();
    await Promise.allSettled([reopen(id), complete(next.id, "2026-12-15", member.id), reopen(id)]);
    await only();
  });

  it("ends after the last time and comes back with an undo", async () => {
    const id = await add(calendar({ count: 2 }));
    await complete(id, tuesday);
    const last = await only();
    await complete(last.id, "2026-12-09");
    expect(await open()).toEqual([]);
    await resumeSeries(owner.id, home);
    expect(await open()).toEqual([]);
    await expect(reopen(id)).rejects.toMatchObject({ reason: "newer" });
    await reopen(last.id);
    expect(await only()).toMatchObject({ id: last.id });
  });

  it("skips to the next day without a completion, once per request", async () => {
    const id = await add(tuesdays);
    expect(await Promise.all([1, 2].map(() => skipTask(owner.id, { id, seenDay: tuesday }, tuesday)))).toEqual(
      expect.arrayContaining(["skipped", "unchanged"]));
    expect(await only()).toMatchObject({ id, plannedFor: "2026-12-15", lastDoneOn: null });
    expect(await done()).toEqual([]);
    home = await household(owner);
    const last = await add(calendar({ count: 1 }));
    expect(await skipTask(owner.id, { id: last, seenDay: tuesday }, tuesday)).toBe("ended");
    expect(await open()).toEqual([]);
  });

  it("moves only one occurrence when just the day changes", async () => {
    const id = await add(tuesdays);
    const row = await only();
    await updateTask(owner.id, { id, title: row.title, plannedFor: "2026-12-10", repeat: tuesdays, seenRepeat: token(row), seenDay: tuesday });
    expect(await only()).toMatchObject({ plannedFor: "2026-12-10", seriesDay: tuesday });
    await complete(id, "2026-12-10");
    expect(await only()).toMatchObject({ plannedFor: "2026-12-15" });
  });

  it("changes the title, person and rule from this occurrence on", async () => {
    const id = await add(tuesdays);
    await complete(id, tuesday);
    const row = await only();
    const fridays = calendar({ frequency: "weekly", weekdays: [5] });
    await updateTask(owner.id, {
      id: row.id, title: "Podlać wszystko", plannedFor: row.plannedFor, assignedUserId: member.id, repeat: fridays, seenRepeat: token(row), seenDay: row.plannedFor,
    });
    expect(await only()).toMatchObject({ title: "Podlać wszystko", plannedFor: "2026-12-18", seriesDay: "2026-12-18" });
    await complete(row.id, "2026-12-18");
    expect(await only()).toMatchObject({ title: "Podlać wszystko", plannedFor: "2026-12-25", assignedUserId: member.id });
    expect((await done()).find((task) => task.id === id)).toMatchObject({ title: "Podlać kwiaty" });
  });

  it("counts a monthly rule from a new day only when asked", async () => {
    const monthly = calendar({ frequency: "monthly", monthlyMode: "day" });
    const id = await add(monthly);
    const row = await only();
    const change = { id, title: row.title, plannedFor: "2026-12-10", repeat: monthly, seenRepeat: token(row), seenDay: tuesday };
    await updateTask(owner.id, { ...change, restart: true });
    await complete(id, "2026-12-10");
    expect(await only()).toMatchObject({ plannedFor: "2027-01-10" });
  });

  it("keeps a repeat someone else changed, and refuses two different changes", async () => {
    const id = await add(tuesdays);
    const row = await only();
    const seen = { id, plannedFor: tuesday, seenRepeat: token(row), seenDay: tuesday };
    await updateTask(member.id, { ...seen, title: row.title, repeat: everyTwoWeeks });
    await updateTask(owner.id, { ...seen, title: "Nowa nazwa", repeat: tuesdays });
    expect(await only()).toMatchObject({ title: "Nowa nazwa", series: { mode: "completion", interval: 14 } });
    await expect(updateTask(owner.id, { ...seen, title: "Inna", repeat: calendar({}) })).rejects.toBeInstanceOf(TaskConflictError);
    await complete(id, tuesday);
    await expect(updateTask(owner.id, { ...seen, title: "Po czasie", repeat: tuesdays })).rejects.toBeInstanceOf(TaskConflictError);
  });

  it("turns an ordinary task into a repeating one and back, keeping the history", async () => {
    const id = await add(null, { plannedFor: null });
    await updateTask(owner.id, { id, title: "Filtr", plannedFor: null, repeat: everyTwoWeeks, seenRepeat: "", seenDay: null }, tuesday);
    expect(await only()).toMatchObject({ plannedFor: tuesday, series: everyTwoWeeks });
    await complete(id, tuesday);
    const row = await only();
    await updateTask(owner.id, { id: row.id, title: "Filtr", plannedFor: row.plannedFor, repeat: null, seenRepeat: token(row), seenDay: row.plannedFor });
    expect(await only()).toMatchObject({ id: row.id, series: null });
    await complete(row.id, "2026-12-22");
    expect(await open()).toEqual([]);
    // Without its series the older completion is an ordinary task again.
    await reopen(id);
    expect(await only()).toMatchObject({ id, series: null });
  });

  it("stops the whole repeat and keeps completed occurrences", async () => {
    const id = await add(tuesdays);
    await complete(id, tuesday);
    const row = await only();
    await expect(deleteTask(owner.id, { id: row.id })).rejects.toBeInstanceOf(TaskConflictError);
    await deleteTask(member.id, { id: row.id, scope: "series" });
    expect(await open()).toEqual([]);
    expect(await done()).toEqual([expect.objectContaining({ id, series: null })]);
    expect((await sqlAs(owner.id, "select s.id from task_series s join task_lists l on l.id = s.task_list_id where l.household_id = $1", [home])).rows).toEqual([]);
  });

  it("goes on without the person who left the household", async () => {
    const id = await add(tuesdays, { assignedUserId: member.id });
    await complete(id, tuesday, member.id);
    const row = await only();
    await auth.api.removeMember({ headers: owner.headers, body: { memberIdOrEmail: member.email, organizationId: home } });
    // The former member's name is no longer read as the one who did it.
    expect(await only()).toMatchObject({ lastDoneOn: todayInWarsaw(), lastDoneBy: null });
    await complete(row.id, "2026-12-15");
    expect(await only()).toMatchObject({ plannedFor: "2026-12-22", assignedUserId: null });
    await expect(complete((await only()).id, "2026-12-22", member.id)).rejects.toBeInstanceOf(TaskAccessError);
  });

  it("shows a series to its people only, in the service and in PostgreSQL", async () => {
    const shared = await add(tuesdays);
    const personal = await addTask(owner.id, { scope: "personal", title: "Prywatne cykliczne", plannedFor: tuesday, repeat: everyTwoWeeks });
    const series = async (userId: string) => (await sqlAs<{ id: string }>(userId, "select series_id as id from tasks where id = any($1)", [[shared, personal]])).rows.length;
    expect([await series(owner.id), await series(member.id), await series(outsider.id)]).toEqual([2, 1, 0]);
    const { rows: [{ id }] } = await sqlAs<{ id: string }>(owner.id, "select series_id as id from tasks where id = $1", [personal]);
    for (const user of [member.id, outsider.id]) {
      expect((await sqlAs(user, "select id from task_series where id = $1", [id])).rows).toEqual([]);
      expect((await sqlAs(user, "update task_series set repeat_interval = 5 where id = $1", [id])).rowCount).toBe(0);
      expect((await sqlAs(user, "delete from task_series where id = $1", [id])).rowCount).toBe(0);
      expect((await sqlAs(user, "select * from read_task_series_last_completion($1)", [id])).rows).toEqual([]);
      await expect(skipTask(user, { id: personal })).rejects.toBeInstanceOf(TaskAccessError);
      await expect(deleteTask(user, { id: personal, scope: "series" })).rejects.toBeInstanceOf(TaskAccessError);
    }
    await expect(sqlAs(outsider.id, `insert into task_series (task_list_id, repeat_mode, repeat_frequency, created_by_user_id)
      select id, 'completion', 'daily', $2 from (values ($1::uuid)) list(id)`,
    [(await sqlAs<{ id: string }>(owner.id, "select task_list_id as id from tasks where id = $1", [shared])).rows[0].id, outsider.id]))
      .rejects.toMatchObject({ code: "42501" });
    // A shared task cannot point at the private series (a completed one, so the index of open occurrences has no say).
    await complete(shared, tuesday);
    await expect(sqlAs(owner.id, "update tasks set series_id = $1 where id = $2", [id, shared])).rejects.toMatchObject({ code: "23503" });
  });

  it("refuses broken rules in PostgreSQL", async () => {
    await add(tuesdays);
    const change = (set: string) => sqlAs(owner.id, `update task_series set ${set}
      where task_list_id = (select id from task_lists where household_id = $1)`, [home]);
    for (const set of [
      "repeat_interval = 0", "repeat_weekdays = null", "repeat_weekdays = 1", "repeat_mode = 'completion'", "start_day = null",
      "repeat_until = '2026-12-01'", "repeat_until = '2027-01-01', repeat_count = 3", "repeat_count = 0", "repeat_frequency = 'hourly'",
      "repeat_frequency = 'monthly', repeat_weekdays = null",
    ]) await expect(change(set), set).rejects.toMatchObject({ code: "23514" });
    await expect(add(calendar({ until: "2026-12-07" }))).rejects.toBeInstanceOf(TaskRepeatEndError);
  });

  it("records who completed a task whatever the statement says", async () => {
    const id = await add(null);
    await sqlAs(owner.id, "update tasks set status = 'DONE', completed_at = now() where id = $1", [id]);
    const by = async () => (await sqlAs<{ by: string | null }>(owner.id, "select completed_by_user_id as by from tasks where id = $1", [id])).rows[0].by;
    expect(await by()).toBe(owner.id);
    await expect(sqlAs(owner.id, "update tasks set completed_by_user_id = $2 where id = $1", [id, member.id])).rejects.toMatchObject({ code: "42501" });
    await sqlAs(owner.id, "update tasks set status = 'TODO', completed_at = null where id = $1", [id]);
    expect(await by()).toBeNull();
  });

  it("continues a series an older app version completed without a next occurrence", async () => {
    const id = await add(everyTwoWeeks);
    // What the version before this migration does.
    await sqlAs(owner.id, "update tasks set status = 'DONE', completed_at = coalesce(completed_at, now()), updated_at = now() where id = $1", [id]);
    expect(await open()).toEqual([]);
    await resumeSeries(outsider.id, home);
    expect(await open()).toEqual([]);
    await Promise.all([resumeSeries(owner.id, home), resumeSeries(member.id, home)]);
    const row = await only();
    expect(row.title).toBe("Podlać kwiaty");
    expect(row.plannedFor! > todayInWarsaw()).toBe(true);
    await reopen(id);
    expect(await only()).toMatchObject({ id });
  });

  it("forecasts the calendar's days only for rules by the calendar", async () => {
    const id = await add(tuesdays);
    await add(everyTwoWeeks);
    const items = await listTaskCalendarItems(member.id, home, "2026-12-01", "2026-12-31", tuesday);
    expect(items.filter(({ forecast }) => forecast).map(({ id: item, date, href }) => [item, date, href.endsWith(`#zadanie-${id}`)]))
      .toEqual([[id, "2026-12-15", true], [id, "2026-12-22", true], [id, "2026-12-29", true]]);
    expect(items.filter(({ forecast }) => !forecast)).toHaveLength(2);
    // Also when the open occurrence itself is outside the range shown.
    expect((await listTaskCalendarItems(owner.id, home, "2027-01-01", "2027-01-10", tuesday)).map(({ date }) => date)).toEqual(["2027-01-05"]);
    expect(await listTaskCalendarItems(outsider.id, home, "2026-12-01", "2026-12-31", tuesday)).toEqual([]);
  });

  it("exports the repeat with each occurrence", async () => {
    await complete(await add(tuesdays), tuesday);
    await add(null);
    const data = await buildAccountExport(owner, [{ id: home, name: "Dom" }]);
    const [first, next, ordinary] = data.households[0].tasks;
    expect(data.version).toBe(1);
    expect(next.repeat).toEqual({
      mode: "calendar", startDay: tuesday, frequency: "weekly", interval: 1, weekdays: [2], monthlyMode: null, until: null, count: null,
    });
    expect([first.seriesId === next.seriesId, next.seriesDay, ordinary.repeat, ordinary.seriesId]).toEqual([true, "2026-12-15", null, null]);
  });
});

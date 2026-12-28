import "dotenv/config";
import { randomUUID } from "node:crypto";
import type { QueryResultRow } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { appPool } from "../../src/db/database";
import { auth, authDb } from "../../src/lib/auth";
import { buildAccountExport } from "../../src/modules/account/export";
import { listTaskCalendarItems } from "../../src/modules/tasks/calendar";
import { repeatToken, type TaskRepeat } from "../../src/modules/tasks/repeat";
import { whoToken } from "../../src/modules/tasks/rotation";
import {
  addSteps, addTask, changeStep, listCompletedTasks, listTasks, resumeSeries, setTaskStatus, skipTask, TaskAccessError, TaskAssigneeError,
  TaskConflictError, TaskDoneError, TaskNoteConflictError, TaskStepError, TaskStepLimitError, TaskTimeError, TaskTurnsError, updateTask,
} from "../../src/modules/tasks/service";
import type { ChangeStep, NewTask } from "../../src/modules/tasks/validation";

async function account(name: string) {
  const email = `${randomUUID()}@example.test`;
  const result = await auth.api.signUpEmail({ body: { name, email, password: randomUUID() }, returnHeaders: true });
  const cookie = result.headers.getSetCookie().map((entry) => entry.split(";")[0]).join("; ");
  return { id: result.response.user.id, name, email, headers: new Headers({ cookie }) };
}
type Account = Awaited<ReturnType<typeof account>>;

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

const daily: TaskRepeat = {
  mode: "calendar", rule: { frequency: "daily", interval: 1, weekdays: null, monthlyMode: null, until: null, count: null },
};
const day = "2026-12-08";
const plus = (days: number) => `2026-12-${String(8 + days).padStart(2, "0")}`;

describe("task details", () => {
  let iga: Account;
  let olek: Account;
  let ala: Account;
  let outsider: Account;
  let home: string;

  const join = async (member: Account) => {
    const invitation = await auth.api.createInvitation({ headers: iga.headers, body: { email: member.email, organizationId: home, role: "member" } });
    await auth.api.acceptInvitation({ headers: member.headers, body: { invitationId: invitation.id } });
  };
  const leave = (member: Account) => auth.api.removeMember({ headers: iga.headers, body: { memberIdOrEmail: member.email, organizationId: home } });

  beforeAll(async () => {
    [iga, olek, ala, outsider] = await Promise.all(["Iga", "Olek", "Ala", "Gość"].map((name) => account(`${name} szczegółowe`)));
  }, 30_000);
  beforeEach(async () => {
    const created = await auth.api.createOrganization({ headers: iga.headers, body: { name: "Dom szczegółów", slug: randomUUID() } });
    if (!created) throw new Error("Household not created");
    home = created.id;
    await join(olek);
    await join(ala);
  }, 20_000);
  afterAll(async () => {
    await Promise.all([appPool.end(), authDb.$client.end()]);
  });

  const open = async (userId = iga.id) => (await listTasks(userId, home, { openOnly: true })).filter((task) => task.householdId === home);
  const only = async () => {
    const rows = await open();
    expect(rows).toHaveLength(1);
    return rows[0];
  };
  const history = async () => (await listCompletedTasks(iga.id, { householdId: home, scope: "household", limit: 50 })).rows;
  const add = (change: Partial<Extract<NewTask, { scope: "household" }>> = {}) => addTask(iga.id, {
    scope: "household", householdId: home, title: "Sprzątanie", plannedFor: day, ...change,
  }, day);
  const everyone = () => [iga.id, olek.id, ala.id];
  const complete = (id: string, today = day, userId = iga.id) => setTaskStatus(userId, { id, status: "DONE" }, today);
  const reopen = (id: string) => setTaskStatus(iga.id, { id, status: "TODO" });
  const titles = async () => (await only()).steps.map(({ title }) => title);
  const change = async (title: string, op: ChangeStep["op"], extra: Partial<ChangeStep> = {}, userId = iga.id) => {
    const task = await only();
    return changeStep(userId, { taskId: task.id, id: task.steps.find((step) => step.title === title)!.id, op, ...extra });
  };

  it("keeps a time only with a day and sorts the day by it", async () => {
    await add({ title: "Bez godziny, starsze" });
    await add({ title: "Wieczorem", plannedTime: "18:30" });
    await add({ title: "Rano", plannedTime: "07:05" });
    await add({ title: "Bez godziny" });
    expect((await open()).map(({ title, plannedTime }) => [title, plannedTime]).slice(0, 2)).toEqual([["Rano", "07:05"], ["Wieczorem", "18:30"]]);
    expect((await listTaskCalendarItems(iga.id, home, day, day, day)).map(({ time }) => time)).toEqual(["07:05", "18:30", null, null]);
    await expect(add({ plannedFor: null, plannedTime: "10:00" })).rejects.toBeInstanceOf(TaskTimeError);
    const task = (await open())[0];
    await updateTask(iga.id, { id: task.id, title: task.title, plannedFor: null, plannedTime: "07:05", seenTime: "07:05" });
    expect((await open()).find(({ id }) => id === task.id)).toMatchObject({ plannedFor: null, plannedTime: null });
    await expect(updateTask(iga.id, { id: task.id, title: task.title, plannedFor: null, plannedTime: "08:00", seenTime: null }))
      .rejects.toBeInstanceOf(TaskTimeError);
    // An older app version clears the day without knowing about the time.
    const evening = (await open()).find(({ title }) => title === "Wieczorem")!;
    await sqlAs(iga.id, "update tasks set planned_for = null, updated_at = now() where id = $1", [evening.id]);
    expect((await open()).find(({ id }) => id === evening.id)).toMatchObject({ plannedTime: null });
    await expect(sqlAs(iga.id, "update tasks set planned_for = $2, planned_time = '10:00:30' where id = $1", [evening.id, day]))
      .rejects.toMatchObject({ code: "23514", constraint: "task_planned_time" });
  });

  it("carries the time, the note and the unticked steps on, and history keeps its state", async () => {
    const id = await add({ repeat: daily, plannedTime: "09:00", note: "Linia 1\nLinia 2", steps: ["Kuchnia", "Łazienka", "Salon"] });
    await change("Kuchnia", "done");
    await complete(id);
    const next = await only();
    expect(next).toMatchObject({ plannedFor: plus(1), plannedTime: "09:00", note: "Linia 1\nLinia 2" });
    expect(next.steps.map(({ title, done }) => [title, done])).toEqual([["Kuchnia", false], ["Łazienka", false], ["Salon", false]]);

    // A change holds from this occurrence on.
    await change("Salon", "delete");
    await change("Łazienka", "up", { title: "Łazienka i WC", seenTitle: "Łazienka" });
    await updateTask(iga.id, { id: next.id, title: next.title, plannedFor: next.plannedFor, plannedTime: "10:00", seenTime: "09:00", note: null, seenNote: next.note });
    await complete(next.id, plus(1));
    expect(await only()).toMatchObject({ plannedTime: "10:00", note: null });
    expect(await titles()).toEqual(["Łazienka i WC", "Kuchnia"]);
    expect((await history()).find((task) => task.id === id)).toMatchObject({
      plannedTime: "09:00", note: "Linia 1\nLinia 2",
      steps: [{ title: "Kuchnia", done: true }, { title: "Łazienka", done: false }, { title: "Salon", done: false }],
    });
  });

  it("does the same when an older app version creates the next occurrence", async () => {
    const id = await add({ repeat: daily, plannedTime: "09:00", note: "Ważne", steps: ["Kuchnia"] });
    await sqlAs(iga.id, `with done as (update tasks set status = 'DONE', completed_at = now() where id = $1 returning *)
      select id from done`, [id]);
    await sqlAs(iga.id, `insert into tasks (task_list_id, title, planned_for, created_by_user_id, series_id, series_day, previous_task_id)
      select task_list_id, title, $2, $3, series_id, $2, id from tasks where id = $1`, [id, plus(1), iga.id]);
    expect(await only()).toMatchObject({ plannedTime: "09:00", note: "Ważne", steps: [{ title: "Kuchnia", done: false }] });
  });

  it("unticks the steps of a skipped occurrence and keeps the person", async () => {
    const id = await add({ repeat: daily, steps: ["Kuchnia"], turns: everyone() });
    await change("Kuchnia", "done");
    expect(await skipTask(iga.id, { id, seenDay: day }, day)).toBe("skipped");
    expect(await only()).toMatchObject({ id, plannedFor: plus(1), assignedUserId: iga.id, steps: [{ title: "Kuchnia", done: false }] });
  });

  it("adds, orders, renames and deletes steps within the limit", async () => {
    const id = await add({ steps: ["A", "B"] });
    await addSteps(olek.id, { taskId: id, steps: ["C", "D"] });
    await change("A", "up");
    await change("D", "down");
    await change("D", "up");
    await change("B", "delete");
    await change("C", "rename", { title: "C2", seenTitle: "C" });
    // The name was not touched here, so the one saved meanwhile stays.
    await change("C2", "down", { title: "C", seenTitle: "C" });
    expect(await titles()).toEqual(["A", "D", "C2"]);
    await expect(addSteps(iga.id, { taskId: id, steps: Array(48).fill("Za dużo") })).rejects.toMatchObject({ left: 47 });
    await addSteps(iga.id, { taskId: id, steps: Array(47).fill("Mieści się") });
    await expect(addSteps(iga.id, { taskId: id, steps: ["51."] })).rejects.toBeInstanceOf(TaskStepLimitError);
    for (const position of [50, -1]) {
      await expect(sqlAs(iga.id, "insert into task_steps (task_id, position, title) values ($1, $2, 'x')", [id, position]))
        .rejects.toMatchObject({ code: "23514", constraint: "task_step_position" });
    }
    const gone = { taskId: id, id: randomUUID() };
    await changeStep(iga.id, { ...gone, op: "delete" });
    await expect(changeStep(iga.id, { ...gone, op: "done" })).rejects.toBeInstanceOf(TaskStepError);
    // A step is found only in its own task.
    const other = await add({ title: "Inne", steps: ["Obcy"] });
    const foreign = (await open()).find((task) => task.id === other)!.steps[0].id;
    await expect(changeStep(iga.id, { taskId: id, id: foreign, op: "done" })).rejects.toBeInstanceOf(TaskStepError);
  });

  it("keeps the ticks of two people and a structure change made at the same time", async () => {
    const id = await add({ steps: Array.from({ length: 6 }, (_, index) => `K${index}`) });
    const { steps } = await only();
    await Promise.all([
      ...steps.slice(0, 5).map((step, index) => changeStep(index % 2 ? olek.id : iga.id, { taskId: id, id: step.id, op: "done" })),
      changeStep(ala.id, { taskId: id, id: steps[5].id, op: "up" }),
      addSteps(olek.id, { taskId: id, steps: ["Nowy 1"] }), addSteps(ala.id, { taskId: id, steps: ["Nowy 2"] }),
    ]);
    const after = (await only()).steps;
    expect(after.filter(({ done }) => done).map(({ title }) => title).sort()).toEqual(["K0", "K1", "K2", "K3", "K4"]);
    expect(after.map(({ title }) => title).sort()).toEqual(["K0", "K1", "K2", "K3", "K4", "K5", "Nowy 1", "Nowy 2"]);
    expect((await only()).status).toBe("TODO");
  });

  it("gives ticking and completing at the same time a definite order", async () => {
    for (let round = 0; round < 4; round += 1) {
      const id = await add({ title: `Runda ${round}`, repeat: daily, steps: ["A", "B"] });
      const { steps } = (await open()).find((task) => task.id === id)!;
      const [ticked] = await Promise.allSettled([changeStep(olek.id, { taskId: id, id: steps[0].id, op: "done" }), complete(id)]);
      if (ticked.status === "rejected") expect(ticked.reason).toBeInstanceOf(TaskDoneError);
      const past = (await history()).find((task) => task.id === id)!;
      expect(past.steps.map(({ done }) => done)).toEqual([ticked.status === "fulfilled", false]);
      const next = (await open()).find(({ title }) => title === `Runda ${round}`)!;
      expect(next.steps.map(({ done }) => done)).toEqual([false, false]);
      await expect(addSteps(iga.id, { taskId: id, steps: ["C"] })).rejects.toBeInstanceOf(TaskDoneError);
    }
  }, 15_000);

  it("undoes a completion only while nobody touched the next occurrence, its steps included", async () => {
    const id = await add({ repeat: daily, steps: ["Kuchnia"], turns: everyone() });
    await change("Kuchnia", "done");
    await complete(id);
    expect(await only()).toMatchObject({ assignedUserId: olek.id });
    await reopen(id);
    expect(await only()).toMatchObject({ id, assignedUserId: iga.id, steps: [{ title: "Kuchnia", done: true }] });
    expect((await only()).turns.map(({ userId }) => userId)).toEqual(everyone());
    await complete(id);
    await change("Kuchnia", "done", {}, olek.id);
    await expect(reopen(id)).rejects.toMatchObject({ reason: "changed" });
    await change("Kuchnia", "todo", {}, olek.id);
    await expect(reopen(id)).rejects.toMatchObject({ reason: "changed" });
  });

  it("passes the turn on whoever completes, and past the people who left", async () => {
    const id = await add({ repeat: daily, turns: everyone() });
    expect(await only()).toMatchObject({ assignedUserId: iga.id, assigneeName: iga.name });
    // Ala does it although it is Iga's turn: Olek is next all the same.
    await complete(id, day, ala.id);
    const second = await only();
    expect(second.turns.map(({ userId }) => userId)).toEqual([olek.id, ala.id, iga.id]);

    // Olek leaves during his turn: it is Ala's at once, and then Iga's.
    await leave(olek);
    expect(await only()).toMatchObject({ assignedUserId: ala.id, assigneeName: ala.name, assigneeIsActive: true });
    await updateTask(iga.id, { id: second.id, title: "Odkurzanie", plannedFor: second.plannedFor });
    await complete(second.id, plus(1));
    const third = await only();
    expect(third).toMatchObject({ title: "Odkurzanie", assignedUserId: iga.id });

    // One person left: always theirs. The turns of someone who comes back are still there.
    await leave(ala);
    await complete(third.id, plus(2));
    expect(await only()).toMatchObject({ assignedUserId: iga.id, plannedFor: plus(3) });
    await join(olek);
    await complete((await only()).id, plus(3));
    expect(await only()).toMatchObject({ assignedUserId: olek.id });
  }, 20_000);

  it("goes on when everyone in the order has left, and when someone leaves while it is completed", async () => {
    const id = await add({ repeat: daily, turns: [olek.id, ala.id] });
    await Promise.all([complete(id), leave(ala)]);
    expect(await only()).toMatchObject({ assignedUserId: olek.id });
    await leave(olek);
    expect(await only()).toMatchObject({ turns: [], assigneeIsActive: false });
    await complete((await only()).id, plus(1));
    expect(await only()).toMatchObject({ plannedFor: plus(2), assignedUserId: null, turns: [] });
  }, 15_000);

  it("changes between one person and turns, and refuses turns that cannot work", async () => {
    const id = await add({ repeat: daily, assignedUserId: olek.id });
    const edit = (change: Partial<Parameters<typeof updateTask>[1]>) => updateTask(iga.id, { id, title: "Sprzątanie", plannedFor: day, ...change }, day);
    await edit({ turns: [ala.id, iga.id], seenWho: olek.id });
    expect((await only()).turns.map(({ userId }) => userId)).toEqual([ala.id, iga.id]);
    // A form opened before that, with the person untouched, keeps the turns; another choice is a conflict.
    await edit({ title: "Nowa nazwa", assignedUserId: olek.id, seenWho: olek.id });
    expect(await only()).toMatchObject({ title: "Nowa nazwa", assignedUserId: ala.id });
    await expect(edit({ assignedUserId: null, seenWho: olek.id })).rejects.toBeInstanceOf(TaskConflictError);
    await expect(edit({ turns: [ala.id, outsider.id] })).rejects.toBeInstanceOf(TaskAssigneeError);
    await expect(edit({ turns: [ala.id, ala.id] })).rejects.toMatchObject({ reason: "people" });
    // Stopping the repeat leaves the task with the person whose turn it is.
    const turns = [ala.id, iga.id];
    await edit({ turns, seenWho: whoToken(turns, null), repeat: null, seenRepeat: repeatToken(daily) });
    expect(await only()).toMatchObject({ assignedUserId: ala.id, turns: [], series: null });
    await expect(edit({ turns: [iga.id, olek.id], repeat: null })).rejects.toBeInstanceOf(TaskTurnsError);
    await expect(add({ turns: everyone() })).rejects.toMatchObject({ reason: "repeat" });
    await edit({ repeat: daily, seenRepeat: "", turns: [olek.id, iga.id] });
    await edit({ assignedUserId: iga.id });
    expect(await only()).toMatchObject({ assignedUserId: iga.id, turns: [] });
  });

  it("never overwrites a note someone changed in the meantime", async () => {
    const id = await add({ note: "Wersja 1" });
    const edit = (note: string | null, seenNote: string | null, change = {}) => updateTask(iga.id, { id, title: "Sprzątanie", plannedFor: day, note, seenNote, ...change });
    await updateTask(olek.id, { id, title: "Sprzątanie", plannedFor: day, note: "Wersja Olka", seenNote: "Wersja 1" });
    const conflict = await edit("Wersja Igi", "Wersja 1", { title: "Nie zapisuj" }).catch((error: unknown) => error);
    expect(conflict).toBeInstanceOf(TaskNoteConflictError);
    expect(conflict).toMatchObject({ note: "Wersja Olka" });
    expect(await only()).toMatchObject({ title: "Sprzątanie", note: "Wersja Olka" });
    // Left alone, the older note stays out of the way; a second save after seeing the new one goes through.
    await edit("Wersja 1", "Wersja 1", { title: "Zapisz" });
    expect(await only()).toMatchObject({ title: "Zapisz", note: "Wersja Olka" });
    await edit("Wspólna", "Wersja Olka");
    expect(await only()).toMatchObject({ note: "Wspólna" });
    await expect(sqlAs(iga.id, "update tasks set note = $2 where id = $1", [id, "a".repeat(2001)])).rejects.toMatchObject({ code: "23514" });
  });

  it("keeps steps and turns to the people of the list, in the service and in PostgreSQL", async () => {
    const shared = await add({ repeat: daily, steps: ["Wspólny"], turns: [iga.id, olek.id] });
    const personal = await addTask(iga.id, { scope: "personal", title: "Prywatne", plannedFor: day, repeat: daily, steps: ["Tajny"] }, day);
    const step = async (id: string) => (await sqlAs<{ id: string }>(iga.id, "select id from task_steps where task_id = $1", [id])).rows[0].id;
    const seriesOf = async (id: string) => (await sqlAs<{ id: string }>(iga.id, "select series_id as id from tasks where id = $1", [id])).rows[0].id;
    const [sharedStep, privateStep, sharedSeries, privateSeries] = await Promise.all([step(shared), step(personal), seriesOf(shared), seriesOf(personal)]);

    // The private task is closed also to the other person of the household.
    for (const [user, task, id, series] of [
      [olek, personal, privateStep, privateSeries], [outsider, personal, privateStep, privateSeries], [outsider, shared, sharedStep, sharedSeries],
    ] as const) {
      await expect(changeStep(user.id, { taskId: task, id, op: "done" })).rejects.toBeInstanceOf(TaskAccessError);
      await expect(addSteps(user.id, { taskId: task, steps: ["Obcy"] })).rejects.toBeInstanceOf(TaskAccessError);
      expect((await sqlAs(user.id, "select id from task_steps where id = $1", [id])).rows).toEqual([]);
      expect((await sqlAs(user.id, "update task_steps set done = true where id = $1", [id])).rowCount).toBe(0);
      expect((await sqlAs(user.id, "delete from task_steps where id = $1", [id])).rowCount).toBe(0);
      await expect(sqlAs(user.id, "insert into task_steps (task_id, position, title) values ($1, 9, 'Obcy')", [task])).rejects.toMatchObject({ code: "42501" });
      expect((await sqlAs(user.id, "select * from task_series_people where series_id = $1", [series])).rows).toEqual([]);
      expect((await sqlAs(user.id, "select * from read_task_series_people($1)", [series])).rows).toEqual([]);
      expect((await sqlAs(user.id, "delete from task_series_people where series_id = $1", [series])).rowCount).toBe(0);
    }
    const joinTurns = (user: Account, series: string, person: string) =>
      sqlAs(user.id, "insert into task_series_people (series_id, user_id, position) values ($1, $2, 9)", [series, person]);
    await expect(joinTurns(outsider, sharedSeries, outsider.id)).rejects.toMatchObject({ code: "23514" });
    await expect(joinTurns(iga, sharedSeries, outsider.id)).rejects.toMatchObject({ code: "23514", constraint: "task_assignee_active_household_member" });
    await expect(joinTurns(iga, privateSeries, iga.id)).rejects.toMatchObject({ code: "23514" });
    await joinTurns(olek, sharedSeries, ala.id);
    // No moving to another task or series, whatever the statement.
    await expect(sqlAs(iga.id, "update task_steps set task_id = $2 where id = $1", [sharedStep, personal])).rejects.toMatchObject({ code: "42501" });
    await expect(sqlAs(iga.id, "update task_series_people set user_id = $2 where series_id = $1", [sharedSeries, ala.id])).rejects.toMatchObject({ code: "42501" });
    // A person who left loses both at once.
    await leave(olek);
    expect((await sqlAs(olek.id, "select id from task_steps where id = $1", [sharedStep])).rows).toEqual([]);
    expect((await sqlAs(olek.id, "select * from read_task_series_people($1)", [sharedSeries])).rows).toEqual([]);
  }, 20_000);

  it("continues turns after an older app version completed without a next occurrence", async () => {
    const id = await add({ repeat: daily, turns: everyone(), steps: ["Kuchnia"] });
    await sqlAs(iga.id, "update tasks set status = 'DONE', completed_at = now(), updated_at = now() where id = $1", [id]);
    await Promise.all([resumeSeries(iga.id, home), resumeSeries(olek.id, home)]);
    expect(await only()).toMatchObject({ assignedUserId: olek.id, steps: [{ title: "Kuchnia", done: false }] });
  });

  it("exports the new fields without user ids", async () => {
    await add({ repeat: daily, turns: everyone(), plannedTime: "09:30", note: "Notatka", steps: ["Kuchnia", "Salon"] });
    await change("Salon", "done");
    await addTask(iga.id, { scope: "personal", title: "Prywatne", plannedFor: null, steps: ["Jeden"] });
    const data = await buildAccountExport(iga, [{ id: home, name: "Dom" }]);
    expect(data.households[0].tasks[0]).toMatchObject({
      plannedTime: "09:30", note: "Notatka", steps: [{ title: "Kuchnia", done: false }, { title: "Salon", done: true }],
      turns: [iga.name, olek.name, ala.name],
    });
    const personal = data.private.tasks.at(-1)!;
    expect(personal).toMatchObject({ plannedTime: null, note: null, steps: [{ title: "Jeden", done: false }] });
    expect("turns" in personal).toBe(false);
    for (const id of everyone()) expect(JSON.stringify(data.households[0].tasks)).not.toContain(id);
  });
});

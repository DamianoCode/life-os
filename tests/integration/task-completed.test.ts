import "dotenv/config";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { appPool, asUser } from "../../src/db/database";
import { taskLists, tasks } from "../../src/db/task-schema";
import { auth, authDb } from "../../src/lib/auth";
import { listTaskCalendarItems } from "../../src/modules/tasks/calendar";
import { addTask, listCompletedTasks, listTasks, setTaskStatus } from "../../src/modules/tasks/service";

async function account(name: string) {
  const result = await auth.api.signUpEmail({
    body: { name, email: `${randomUUID()}@example.test`, password: randomUUID() },
    returnHeaders: true,
  });
  const cookie = result.headers.getSetCookie().map((entry) => entry.split(";")[0]).join("; ");
  const session = await auth.api.getSession({ headers: new Headers({ cookie }) });
  if (!session) throw new Error("Missing session after signup");
  return { headers: new Headers({ cookie }), id: session.user.id };
}

const day = "2026-12-10";
const titles = (rows: readonly { title: string }[]) => rows.map(({ title }) => title);

describe("completed tasks in pages", () => {
  let userId: string;
  let outsiderId: string;
  let home: string;

  /** Completed at 10:00, 10:01, …, so "N" is newer than "N-1". */
  async function addCompleted(owner: { householdId: string } | { ownerUserId: string }, prefix: string, amount: number) {
    await asUser(userId, async (tx) => {
      const [list] = await tx.select({ id: taskLists.id }).from(taskLists).where("householdId" in owner
        ? eq(taskLists.householdId, owner.householdId) : eq(taskLists.ownerUserId, owner.ownerUserId));
      // A new task is always open (row-level security), so each one is added and then completed.
      const added = await tx.insert(tasks).values(Array.from({ length: amount }, (_, index) => ({
        taskListId: list.id, title: `${prefix} ${index}`, plannedFor: day, createdByUserId: userId,
      }))).returning({ id: tasks.id, title: tasks.title });
      for (const { id, title } of added) {
        const minute = Number(title.slice(prefix.length));
        await tx.update(tasks).set({ status: "DONE", completedAt: new Date(Date.UTC(2026, 11, 1, 10, minute, prefix === "Dom" ? 30 : 0)) })
          .where(eq(tasks.id, id));
      }
    });
  }

  beforeAll(async () => {
    const owner = await account("Iga ukończone");
    userId = owner.id;
    outsiderId = (await account("Gość ukończone")).id;
    const household = await auth.api.createOrganization({ headers: owner.headers, body: { name: "Dom ukończonych", slug: randomUUID() } });
    if (!household) throw new Error("Household not created");
    home = household.id;
    // The lists appear with their first task; these two stay open.
    await addTask(userId, { scope: "household", title: "Otwarte wspólne", householdId: home, plannedFor: day });
    await addTask(userId, { scope: "personal", title: "Otwarte prywatne", plannedFor: null });
    await addCompleted({ householdId: home }, "Dom", 4);
    await addCompleted({ ownerUserId: userId }, "Ja", 3);
  }, 20_000);

  afterAll(async () => {
    await Promise.all([appPool.end(), authDb.$client.end()]);
  });

  it("gives the newest ones first with the full count, over both lists or one", async () => {
    const all = await listCompletedTasks(userId, { householdId: home, scope: "all", limit: 3 });
    expect(all.total).toBe(7);
    expect(titles(all.rows)).toEqual(["Dom 3", "Dom 2", "Ja 2"]);
    const older = await listCompletedTasks(userId, { householdId: home, scope: "all", limit: 30 });
    expect(titles(older.rows)).toEqual(["Dom 3", "Dom 2", "Ja 2", "Dom 1", "Ja 1", "Dom 0", "Ja 0"]);
    const personal = await listCompletedTasks(userId, { householdId: home, scope: "personal", limit: 2 });
    expect([personal.total, titles(personal.rows)]).toEqual([3, ["Ja 2", "Ja 1"]]);
    const shared = await listCompletedTasks(userId, { householdId: home, scope: "household", limit: 2 });
    expect([shared.total, titles(shared.rows)]).toEqual([4, ["Dom 3", "Dom 2"]]);
  });

  it("shows an outsider nothing of the household", async () => {
    for (const scope of ["all", "household", "personal"] as const) {
      expect(await listCompletedTasks(outsiderId, { householdId: home, scope, limit: 30 })).toEqual({ rows: [], total: 0 });
    }
    expect(await listCompletedTasks(userId, { scope: "household", limit: 30 })).toEqual({ rows: [], total: 0 });
  });

  it("leaves done tasks out of the open list and keeps them in the calendar's range", async () => {
    expect(titles(await listTasks(userId, home, { openOnly: true }))).toEqual(["Otwarte wspólne", "Otwarte prywatne"]);
    const calendar = await listTaskCalendarItems(userId, home, day, day);
    expect(calendar.filter(({ done }) => done)).toHaveLength(7);
    expect(calendar).toHaveLength(8);
  });

  it("puts a task completed now first, whatever its planned day", async () => {
    const id = await addTask(userId, { scope: "personal", title: "Świeżo ukończone", plannedFor: "2026-01-01" });
    await setTaskStatus(userId, { id, status: "DONE" });
    const { rows } = await listCompletedTasks(userId, { householdId: home, scope: "all", limit: 1 });
    expect(rows).toEqual([expect.objectContaining({ id, status: "DONE" })]);
  });
});

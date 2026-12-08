import "dotenv/config";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { appPool, asUser } from "../../src/db/database";
import { taskLists, tasks } from "../../src/db/task-schema";
import { auth, authDb } from "../../src/lib/auth";
import { listCalendarItems } from "../../src/modules/calendar/service";
import { listTaskCalendarItems } from "../../src/modules/tasks/calendar";
import { addTask, listTasks, setTaskStatus } from "../../src/modules/tasks/service";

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
const task = (title: string, householdId?: string) => householdId
  ? { scope: "household" as const, title, householdId, plannedFor: day }
  : { scope: "personal" as const, title, plannedFor: day };

/** Titles of the day's tasks as the Tasks screen, the task source of the calendar and the calendar itself list them. */
async function orders(userId: string, householdId: string) {
  const tasks = (await listTasks(userId, householdId)).filter(({ plannedFor }) => plannedFor === day).map(({ title }) => title);
  const source = (await listTaskCalendarItems(userId, householdId, day, day)).map(({ title }) => title);
  const calendar = (await listCalendarItems(userId, householdId, day, day, ["task"])).items.map(({ title }) => title);
  return { tasks, source, calendar };
}

describe("task order on one day", () => {
  let userId: string;
  let home: string;

  beforeAll(async () => {
    const owner = await account("Iga kolejność");
    userId = owner.id;
    const household = await auth.api.createOrganization({ headers: owner.headers, body: { name: "Dom kolejności", slug: randomUUID() } });
    if (!household) throw new Error("Household not created");
    home = household.id;
  }, 20_000);

  afterAll(async () => {
    await Promise.all([appPool.end(), authDb.$client.end()]);
  });

  it("lists the day's tasks in one order in Tasks and in the calendar, done last, the same on every read", async () => {
    await addTask(userId, task("Wynieść śmieci", home));
    await addTask(userId, task("Zadzwonić do mamy"));
    await addTask(userId, task("Kupić kwiaty", home));
    const finished = await addTask(userId, task("Zapłacić rachunek", home));
    await setTaskStatus(userId, { id: finished, status: "DONE" });

    const first = await orders(userId, home);
    // Open tasks newest first by created_at (the database clock, which a drifting test container can step back).
    expect([...first.tasks.slice(0, 3)].sort()).toEqual(["Kupić kwiaty", "Wynieść śmieci", "Zadzwonić do mamy"]);
    expect(first.tasks[3]).toBe("Zapłacić rachunek");
    expect(first.source).toEqual(first.tasks);
    expect(first.calendar).toEqual(first.tasks);
    for (let round = 0; round < 3; round += 1) expect(await orders(userId, home)).toEqual(first);
  });

  it("breaks a tie of equal creation times by id, the same on every read", async () => {
    const titles = ["Pierwsze z importu", "Drugie z importu", "Trzecie z importu", "Czwarte z importu"];
    // Written in one transaction, so all four get the same created_at from now(), as a bulk import would.
    await asUser(userId, async (tx) => {
      const [list] = await tx.select({ id: taskLists.id }).from(taskLists).where(eq(taskLists.householdId, home));
      for (const title of titles) {
        await tx.insert(tasks).values({ taskListId: list.id, title, plannedFor: "2026-12-11", createdByUserId: userId });
      }
    });

    const read = async () => (await listTasks(userId, home)).filter(({ plannedFor }) => plannedFor === "2026-12-11");
    const first = await read();
    expect(first.map(({ id }) => id)).toEqual(first.map(({ id }) => id).sort());
    for (let round = 0; round < 3; round += 1) expect((await read()).map(({ title }) => title)).toEqual(first.map(({ title }) => title));
    expect((await listCalendarItems(userId, home, "2026-12-11", "2026-12-11", ["task"])).items.map(({ id }) => id))
      .toEqual(first.map(({ id }) => id));
  });
});

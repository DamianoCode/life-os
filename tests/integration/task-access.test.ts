import "dotenv/config";
import { randomUUID } from "node:crypto";
import { createEmailVerificationToken } from "better-auth/api";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { budgetMonths } from "../../src/db/budget-schema";
import { appPool, asUser } from "../../src/db/database";
import { auth } from "../../src/lib/auth";
import { BudgetAccessError, readBudgetPlan, saveBudgetPlan } from "../../src/modules/budget/service";
import { addTask, listTasks, setTaskStatus, TaskAccessError } from "../../src/modules/tasks/service";

async function account(name: string) {
  const email = `${randomUUID()}@example.test`;
  const result = await auth.api.signUpEmail({
    body: { name, email, password: randomUUID() },
    returnHeaders: true,
  });
  const cookie = result.headers.getSetCookie().map((entry) => entry.split(";")[0]).join("; ");
  const headers = new Headers({ cookie });
  const session = await auth.api.getSession({ headers });
  if (!session) throw new Error("Missing session after signup");
  return { headers, email, id: session.user.id };
}

type Account = Awaited<ReturnType<typeof account>>;

function monthlyPlan(householdId: string, month: string, owner: Account, member: Account) {
  return {
    householdId, month, revision: 0,
    contributions: new Map([[owner.id, 250_009n], [member.id, 150_000n]]),
    limits: { housing: 180_000n, bills: 40_000n, food: 90_000n, transport: 0n, other: 0n },
  };
}

const privateTask = (title: string) => ({ scope: "personal" as const, title, plannedFor: null });
const sharedTask = (title: string, householdId: string) => ({
  scope: "household" as const, title, householdId, plannedFor: "2026-12-03",
});

async function createHousehold(owner: Account) {
  const result = await auth.api.createOrganization({
    headers: owner.headers, body: { name: "Dom testowy", slug: randomUUID() },
  });
  if (!result) throw new Error("Household not created");
  return result.id;
}

async function databaseTasks(userId: string, taskId?: string) {
  const client = await appPool.connect();
  try {
    await client.query("begin");
    await client.query("select set_config('life_os.user_id', $1, true)", [userId]);
    return (await client.query<{ id: string }>(
      "select id from tasks where $1::uuid is null or id = $1", [taskId ?? null],
    )).rows.map(({ id }) => id);
  } finally {
    try {
      await client.query("rollback");
    } finally {
      client.release();
    }
  }
}

describe("task authorization with Better Auth and PostgreSQL", () => {
  let owner: Account;
  let member: Account;
  let outsider: Account;
  let home: string;
  let otherHome: string;
  let personalId: string;
  let memberPersonalId: string;
  let sharedId: string;

  beforeAll(async () => {
    owner = await account("Iga testowa");
    member = await account("Olek testowy");
    outsider = await account("Gość testowy");
    home = await createHousehold(owner);
    otherHome = await createHousehold(outsider);

    const invitation = await auth.api.createInvitation({
      headers: owner.headers, body: { email: member.email, organizationId: home, role: "member" },
    });
    await expect(auth.api.acceptInvitation({
      headers: member.headers, body: { invitationId: invitation.id },
    })).rejects.toMatchObject({ statusCode: 403 });
    const { secret } = await auth.$context;
    const token = await createEmailVerificationToken(secret, member.email, undefined, 60, { userId: member.id });
    await auth.api.verifyEmail({ headers: member.headers, query: { token } });
    await auth.api.acceptInvitation({ headers: member.headers, body: { invitationId: invitation.id } });

    personalId = await addTask(owner.id, privateTask("Prywatne właściciela"));
    memberPersonalId = await addTask(member.id, privateTask("Prywatne domownika"));
    sharedId = await addTask(owner.id, sharedTask("Wspólny rachunek", home));
    await addTask(outsider.id, sharedTask("Wyłącznie inny dom", otherHome));
  }, 20_000);

  afterAll(() => appPool.end());

  it("keeps personal tasks private and gives members access to the shared task", async () => {
    expect((await listTasks(owner.id, home)).map(({ id }) => id).sort()).toEqual([personalId, sharedId].sort());
    expect((await listTasks(member.id, home)).map(({ id }) => id).sort()).toEqual([memberPersonalId, sharedId].sort());
    expect(await databaseTasks(member.id, personalId)).toEqual([]);
    expect(await databaseTasks(member.id, sharedId)).toEqual([sharedId]);
    await expect(setTaskStatus(member.id, { id: personalId, status: "DONE" })).rejects.toBeInstanceOf(TaskAccessError);
  });

  it("denies outsiders even with exact task and household identifiers", async () => {
    expect(await listTasks(outsider.id, home)).toEqual([]);
    expect(await listTasks(owner.id, otherHome)).toEqual([expect.objectContaining({ id: personalId })]);
    expect(await databaseTasks(outsider.id, sharedId)).toEqual([]);
    await expect(addTask(outsider.id, sharedTask("Niedostępne", home))).rejects.toBeInstanceOf(TaskAccessError);
    await expect(setTaskStatus(outsider.id, { id: sharedId, status: "DONE" })).rejects.toBeInstanceOf(TaskAccessError);
  });

  it("does not leave the prior principal on the pooled connection", async () => {
    const client = await appPool.connect();
    try {
      await client.query("begin");
      await client.query("select set_config('life_os.user_id', $1, true)", [owner.id]);
      expect((await client.query("select id from tasks where id = $1", [personalId])).rowCount).toBe(1);
      await client.query("commit");
      expect((await client.query("select id from tasks where id = $1", [personalId])).rowCount).toBe(0);
    } finally {
      client.release();
    }
  });

  it("does not grant auth table reads or task scope updates to life_app", async () => {
    await expect(appPool.query('select id from "session" limit 1')).rejects.toMatchObject({ code: "42501" });
    await expect(appPool.query("update task_lists set household_id = $1", [home])).rejects.toMatchObject({ code: "42501" });
  });

  it("allows a member to complete a shared task and the owner to reopen it", async () => {
    await setTaskStatus(member.id, { id: sharedId, status: "DONE" });
    expect(await listTasks(owner.id, home)).toContainEqual(expect.objectContaining({ id: sharedId, status: "DONE" }));
    await setTaskStatus(owner.id, { id: sharedId, status: "TODO" });
    expect(await listTasks(member.id, home)).toContainEqual(expect.objectContaining({ id: sharedId, status: "TODO" }));
  });

  it("isolates a saved budget by household in the service and in PostgreSQL", async () => {
    const input = monthlyPlan(home, "2026-12", owner, member);
    await saveBudgetPlan(owner.id, input);
    const memberPlan = await readBudgetPlan(member.id, input);
    expect(memberPlan.contributions).toContainEqual({ userId: owner.id, name: "Iga testowa", amount: 250_009n });
    await expect(readBudgetPlan(outsider.id, input)).rejects.toBeInstanceOf(BudgetAccessError);
    await expect(saveBudgetPlan(outsider.id, { ...input, revision: 1 })).rejects.toBeInstanceOf(BudgetAccessError);
    expect(await asUser(outsider.id, (tx) => tx.select().from(budgetMonths).where(eq(budgetMonths.householdId, home))))
      .toEqual([]);
  });

  it("removes shared access on the next request while preserving session and private data", async () => {
    const period = monthlyPlan(home, "2027-01", owner, member);
    await saveBudgetPlan(owner.id, period);
    await auth.api.removeMember({
      headers: owner.headers, body: { organizationId: home, memberIdOrEmail: member.email },
    });
    expect(await auth.api.getSession({ headers: member.headers })).toMatchObject({ user: { id: member.id } });
    expect(await listTasks(member.id, home)).toEqual([expect.objectContaining({ id: memberPersonalId })]);
    expect(await databaseTasks(member.id, sharedId)).toEqual([]);
    await expect(setTaskStatus(member.id, { id: sharedId, status: "DONE" })).rejects.toBeInstanceOf(TaskAccessError);
    await expect(readBudgetPlan(member.id, period)).rejects.toBeInstanceOf(BudgetAccessError);
    expect((await readBudgetPlan(owner.id, period)).formerContributions).toContainEqual(expect.objectContaining({
      participantUserId: member.id, participantName: "Olek testowy", plannedMinor: 150_000n,
    }));
  });
});

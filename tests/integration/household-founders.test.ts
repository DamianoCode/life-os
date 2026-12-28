import "dotenv/config";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { member, organization, user } from "../../src/db/auth-schema";
import { appPool } from "../../src/db/database";
import { auth, authDb, mayCreateHousehold } from "../../src/lib/auth";
import { HOUSEHOLDS_PER_PERSON } from "../../src/lib/auth-options";

const request = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock("next/headers", () => ({ headers: async () => request.headers }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error(`REDIRECT ${url}`); } }));
vi.mock("../../src/lib/mail", () => ({ sendMail: async () => {} }));

const { createHouseholdAction } = await import("../../src/app/actions");
const { householdRightAction } = await import("../../src/modules/registration/app-invitation-actions");
const { issueAppInvitation } = await import("../../src/modules/registration/app-invitations");
const { listFounders, setFounder } = await import("../../src/modules/registration/household-founders");
const { issueInvitationSecret, issueStartToken, signUpWithProof } = await import("../../src/modules/registration/service");

const saved = { open: process.env.REGISTRATION_OPEN, admins: process.env.ADMIN_EMAILS };
const password = randomUUID();
const address = (label: string) => `${label}-${randomUUID()}@example.test`;
const adminEmail = address("admin");

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

async function signIn(email: string) {
  const { headers } = await auth.api.signInEmail({ body: { email, password }, returnHeaders: true });
  const [row] = await authDb.select().from(user).where(eq(user.email, email));
  return { ...row, headers: new Headers({ cookie: headers.getSetCookie().map((entry) => entry.split(";")[0]).join("; ") }) };
}
type Account = Awaited<ReturnType<typeof signIn>>;

let admin: Account;
let home: string;

/** An account from an invitation to the administrator's household, already a member of it. */
async function guest() {
  const email = address("gosc");
  const invitation = await auth.api.createInvitation({ headers: admin.headers, body: { organizationId: home, email, role: "member" } });
  const invitationSecret = await issueInvitationSecret(invitation.id, email, new Date(invitation.expiresAt));
  expect(await signUpWithProof({ name: "Gość", password, invitationId: invitation.id, invitationSecret })).toMatchObject({ ok: true });
  const account = await signIn(email);
  await auth.api.acceptInvitation({ headers: account.headers, body: { invitationId: invitation.id } });
  return account;
}

/** An account from an administrator's invitation to the app. */
async function invitedToApp() {
  const issued = await issueAppInvitation(admin, address("aplikacja"));
  if (!issued.ok) throw new Error(issued.reason);
  expect(await signUpWithProof({ name: "Zaproszona", password, appInvitationSecret: issued.secret })).toMatchObject({ ok: true });
  return signIn(issued.email);
}

/** Straight to Better Auth over HTTP, as a script would. */
async function create({ headers }: Account, body: object = {}) {
  const base = process.env.BETTER_AUTH_URL!;
  const response = await auth.handler(new Request(`${base}/api/auth/organization/create`, {
    method: "POST", headers: { cookie: headers.get("cookie")!, origin: base, "content-type": "application/json" },
    body: JSON.stringify({ name: "Nowy dom", slug: `dom-${randomUUID()}`, ...body }),
  }));
  return { status: response.status, body: await response.json() as { code?: string } };
}

const fromForm = async (account: Account) => {
  request.headers = account.headers;
  return createHouseholdAction({}, form({ name: "Dom z formularza" })).catch((error: Error) => error.message);
};
const homesOf = async ({ id }: Account) => (await authDb.select().from(member).where(eq(member.userId, id))).length;
const refused = { status: 403, body: { code: "YOU_ARE_NOT_ALLOWED_TO_CREATE_A_NEW_ORGANIZATION" } };

beforeAll(async () => {
  Object.assign(process.env, { REGISTRATION_OPEN: "", ADMIN_EMAILS: adminEmail });
  await signUpWithProof({ name: "Admin", password, startToken: await issueStartToken(adminEmail) });
  admin = await signIn(adminEmail);
  home = (await auth.api.createOrganization({ headers: admin.headers, body: { name: "Dom admina", slug: randomUUID() } }))!.id;
});
beforeEach(() => { process.env.REGISTRATION_OPEN = ""; });
afterAll(async () => {
  for (const [name, value] of [["REGISTRATION_OPEN", saved.open], ["ADMIN_EMAILS", saved.admins]] as const) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  await Promise.all([appPool.end(), authDb.$client.end()]);
});

describe("who may start a household", () => {
  it("not an account from an invitation to someone's household: not over HTTP, not in the form, not on the server", async () => {
    const account = await guest();
    expect(await create(account)).toMatchObject(refused);
    expect(await create(account, { userId: admin.id })).toMatchObject(refused);
    expect(await fromForm(account)).toEqual({ error: expect.stringContaining("administrator") });
    await expect(auth.api.createOrganization({ headers: account.headers, body: { name: "Dom", slug: randomUUID() } })).rejects.toMatchObject({ statusCode: 403 });
    expect(await homesOf(account)).toBe(1);
    // Nor by leaving the household it was invited to.
    await auth.api.leaveOrganization({ headers: account.headers, body: { organizationId: home } });
    expect(await create(account)).toMatchObject(refused);
  });

  it("an account from an administrator's invitation, also long after the invitation is gone", async () => {
    const account = await invitedToApp();
    expect(account.canCreateHouseholds).toBe(true);
    expect((await create(account)).status).toBe(200);
    expect(await fromForm(account)).toMatch(/^REDIRECT \/\?dom=/);
    expect(await homesOf(account)).toBe(2);
  });

  it("an administrator, only while on ADMIN_EMAILS", async () => {
    expect(admin.canCreateHouseholds).toBe(false);
    expect(await mayCreateHousehold(admin)).toBe(true);
    process.env.ADMIN_EMAILS = "";
    try {
      expect(await mayCreateHousehold(admin)).toBe(false);
    } finally {
      process.env.ADMIN_EMAILS = adminEmail;
    }
  });

  it("everyone while registration is open, without keeping the right", async () => {
    process.env.REGISTRATION_OPEN = "true";
    const email = address("otwarta");
    await auth.api.signUpEmail({ body: { name: "Otwarta", email, password } });
    const account = await signIn(email);
    expect((await create(account)).status).toBe(200);
    process.env.REGISTRATION_OPEN = "";
    expect(await create(account)).toMatchObject(refused);
  });

  it("nobody by asking for it in the sign-up or profile request, and the browser never learns of it", async () => {
    process.env.REGISTRATION_OPEN = "true";
    const email = address("sprytna");
    await auth.api.signUpEmail({ body: { name: "Sprytna", email, password, canCreateHouseholds: true } as never }).catch(() => {});
    const [row] = await authDb.select().from(user).where(eq(user.email, email));
    expect(row?.canCreateHouseholds ?? false).toBe(false);
    const account = await guest();
    await auth.api.updateUser({ headers: account.headers, body: { canCreateHouseholds: true } as never }).catch(() => {});
    process.env.REGISTRATION_OPEN = "";
    expect(await mayCreateHousehold(account)).toBe(false);
    expect(JSON.stringify(await auth.api.getSession({ headers: account.headers }))).not.toContain("canCreateHouseholds");
  });

  it(`nobody more than ${HOUSEHOLDS_PER_PERSON} times`, async () => {
    const account = await invitedToApp();
    const homes = Array.from({ length: HOUSEHOLDS_PER_PERSON }, () => randomUUID());
    await authDb.insert(organization).values(homes.map((id) => ({ id, name: "Dom", slug: id, createdAt: new Date() })));
    await authDb.insert(member).values(homes.map((id) => ({ id: randomUUID(), organizationId: id, userId: account.id, role: "owner", createdAt: new Date() })));
    expect((await create(account)).status).toBe(403);
    expect(await fromForm(account)).toEqual({ error: expect.stringContaining(`${HOUSEHOLDS_PER_PERSON} gospodarstw`) });
  });
});

it("does not let many requests at once pass the limit together", async () => {
  const account = await invitedToApp();
  const answers = await Promise.all(Array.from({ length: HOUSEHOLDS_PER_PERSON + 5 }, () => create(account)));
  expect(answers.filter(({ status }) => status === 200)).toHaveLength(HOUSEHOLDS_PER_PERSON);
  expect(await homesOf(account)).toBe(HOUSEHOLDS_PER_PERSON);
}, 30_000);

describe("the administrator's list", () => {
  it("gives the right and takes it back; households already there stay", async () => {
    const account = await guest();
    const listed = async () => (await listFounders(admin))!.some(({ email }) => email === account.email);
    request.headers = admin.headers;
    expect(await listed()).toBe(false);
    expect(await householdRightAction({}, form({ email: ` ${account.email.toUpperCase()} `, intent: "allow" }))).toEqual({ notice: expect.stringContaining("może teraz") });
    expect(await householdRightAction({}, form({ email: account.email, intent: "allow" }))).toEqual({ notice: expect.stringContaining("już może") });
    expect(await listed()).toBe(true);
    expect((await create(account)).status).toBe(200);

    expect(await householdRightAction({}, form({ email: account.email, intent: "revoke" }))).toEqual({ notice: expect.stringContaining("Obecne działają dalej") });
    expect(await listed()).toBe(false);
    expect(await create(account)).toMatchObject(refused);
    expect(await homesOf(account)).toBe(2);
  });

  it("says when the address has no account", async () => {
    request.headers = admin.headers;
    expect(await householdRightAction({}, form({ email: address("nikt"), intent: "allow" }))).toEqual({ error: expect.stringContaining("nie ma jeszcze konta") });
    expect(await householdRightAction({}, form({ email: "to nie adres", intent: "allow" }))).toEqual({ error: expect.stringContaining("Sprawdź adres") });
  });

  it("belongs to administrators only", async () => {
    const [account, other] = [await invitedToApp(), await guest()];
    for (const headers of [account.headers, new Headers()]) {
      request.headers = headers;
      expect(await householdRightAction({}, form({ email: other.email, intent: "allow" }))).toEqual({ error: expect.stringContaining("administrator") });
    }
    expect(await listFounders(account)).toBeUndefined();
    expect(await setFounder(account, other.email, true)).toEqual({ ok: false, reason: "forbidden" });
    expect(await mayCreateHousehold(other)).toBe(false);
  });
});

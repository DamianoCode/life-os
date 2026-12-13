import "dotenv/config";
import { randomUUID } from "node:crypto";
import { createEmailVerificationToken, isAPIError } from "better-auth/api";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { invitation, user } from "../../src/db/auth-schema";
import { auth, authDb } from "../../src/lib/auth";
import { requiredEnv } from "../../src/lib/env";

const saved = { open: process.env.REGISTRATION_OPEN, emails: process.env.REGISTRATION_EMAILS };

function setRegistration(open: boolean, emails = "") {
  process.env.REGISTRATION_OPEN = open ? "true" : "";
  process.env.REGISTRATION_EMAILS = emails;
}

const address = (label: string) => `${label}-${randomUUID()}@example.test`;

async function signUp(email: string, password = randomUUID()) {
  const result = await auth.api.signUpEmail({ body: { name: "Osoba testowa", email, password }, returnHeaders: true });
  const cookie = result.headers.getSetCookie().map((entry) => entry.split(";")[0]).join("; ");
  return { headers: new Headers({ cookie }), id: result.response.user.id, password };
}

/** The refusal as a client sees it: status and body, nothing else. */
async function refusal(email: string) {
  try {
    await signUp(email);
  } catch (error) {
    if (!isAPIError(error)) throw error;
    return { status: error.statusCode, body: error.body };
  }
  throw new Error(`Sign-up for ${email} was not refused`);
}

const denied = { status: 403, body: { code: "REGISTRATION_NOT_ALLOWED", message: "Registration requires a household invitation" } };

describe("registration only by invitation, with Better Auth and PostgreSQL", () => {
  let owner: Awaited<ReturnType<typeof signUp>>;
  let householdId: string;

  async function invite(email: string) {
    const created = await auth.api.createInvitation({
      headers: owner.headers, body: { organizationId: householdId, email, role: "member", resend: true },
    });
    return created.id;
  }

  beforeAll(async () => {
    setRegistration(true);
    owner = await signUp(address("owner"));
    const household = await auth.api.createOrganization({
      headers: owner.headers, body: { name: "Dom rejestracji", slug: randomUUID() },
    });
    if (!household) throw new Error("Household not created");
    householdId = household.id;
  });

  afterEach(() => setRegistration(false));

  afterAll(() => {
    process.env.REGISTRATION_OPEN = saved.open;
    process.env.REGISTRATION_EMAILS = saved.emails;
  });

  it("refuses an address without an invitation", async () => {
    setRegistration(false);
    expect(await refusal(address("obcy"))).toEqual(denied);
  });

  it("accepts the invited address, in any letter case", async () => {
    setRegistration(false);
    const email = address("zaproszona");
    await invite(email);
    const member = await signUp(email.toUpperCase());
    const [row] = await authDb.select({ email: user.email }).from(user).where(eq(user.id, member.id));
    expect(row.email).toBe(email);
  });

  it("refuses another address than the invited one", async () => {
    setRegistration(false);
    await invite(address("zaproszona"));
    expect(await refusal(address("inna"))).toEqual(denied);
  });

  it("refuses expired, canceled and already accepted invitations", async () => {
    setRegistration(false);
    for (const change of [
      { expiresAt: new Date(Date.now() - 60_000) },
      { status: "canceled" },
      { status: "rejected" },
      { status: "accepted" },
    ]) {
      const email = address("nieaktualna");
      const id = await invite(email);
      await authDb.update(invitation).set(change).where(eq(invitation.id, id));
      expect(await refusal(email), JSON.stringify(change)).toEqual(denied);
    }
  });

  it("accepts a start-list address without an invitation, in any letter case", async () => {
    const email = address("wlasciciel");
    setRegistration(false, ` other@example.test , ${email.toUpperCase()} `);
    await expect(signUp(email)).resolves.toMatchObject({ id: expect.any(String) });
  });

  it("answers an address with an account exactly like a stranger, even when it is invited", async () => {
    setRegistration(false);
    const existing = address("istniejaca");
    setRegistration(true);
    await signUp(existing);
    setRegistration(false);
    await invite(existing);
    expect(await refusal(existing)).toEqual(denied);
    expect(await refusal(existing.toUpperCase())).toEqual(denied);
    expect(await refusal(address("obcy"))).toEqual(denied);
  });

  it("guards every user insert, not only the sign-up route", async () => {
    setRegistration(false);
    const context = await auth.$context;
    const email = address("bez-trasy");
    await expect(context.internalAdapter.createUser({ email, name: "Bez trasy", emailVerified: false }, { method: "email-password" }))
      .rejects.toMatchObject({ statusCode: 403, body: { code: "REGISTRATION_NOT_ALLOWED" } });
    expect(await authDb.select().from(user).where(eq(user.email, email))).toEqual([]);
  });

  it("keeps working for existing accounts: sign-in and a new household", async () => {
    setRegistration(false);
    const [row] = await authDb.select({ email: user.email }).from(user).where(eq(user.id, owner.id));
    const signedIn = await auth.api.signInEmail({ body: { email: row.email, password: owner.password } });
    expect(signedIn.user.id).toBe(owner.id);
    await expect(auth.api.createOrganization({
      headers: owner.headers, body: { name: "Drugi dom", slug: randomUUID() },
    })).resolves.toMatchObject({ id: expect.any(String) });
  });

  it("the mailbox owner opening a verification link the intruder requested does not verify the intruder's account", async () => {
    setRegistration(false);
    const email = address("klik");
    const invitationId = await invite(email);
    const intruder = await signUp(email);
    // The same token the verification mail carries (sendVerificationEmail for the intruder's session).
    const token = await createEmailVerificationToken(requiredEnv("BETTER_AUTH_SECRET"), email, undefined, 60, { userId: intruder.id });

    // Opened in the mailbox owner's browser: no session, or another account's session.
    await expect(auth.api.verifyEmail({ query: { token } })).rejects.toMatchObject({ statusCode: 403 });
    await expect(auth.api.verifyEmail({ headers: owner.headers, query: { token } })).rejects.toMatchObject({ statusCode: 403 });
    const [row] = await authDb.select({ verified: user.emailVerified }).from(user).where(eq(user.id, intruder.id));
    expect(row.verified).toBe(false);
    await expect(auth.api.acceptInvitation({ headers: intruder.headers, body: { invitationId } }))
      .rejects.toMatchObject({ statusCode: 403 });

    // Within the account's own session the link works as before.
    await auth.api.verifyEmail({ headers: intruder.headers, query: { token } });
    const [after] = await authDb.select({ verified: user.emailVerified }).from(user).where(eq(user.id, intruder.id));
    expect(after.verified).toBe(true);
  });

  it("an invited address taken by someone without the mailbox is recovered by a password reset", async () => {
    setRegistration(false);
    const email = address("przejeta");
    const invitationId = await invite(email);
    const intruder = await signUp(email);

    // The intruder cannot accept: the address is not verified, and only its mailbox can verify it.
    await expect(auth.api.acceptInvitation({ headers: intruder.headers, body: { invitationId } }))
      .rejects.toMatchObject({ statusCode: 403 });
    // The rightful owner cannot sign up on the same address...
    expect(await refusal(email)).toEqual(denied);

    // ...but "Nie pamiętam hasła" sends a reset link to that mailbox. Same token the e-mail carries.
    const token = randomUUID();
    const context = await auth.$context;
    await context.internalAdapter.createVerificationValue({
      identifier: `reset-password:${token}`, value: intruder.id, expiresAt: new Date(Date.now() + 60_000),
    });
    const newPassword = randomUUID();
    await auth.api.resetPassword({ body: { token, newPassword } });

    expect(await auth.api.getSession({ headers: intruder.headers })).toBeNull();
    await expect(auth.api.signInEmail({ body: { email, password: intruder.password } }))
      .rejects.toMatchObject({ statusCode: 401 });
    const owned = await auth.api.signInEmail({ body: { email, password: newPassword } });
    expect(owned.user.id).toBe(intruder.id);
  });
});

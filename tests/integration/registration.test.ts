import "dotenv/config";
import { randomUUID } from "node:crypto";
import { isAPIError } from "better-auth/api";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { invitation, user, verification } from "../../src/db/auth-schema";
import { auth, authDb } from "../../src/lib/auth";
import { withRegistrationProof } from "../../src/lib/registration";
import { issueStartToken, signUpWithProof, startTokenEmail } from "../../src/modules/registration/service";

const saved = { open: process.env.REGISTRATION_OPEN, emails: process.env.REGISTRATION_EMAILS };

function setRegistration(open: boolean, emails = "") {
  process.env.REGISTRATION_OPEN = open ? "true" : "";
  process.env.REGISTRATION_EMAILS = emails;
}

const address = (label: string) => `${label}-${randomUUID()}@example.test`;

/** A sign-up as the public endpoint sees it: an HTTP request through Better Auth's router. */
async function publicSignUp(body: Record<string, unknown>) {
  const baseURL = String(process.env.BETTER_AUTH_URL);
  const response = await auth.handler(new Request(`${baseURL}/api/auth/sign-up/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: baseURL },
    body: JSON.stringify(body),
  }));
  return { status: response.status, body: await response.json() as unknown };
}

async function openSignUp(email: string, password = randomUUID()) {
  const before = { ...process.env };
  process.env.REGISTRATION_OPEN = "true";
  try {
    const result = await auth.api.signUpEmail({ body: { name: "Osoba testowa", email, password }, returnHeaders: true });
    const cookie = result.headers.getSetCookie().map((entry) => entry.split(";")[0]).join("; ");
    return { headers: new Headers({ cookie }), id: result.response.user.id, password };
  } finally {
    process.env.REGISTRATION_OPEN = before.REGISTRATION_OPEN;
  }
}

async function userRow(email: string) {
  const [row] = await authDb.select().from(user).where(eq(user.email, email));
  return row;
}

const denied = { status: 403, body: { code: "REGISTRATION_NOT_ALLOWED", message: "Registration requires an invitation link" } };

describe("registration needs the e-mailed link, with Better Auth and PostgreSQL", () => {
  let owner: Awaited<ReturnType<typeof openSignUp>>;
  let householdId: string;

  async function invite(email: string) {
    const created = await auth.api.createInvitation({
      headers: owner.headers, body: { organizationId: householdId, email, role: "member", resend: true },
    });
    return created.id;
  }

  beforeAll(async () => {
    setRegistration(false);
    owner = await openSignUp(address("owner"));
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

  describe("the public endpoint, without a proof", () => {
    it("refuses an invited address, a start-list address, an account and a stranger alike", async () => {
      const invited = address("zaproszona");
      await invite(invited);
      const existing = address("istniejaca");
      await openSignUp(existing);
      const start = address("start");
      setRegistration(false, start);
      for (const email of [invited, start, existing, existing.toUpperCase(), address("obcy")]) {
        expect(await publicSignUp({ name: "Ktoś", email, password: randomUUID() }), email).toEqual(denied);
      }
      expect(await userRow(invited)).toBeUndefined();
      expect(await userRow(start)).toBeUndefined();
    });

    it("gives no invitation oracle: a bad body gets the same answer for an invited address and a stranger", async () => {
      const invited = address("zaproszona");
      await invite(invited);
      const stranger = address("obcy");
      const bodies = (email: string) => [
        { name: "Ktoś", email: ` ${email} `, password: "haslo-testowe-12345" },
        { name: "Ktoś", email, password: "krotkie" },
        { name: "Ktoś", email, password: "x".repeat(200) },
        { email, password: "haslo-testowe-12345" },
        { name: "Ktoś", email, password: 123456789012345 },
      ];
      const invitedAnswers = await Promise.all(bodies(invited).map(publicSignUp));
      const strangerAnswers = await Promise.all(bodies(stranger).map(publicSignUp));
      expect(invitedAnswers).toEqual(strangerAnswers);
      for (const answer of invitedAnswers) expect(answer).toEqual(denied);
    });
  });

  describe("with an invitation link", () => {
    it("creates an account for the invited address, which comes from the invitation, not the form", async () => {
      const email = address("zaproszona");
      const invitationId = await invite(email.toUpperCase());
      const result = await signUpWithProof({ name: "Ola", password: randomUUID(), invitationId, email: address("inny") });
      expect(result).toEqual({ ok: true, email });
      expect(await userRow(email)).toMatchObject({ emailVerified: false });
    });

    it("an owner who registers an address they invited does not see other households' invitations to it", async () => {
      // The inviting owner knows the invitation id too. The account must not count as confirmed for that address.
      const email = address("cudza");
      const invitationId = await invite(email);
      const password = randomUUID();
      expect(await signUpWithProof({ name: "Podszyty", password, invitationId })).toEqual({ ok: true, email });
      const other = await openSignUp(address("inny-wlasciciel"));
      const otherHousehold = await auth.api.createOrganization({ headers: other.headers, body: { name: "Inny dom", slug: randomUUID() } });
      await auth.api.createInvitation({
        headers: other.headers, body: { organizationId: otherHousehold!.id, email, role: "member" },
      });
      const signedIn = await auth.api.signInEmail({ body: { email, password }, returnHeaders: true });
      const headers = new Headers({ cookie: signedIn.headers.getSetCookie().map((entry) => entry.split(";")[0]).join("; ") });
      await expect(auth.api.listUserInvitations({ headers })).rejects.toMatchObject({ statusCode: 403 });
    });

    it("refuses an unknown id and expired, canceled, rejected or accepted invitations", async () => {
      expect(await signUpWithProof({ name: "Ola", password: randomUUID(), invitationId: "nieznane" }))
        .toEqual({ ok: false, reason: "denied" });
      for (const change of [
        { expiresAt: new Date(Date.now() - 60_000) },
        { status: "canceled" },
        { status: "rejected" },
        { status: "accepted" },
      ]) {
        const email = address("nieaktualna");
        const invitationId = await invite(email);
        await authDb.update(invitation).set(change).where(eq(invitation.id, invitationId));
        expect(await signUpWithProof({ name: "Ola", password: randomUUID(), invitationId }), JSON.stringify(change))
          .toEqual({ ok: false, reason: "denied" });
        expect(await userRow(email)).toBeUndefined();
      }
    });

    it("tells the link holder that the invited address already has an account", async () => {
      const email = address("istniejaca");
      await openSignUp(email);
      const invitationId = await invite(email);
      expect(await signUpWithProof({ name: "Ola", password: randomUUID(), invitationId })).toEqual({ ok: false, reason: "exists" });
    });

    it("rechecks the proof where the user is written: a stale invitation is refused there", async () => {
      const email = address("w-trakcie");
      const invitationId = await invite(email);
      await authDb.update(invitation).set({ status: "canceled" }).where(eq(invitation.id, invitationId));
      // An invitation canceled after the server checked it: the database hook still refuses.
      await expect(withRegistrationProof({ kind: "invitation", invitationId, email }, () => auth.api.signUpEmail({
        body: { name: "Ola", email, password: randomUUID() },
      }))).rejects.toMatchObject({ statusCode: 403, body: { code: "REGISTRATION_NOT_ALLOWED" } });
      expect(await userRow(email)).toBeUndefined();
    });
  });

  describe("with a start link", () => {
    it("is issued only for a start-list address without an account", async () => {
      const start = address("wlasciciel");
      const existing = address("istniejaca");
      await openSignUp(existing);
      setRegistration(false, `${start.toUpperCase()}, ${existing}`);
      expect(await issueStartToken(address("obcy"))).toBeUndefined();
      expect(await issueStartToken(existing)).toBeUndefined();
      expect(await issueStartToken(` ${start.toUpperCase()} `)).toEqual(expect.any(String));
    });

    it("creates the account once; the token is stored hashed and is spent with the account", async () => {
      const start = address("wlasciciel");
      setRegistration(false, start);
      const token = await issueStartToken(start);
      if (!token) throw new Error("No start token");
      const [stored] = await authDb.select().from(verification).where(eq(verification.value, start));
      expect(stored.identifier).not.toContain(token);
      expect(await startTokenEmail(token)).toBe(start);

      // A refused attempt (bad password) does not spend it.
      expect(await signUpWithProof({ name: "Iga", password: "krotkie", startToken: token })).toEqual({ ok: false, reason: "password" });
      const attempts = await Promise.all([1, 2, 3].map(() => signUpWithProof({ name: "Iga", password: randomUUID(), startToken: token })));
      expect(attempts.filter((result) => result.ok)).toEqual([{ ok: true, email: start }]);
      expect(await userRow(start)).toMatchObject({ emailVerified: true });
      expect(await startTokenEmail(token)).toBeUndefined();
      expect(await signUpWithProof({ name: "Iga", password: randomUUID(), startToken: token })).toEqual({ ok: false, reason: "denied" });
    });

    it("refuses an expired token, a made-up one, and one whose address left the start list", async () => {
      const expiring = address("wygasly");
      const removed = address("usuniety");
      setRegistration(false, `${expiring},${removed}`);
      const expired = await issueStartToken(expiring);
      const orphaned = await issueStartToken(removed);
      await authDb.update(verification).set({ expiresAt: new Date(Date.now() - 60_000) }).where(eq(verification.value, expiring));
      setRegistration(false, expiring);
      for (const startToken of [expired, orphaned, "x".repeat(43), "za-krotki"]) {
        expect(await signUpWithProof({ name: "Iga", password: randomUUID(), startToken }), String(startToken))
          .toEqual({ ok: false, reason: "denied" });
      }
      expect(await userRow(expiring)).toBeUndefined();
      expect(await userRow(removed)).toBeUndefined();
    });

    it("cannot be used for another address than the one it was sent to", async () => {
      const start = address("wlasciciel");
      const other = address("inny");
      setRegistration(false, `${start},${other}`);
      const token = await issueStartToken(start);
      if (!token) throw new Error("No start token");
      await expect(withRegistrationProof({ kind: "start", token, email: other }, () => auth.api.signUpEmail({
        body: { name: "Iga", email: other, password: randomUUID() },
      }))).rejects.toMatchObject({ statusCode: 403 });
      expect(await userRow(other)).toBeUndefined();
      expect(await startTokenEmail(token)).toBe(start);
    });
  });

  describe("other paths and existing accounts", () => {
    it("guards every user insert, not only the sign-up route", async () => {
      const context = await auth.$context;
      const email = address("bez-trasy");
      await expect(context.internalAdapter.createUser({ email, name: "Bez trasy", emailVerified: false }, { method: "email-password" }))
        .rejects.toMatchObject({ statusCode: 403, body: { code: "REGISTRATION_NOT_ALLOWED" } });
      expect(await userRow(email)).toBeUndefined();
    });

    it("refuses changing the e-mail through /update-user", async () => {
      const email = address("zmiana");
      const account = await openSignUp(email);
      await expect(auth.api.updateUser({ headers: account.headers, body: { email: address("nowy") } as never }))
        .rejects.toMatchObject({ statusCode: 400 });
      expect(await userRow(email)).toMatchObject({ id: account.id });
    });

    it("keeps working for existing accounts: sign-in and a new household", async () => {
      const [row] = await authDb.select({ email: user.email }).from(user).where(eq(user.id, owner.id));
      const signedIn = await auth.api.signInEmail({ body: { email: row.email, password: owner.password } });
      expect(signedIn.user.id).toBe(owner.id);
      await expect(auth.api.createOrganization({
        headers: owner.headers, body: { name: "Drugi dom", slug: randomUUID() },
      })).resolves.toMatchObject({ id: expect.any(String) });
    });

    it("an account on the invited address without the link cannot find or accept the invitation", async () => {
      const email = address("bez-linku");
      // An account made before registration closed, or by someone who only knew the address while it was open.
      const intruder = await openSignUp(email);
      await invite(email);
      await expect(auth.api.listUserInvitations({ headers: intruder.headers })).rejects.toMatchObject({ statusCode: 403 });
      for (const invitationId of ["zgadniete", randomUUID().replaceAll("-", "")]) {
        await expect(auth.api.acceptInvitation({ headers: intruder.headers, body: { invitationId } }))
          .rejects.toMatchObject({ statusCode: 400 });
      }
    });

    it("a password reset still takes an account back for the mailbox owner", async () => {
      const email = address("przejeta");
      const intruder = await openSignUp(email);
      const token = randomUUID();
      const context = await auth.$context;
      await context.internalAdapter.createVerificationValue({
        identifier: `reset-password:${token}`, value: intruder.id, expiresAt: new Date(Date.now() + 60_000),
      });
      const newPassword = randomUUID();
      await auth.api.resetPassword({ body: { token, newPassword } });

      expect(await auth.api.getSession({ headers: intruder.headers })).toBeNull();
      const stale = await auth.api.signInEmail({ body: { email, password: intruder.password } }).catch((error: unknown) => error);
      expect(isAPIError(stale) && stale.statusCode).toBe(401);
      const owned = await auth.api.signInEmail({ body: { email, password: newPassword } });
      expect(owned.user.id).toBe(intruder.id);
    });
  });
});

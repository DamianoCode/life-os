import "dotenv/config";
import { randomUUID } from "node:crypto";
import { createEmailVerificationToken, isAPIError } from "better-auth/api";
import { Client } from "pg";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { invitation, user, verification } from "../../src/db/auth-schema";
import { auth, authDb, revokeInvitationSecrets } from "../../src/lib/auth";
import { requiredEnv } from "../../src/lib/env";
import { withRegistrationProof } from "../../src/lib/registration";
import {
  issueInvitationSecret, issueStartToken, signUpWithProof, START_LINKS_PER_WINDOW, startLinkLimiterSize, startLinkWanted, startTokenEmail,
} from "../../src/modules/registration/service";

const saved = { open: process.env.REGISTRATION_OPEN, emails: process.env.ADMIN_EMAILS };

/** `emails`: the administrators (ADMIN_EMAILS), whose addresses may get a start link. */
function setRegistration(open: boolean, emails = "") {
  process.env.REGISTRATION_OPEN = open ? "true" : "";
  process.env.ADMIN_EMAILS = emails;
}

const address = (label: string) => `${label}-${randomUUID()}@example.test`;

/** Starting a household needs a right of its own (household-founders.test.ts); here it is only a setting for the invitations. */
async function openHousehold(headers: Headers, name: string) {
  const before = process.env.REGISTRATION_OPEN;
  process.env.REGISTRATION_OPEN = "true";
  try {
    const created = await auth.api.createOrganization({ headers, body: { name, slug: randomUUID() } });
    if (!created) throw new Error("Household not created");
    return created;
  } finally {
    process.env.REGISTRATION_OPEN = before;
  }
}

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

  /** What the invite action does: the invitation plus its e-mailed sign-up secret. Returns the id (the owner sees it). */
  async function invite(email: string) {
    return (await inviteWithSecret(email)).invitationId;
  }

  async function inviteWithSecret(email: string, headers = owner.headers, organizationId = householdId) {
    const created = await auth.api.createInvitation({
      headers, body: { organizationId, email, role: "member", resend: true },
    });
    const invitationSecret = await issueInvitationSecret(created.id, created.email, new Date(created.expiresAt));
    return { invitationId: created.id, invitationSecret };
  }

  /** What canceling does: the invitation stops being pending and its sign-up secret is deleted. */
  async function cancel(invitationId: string) {
    const canceled = await authDb.update(invitation).set({ status: "canceled" }).where(eq(invitation.id, invitationId))
      .returning({ id: invitation.id, email: invitation.email });
    await revokeInvitationSecrets(canceled);
  }

  beforeAll(async () => {
    setRegistration(false);
    owner = await openSignUp(address("owner"));
    householdId = (await openHousehold(owner.headers, "Dom rejestracji")).id;
  });

  afterEach(() => setRegistration(false));

  afterAll(() => {
    process.env.REGISTRATION_OPEN = saved.open;
    process.env.ADMIN_EMAILS = saved.emails;
  });

  describe("the public endpoint, without a proof", () => {
    it("refuses an invited address, an administrator's address, an account and a stranger alike", async () => {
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
    it("creates a confirmed account for the invited address, which comes from the invitation, not the form", async () => {
      const email = address("zaproszona");
      const link = await inviteWithSecret(email.toUpperCase());
      const result = await signUpWithProof({ name: "Ola", password: randomUUID(), ...link, email: address("inny") });
      expect(result).toEqual({ ok: true, email });
      expect(await userRow(email)).toMatchObject({ emailVerified: true });
    });

    it("the invitation id alone (all the inviting owner knows) creates no account, in either household", async () => {
      const email = address("cudza");
      const ours = await inviteWithSecret(email);
      const other = await openSignUp(address("inny-wlasciciel"));
      const otherHousehold = await openHousehold(other.headers, "Inny dom");
      const theirs = await inviteWithSecret(email, other.headers, otherHousehold!.id);
      for (const invitationId of [ours.invitationId, theirs.invitationId]) {
        expect(await signUpWithProof({ name: "Podszyty", password: randomUUID(), invitationId })).toEqual({ ok: false, reason: "denied" });
        // Nor another invitation's secret, nor a made-up one.
        for (const invitationSecret of [invitationId === ours.invitationId ? theirs.invitationSecret : ours.invitationSecret, "x".repeat(43)]) {
          expect(await signUpWithProof({ name: "Podszyty", password: randomUUID(), invitationId, invitationSecret }))
            .toEqual({ ok: false, reason: "denied" });
        }
      }
      expect(await userRow(email)).toBeUndefined();
      // The recipient's own link still works.
      expect(await signUpWithProof({ name: "Ola", password: randomUUID(), ...theirs })).toMatchObject({ ok: true });
    });

    it("a secret creates one account; resending the invitation replaces the secret", async () => {
      const email = address("ponowiona");
      const first = await inviteWithSecret(email);
      const second = await inviteWithSecret(email);
      expect(second.invitationId).toBe(first.invitationId);
      expect(await signUpWithProof({ name: "Ola", password: randomUUID(), ...first })).toEqual({ ok: false, reason: "denied" });
      expect(await signUpWithProof({ name: "Ola", password: randomUUID(), ...second })).toEqual({ ok: true, email });
      // Used up: the second try stops at the existing account (the link holder may learn that), the secret row is gone.
      expect(await signUpWithProof({ name: "Ola", password: randomUUID(), ...second })).toEqual({ ok: false, reason: "exists" });
      expect(await authDb.select().from(verification).where(eq(verification.value, `${second.invitationId}:${email}`))).toEqual([]);
    });

    it("refuses expired, canceled, rejected or accepted invitations", async () => {
      for (const change of [
        { expiresAt: new Date(Date.now() - 60_000) },
        { status: "canceled" },
        { status: "rejected" },
        { status: "accepted" },
      ]) {
        const email = address("nieaktualna");
        const link = await inviteWithSecret(email);
        await authDb.update(invitation).set(change).where(eq(invitation.id, link.invitationId));
        expect(await signUpWithProof({ name: "Ola", password: randomUUID(), ...link }), JSON.stringify(change))
          .toEqual({ ok: false, reason: "denied" });
        expect(await userRow(email)).toBeUndefined();
      }
    });

    it("tells the link holder that the invited address already has an account", async () => {
      const email = address("istniejaca");
      await openSignUp(email);
      const link = await inviteWithSecret(email);
      expect(await signUpWithProof({ name: "Ola", password: randomUUID(), ...link })).toEqual({ ok: false, reason: "exists" });
    });

    it("an invitation canceled after the server checked it is refused where the user is written", async () => {
      const email = address("w-trakcie");
      const { invitationId, invitationSecret } = await inviteWithSecret(email);
      await cancel(invitationId);
      await expect(withRegistrationProof({ kind: "invitation", invitationId, secret: invitationSecret, email }, () => auth.api.signUpEmail({
        body: { name: "Ola", email, password: randomUUID() },
      }))).rejects.toMatchObject({ statusCode: 403, body: { code: "REGISTRATION_NOT_ALLOWED" } });
      expect(await userRow(email)).toBeUndefined();
    });

    it("more parallel sign-ups than the auth pool has connections all finish", async () => {
      const links = await Promise.all(Array.from({ length: 12 }, () => inviteWithSecret(address("rownolegla"))));
      const started = Date.now();
      const results = await Promise.all(links.map((link) => signUpWithProof({ name: "Ola", password: randomUUID(), ...link })));
      expect(results.every((result) => result.ok)).toBe(true);
      expect(Date.now() - started).toBeLessThan(9_000);
    }, 30_000);
  });

  describe("the proof in AsyncLocalStorage", () => {
    it("does not leak to a public sign-up running while a proven one is paused", async () => {
      const email = address("izolacja");
      const link = await inviteWithSecret(email);
      const paused = Promise.withResolvers<void>();
      const entered = Promise.withResolvers<void>();
      const proven = withRegistrationProof({ kind: "invitation", invitationId: link.invitationId, secret: link.invitationSecret, email }, async () => {
        entered.resolve();
        await paused.promise;
        return auth.api.signUpEmail({ body: { name: "Ola", email, password: randomUUID() } });
      });
      await entered.promise;
      expect(await publicSignUp({ name: "Obcy", email, password: "haslo-testowe-12345" })).toEqual(denied);
      paused.resolve();
      await expect(proven).resolves.toMatchObject({ user: { email } });
    });
  });

  describe("with a start link", () => {
    it("is issued only for an administrator's address (ADMIN_EMAILS) without an account", async () => {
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

    it("a failure after the token is spent rolls the spending back, so the same link works again", async () => {
      const start = address("wycofanie");
      setRegistration(false, start);
      const token = await issueStartToken(start);
      if (!token) throw new Error("No start token");
      // Fail the credential insert that follows the user insert (and the token's consumption) in the same transaction.
      const name = `test_fail_${randomUUID().replaceAll("-", "")}`;
      const admin = new Client({ connectionString: requiredEnv("MIGRATION_DATABASE_URL") });
      await admin.connect();
      try {
        await admin.query(`create function ${name}() returns trigger language plpgsql as $$ begin
          if exists (select 1 from "user" where id = new.user_id and email = '${start}') then raise exception 'forced failure'; end if;
          return new; end $$`);
        await admin.query(`create trigger ${name} before insert on account for each row execute function ${name}()`);
        await expect(signUpWithProof({ name: "Iga", password: randomUUID(), startToken: token })).rejects.toThrow();
      } finally {
        await admin.query(`drop trigger if exists ${name} on account`);
        await admin.query(`drop function if exists ${name}()`);
        await admin.end();
      }
      expect(await userRow(start)).toBeUndefined();
      expect(await startTokenEmail(token)).toBe(start);
      expect(await signUpWithProof({ name: "Iga", password: randomUUID(), startToken: token })).toEqual({ ok: true, email: start });
    });

    it("the start form takes a send slot only for administrators' addresses, three per address", async () => {
      const listed = address("limit");
      setRegistration(false, "");
      const before = startLinkLimiterSize();
      expect(startLinkWanted(listed)).toBe(false);
      setRegistration(false, listed);
      for (let i = 0; i < 50; i += 1) expect(startLinkWanted(address("obcy"))).toBe(false);
      expect(startLinkLimiterSize()).toBe(before);
      const answers = Array.from({ length: START_LINKS_PER_WINDOW + 2 }, () => startLinkWanted(listed.toUpperCase()));
      expect(answers).toEqual([true, true, true, false, false]);
      expect(startLinkLimiterSize()).toBe(before + 1);
    });

    it("refuses an expired token, a made-up one, and one whose address left ADMIN_EMAILS", async () => {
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

    it("an e-mail verification link from an earlier version no longer confirms the address", async () => {
      const email = address("stary-link");
      const account = await openSignUp(email);
      const token = await createEmailVerificationToken(requiredEnv("BETTER_AUTH_SECRET"), email, undefined, 3600, { userId: account.id });
      const baseURL = requiredEnv("BETTER_AUTH_URL");
      const response = await auth.handler(new Request(`${baseURL}/api/auth/verify-email?token=${token}`));
      expect(response.status).toBe(404);
      expect(await userRow(email)).toMatchObject({ emailVerified: false });
    });

    it("refuses changing the e-mail through /update-user", async () => {
      const email = address("zmiana");
      const account = await openSignUp(email);
      await expect(auth.api.updateUser({ headers: account.headers, body: { email: address("nowy") } as never }))
        .rejects.toMatchObject({ statusCode: 400 });
      expect(await userRow(email)).toMatchObject({ id: account.id });
    });

    it("keeps working for existing accounts: sign-in and, with the right to it, a new household", async () => {
      const [row] = await authDb.select({ email: user.email }).from(user).where(eq(user.id, owner.id));
      const signedIn = await auth.api.signInEmail({ body: { email: row.email, password: owner.password } });
      expect(signedIn.user.id).toBe(owner.id);
      await authDb.update(user).set({ canCreateHouseholds: true }).where(eq(user.id, owner.id));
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

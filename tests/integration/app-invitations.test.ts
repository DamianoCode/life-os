import "dotenv/config";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { user, verification } from "../../src/db/auth-schema";
import { auth, authDb } from "../../src/lib/auth";
import { withRegistrationProof } from "../../src/lib/registration";
import {
  type Actor, APP_INVITATION_TTL_SECONDS, APP_INVITATIONS_PER_DAY, appInvitationEmail, cancelAppInvitation, issueAppInvitation,
  listAppInvitations, sendAppInvitation,
} from "../../src/modules/registration/app-invitations";
import { issueStartToken, signUpWithProof } from "../../src/modules/registration/service";

const saved = { open: process.env.REGISTRATION_OPEN, admins: process.env.ADMIN_EMAILS };
const address = (label: string) => `${label}-${randomUUID()}@example.test`;
const denied = { status: 403, body: { code: "REGISTRATION_NOT_ALLOWED", message: "Registration requires an invitation link" } };

function restore(name: string, value: string | undefined) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

async function userRow(email: string) {
  const [row] = await authDb.select().from(user).where(eq(user.email, email));
  return row;
}

async function publicSignUp(body: Record<string, unknown>) {
  const baseURL = String(process.env.BETTER_AUTH_URL);
  const response = await auth.handler(new Request(`${baseURL}/api/auth/sign-up/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: baseURL },
    body: JSON.stringify(body),
  }));
  return { status: response.status, body: await response.json() as unknown };
}

/** An administrator as on a real closed instance: listed in ADMIN_EMAILS, account from the e-mailed start link. */
async function createAdmin(admins: string[]) {
  const email = address("admin");
  admins.push(email);
  process.env.ADMIN_EMAILS = admins.join(",");
  const startToken = await issueStartToken(email);
  const created = await signUpWithProof({ name: "Administrator", password: randomUUID(), startToken });
  if (!created.ok) throw new Error(`Admin not created: ${created.reason}`);
  return await userRow(email) as NonNullable<Actor>;
}

/** Signs in to get the account's session, as the app does after sign-up. */
async function sessionOf(email: string, password: string) {
  const result = await auth.api.signInEmail({ body: { email, password }, returnHeaders: true });
  const cookie = result.headers.getSetCookie().map((entry) => entry.split(";")[0]).join("; ");
  return new Headers({ cookie });
}

async function invitationRows(email: string) {
  return authDb.select().from(verification).where(sql`starts_with(${verification.value}, ${`app-invitation:${email} `})`);
}

describe("invitations to the app, with Better Auth and PostgreSQL", () => {
  const admins: string[] = [];
  let admin: NonNullable<Actor>;

  async function invite(email: string, by: Actor = admin) {
    const issued = await issueAppInvitation(by, email);
    if (!issued.ok) throw new Error(`Not invited: ${issued.reason}`);
    return issued.secret;
  }

  beforeAll(async () => {
    process.env.REGISTRATION_OPEN = "";
    admin = await createAdmin(admins);
  });

  afterEach(() => {
    process.env.REGISTRATION_OPEN = "";
    process.env.ADMIN_EMAILS = admins.join(",");
  });

  afterAll(() => {
    restore("REGISTRATION_OPEN", saved.open);
    restore("ADMIN_EMAILS", saved.admins);
  });

  describe("only an administrator invites", () => {
    it("refuses a confirmed non-admin, an unconfirmed account on the list, and no session, in every action", async () => {
      const memberEmail = address("czlonek");
      await signUpWithProof({ name: "Ola", password: randomUUID(), appInvitationSecret: await invite(memberEmail) });
      const member = await userRow(memberEmail);
      expect(member.emailVerified).toBe(true);
      // Open registration takes any address unconfirmed, the administrator's too: that never makes an administrator.
      const squatterEmail = address("podszyty");
      process.env.REGISTRATION_OPEN = "true";
      await auth.api.signUpEmail({ body: { name: "Podszyty", email: squatterEmail, password: randomUUID() } });
      process.env.REGISTRATION_OPEN = "";
      process.env.ADMIN_EMAILS = [...admins, squatterEmail].join(",");
      const squatter = await userRow(squatterEmail);
      expect(squatter.emailVerified).toBe(false);

      const target = address("cel");
      for (const actor of [member, squatter, undefined, null]) {
        expect(await sendAppInvitation(actor, target)).toEqual({ ok: false, reason: "forbidden" });
        expect(await issueAppInvitation(actor, target)).toEqual({ ok: false, reason: "forbidden" });
        expect(await listAppInvitations(actor)).toBeUndefined();
      }
      expect(await invitationRows(target)).toEqual([]);

      await invite(target);
      for (const actor of [member, squatter, undefined]) {
        expect(await cancelAppInvitation(actor, target)).toEqual({ ok: false, reason: "forbidden" });
      }
      expect(await invitationRows(target)).toHaveLength(1);
    });

    it("lists the pending invitation with its address and a 7-day term; the secret is stored hashed", async () => {
      const email = address("lista");
      const before = Date.now();
      const secret = await invite(` ${email.toUpperCase()} `);
      const listed = (await listAppInvitations(admin))?.find((entry) => entry.email === email);
      expect(listed).toBeDefined();
      const term = listed!.expiresAt.getTime() - before;
      expect(term).toBeGreaterThanOrEqual(APP_INVITATION_TTL_SECONDS * 1000 - 5_000);
      expect(term).toBeLessThanOrEqual(APP_INVITATION_TTL_SECONDS * 1000 + 5_000);
      const [row] = await invitationRows(email);
      expect(row.identifier).not.toContain(secret);
      expect(row.value).toBe(`app-invitation:${email} ${admin.email}`);
      expect(await appInvitationEmail(secret)).toBe(email);
    });

    it("sends the e-mail through the configured SMTP", async () => {
      expect(await sendAppInvitation(admin, address("mail"))).toEqual({ ok: true, email: expect.any(String) });
    });

    it("tells the administrator that an address already has an account, and invites nobody", async () => {
      expect(await issueAppInvitation(admin, admin.email.toUpperCase())).toEqual({ ok: false, reason: "exists" });
      expect(await issueAppInvitation(admin, "bez-malpy")).toEqual({ ok: false, reason: "invalid" });
      expect(await invitationRows(admin.email)).toEqual([]);
    });

    it(`stops an administrator after ${APP_INVITATIONS_PER_DAY} sends a day, resends included; others go on`, async () => {
      const busy = await createAdmin(admins);
      const email = address("limit");
      for (let i = 0; i < APP_INVITATIONS_PER_DAY - 1; i += 1) await invite(address("seria"), busy);
      await invite(email, busy);
      expect(await issueAppInvitation(busy, email)).toEqual({ ok: false, reason: "limit" });
      expect(await issueAppInvitation(busy, address("kolejna"))).toEqual({ ok: false, reason: "limit" });
      // The refused resend left the earlier invitation in place.
      expect(await invitationRows(email)).toHaveLength(1);
      // An existing account takes no slot; another administrator has their own.
      expect(await issueAppInvitation(busy, admin.email)).toEqual({ ok: false, reason: "exists" });
      expect((await issueAppInvitation(admin, address("inny-admin"))).ok).toBe(true);
    });
  });

  describe("creating the account from the link", () => {
    it("gives a confirmed account for the invited address (not the form's) with no household, and works once", async () => {
      const email = address("zaproszona");
      const secret = await invite(email);
      const password = randomUUID();
      const created = await signUpWithProof({ name: "Ola", password, appInvitationSecret: secret, email: address("inny") });
      expect(created).toEqual({ ok: true, email });
      expect(await userRow(email)).toMatchObject({ emailVerified: true });
      // A fresh account: nothing of the administrator's, its own household comes next.
      expect(await auth.api.listOrganizations({ headers: await sessionOf(email, password) })).toEqual([]);

      expect(await invitationRows(email)).toEqual([]);
      expect(await appInvitationEmail(secret)).toBeUndefined();
      expect((await listAppInvitations(admin))?.some((entry) => entry.email === email)).toBe(false);
      expect(await signUpWithProof({ name: "Ola", password: randomUUID(), appInvitationSecret: secret })).toEqual({ ok: false, reason: "denied" });
    });

    it("parallel attempts with one link create one account", async () => {
      const email = address("rownolegle");
      const secret = await invite(email);
      const attempts = await Promise.all([1, 2, 3].map(() => signUpWithProof({ name: "Ola", password: randomUUID(), appInvitationSecret: secret })));
      expect(attempts.filter((result) => result.ok)).toEqual([{ ok: true, email }]);
    });

    it("refuses an expired link", async () => {
      const email = address("wygasla");
      const secret = await invite(email);
      await authDb.update(verification).set({ expiresAt: new Date(Date.now() - 60_000) })
        .where(sql`starts_with(${verification.value}, ${`app-invitation:${email} `})`);
      expect(await appInvitationEmail(secret)).toBeUndefined();
      expect((await listAppInvitations(admin))?.some((entry) => entry.email === email)).toBe(false);
      expect(await signUpWithProof({ name: "Ola", password: randomUUID(), appInvitationSecret: secret })).toEqual({ ok: false, reason: "denied" });
      expect(await userRow(email)).toBeUndefined();
    });

    it("resending replaces the secret: the earlier link stops working, the list keeps one entry", async () => {
      const email = address("ponowiona");
      const first = await invite(email);
      const second = await invite(email);
      expect((await listAppInvitations(admin))?.filter((entry) => entry.email === email)).toHaveLength(1);
      expect(await appInvitationEmail(first)).toBeUndefined();
      expect(await signUpWithProof({ name: "Ola", password: randomUUID(), appInvitationSecret: first })).toEqual({ ok: false, reason: "denied" });
      expect(await signUpWithProof({ name: "Ola", password: randomUUID(), appInvitationSecret: second })).toEqual({ ok: true, email });
    });

    it("canceling deletes the invitation; its link no longer works", async () => {
      const email = address("anulowana");
      const secret = await invite(email);
      expect(await cancelAppInvitation(admin, email.toUpperCase())).toEqual({ ok: true });
      expect(await cancelAppInvitation(admin, email)).toEqual({ ok: false, reason: "missing" });
      expect(await invitationRows(email)).toEqual([]);
      expect(await signUpWithProof({ name: "Ola", password: randomUUID(), appInvitationSecret: secret })).toEqual({ ok: false, reason: "denied" });
      expect(await userRow(email)).toBeUndefined();
    });

    it("an invitation canceled after the server checked it is refused where the user is written", async () => {
      const email = address("w-trakcie");
      const secret = await invite(email);
      await cancelAppInvitation(admin, email);
      await expect(withRegistrationProof({ kind: "app-invitation", secret, email }, () => auth.api.signUpEmail({
        body: { name: "Ola", email, password: randomUUID() },
      }))).rejects.toMatchObject({ statusCode: 403, body: { code: "REGISTRATION_NOT_ALLOWED" } });
      expect(await userRow(email)).toBeUndefined();
    });

    it("a secret cannot create an account for another address than the invited one", async () => {
      const email = address("zaproszona");
      const other = address("inna");
      const secret = await invite(email);
      await expect(withRegistrationProof({ kind: "app-invitation", secret, email: other }, () => auth.api.signUpEmail({
        body: { name: "Ola", email: other, password: randomUUID() },
      }))).rejects.toMatchObject({ statusCode: 403 });
      expect(await userRow(other)).toBeUndefined();
      expect(await appInvitationEmail(secret)).toBe(email);
    });

    it("stops working when its administrator leaves ADMIN_EMAILS", async () => {
      const email = address("po-adminie");
      const secret = await invite(email);
      const other = await createAdmin(admins);
      process.env.ADMIN_EMAILS = admins.filter((entry) => entry !== admin.email).join(",");
      expect(await appInvitationEmail(secret)).toBeUndefined();
      // Another administrator no longer sees it as pending either.
      expect((await listAppInvitations(other))?.some((entry) => entry.email === email)).toBe(false);
      expect(await signUpWithProof({ name: "Ola", password: randomUUID(), appInvitationSecret: secret })).toEqual({ ok: false, reason: "denied" });
      expect(await userRow(email)).toBeUndefined();
    });

    it("leaves the pending list once the address has an account made another way", async () => {
      const email = address("inna-droga");
      await invite(email);
      expect((await listAppInvitations(admin))?.some((entry) => entry.email === email)).toBe(true);
      process.env.REGISTRATION_OPEN = "true";
      await auth.api.signUpEmail({ body: { name: "Ola", email, password: randomUUID() } });
      process.env.REGISTRATION_OPEN = "";
      expect((await listAppInvitations(admin))?.some((entry) => entry.email === email)).toBe(false);
    });

    it("the public sign-up endpoint still refuses the invited address without the link", async () => {
      const email = address("publiczna");
      await invite(email);
      expect(await publicSignUp({ name: "Ktoś", email, password: randomUUID() })).toEqual(denied);
      expect(await publicSignUp({ name: "Ktoś", email, password: randomUUID(), appInvitationSecret: "x".repeat(43) })).toEqual(denied);
      expect(await userRow(email)).toBeUndefined();
      expect(await invitationRows(email)).toHaveLength(1);
    });

    it("a made-up or malformed secret is refused", async () => {
      for (const appInvitationSecret of ["x".repeat(43), "za-krotki", 42, null]) {
        expect(await signUpWithProof({ name: "Ola", password: randomUUID(), appInvitationSecret }), String(appInvitationSecret))
          .toEqual({ ok: false, reason: "denied" });
      }
    });
  });
});

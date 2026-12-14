import "dotenv/config";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { user } from "../../src/db/auth-schema";
import { auth, authDb } from "../../src/lib/auth";

// The Server Actions themselves, with the session they read from the request headers.
const request = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock("next/headers", () => ({ headers: async () => request.headers }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const { appInvitationRowAction, inviteToAppAction } = await import("../../src/modules/registration/app-invitation-actions");
const { issueAppInvitation, listAppInvitations } = await import("../../src/modules/registration/app-invitations");
const { issueStartToken, signUpWithProof } = await import("../../src/modules/registration/service");

const saved = { open: process.env.REGISTRATION_OPEN, admins: process.env.ADMIN_EMAILS };
const address = (label: string) => `${label}-${randomUUID()}@example.test`;

async function signedIn(email: string, password: string) {
  const result = await auth.api.signInEmail({ body: { email, password }, returnHeaders: true });
  return new Headers({ cookie: result.headers.getSetCookie().map((entry) => entry.split(";")[0]).join("; ") });
}

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

describe("app invitation Server Actions read the session", () => {
  const adminEmail = address("admin");
  const memberEmail = address("czlonek");
  const password = randomUUID();
  let admin: { id: string; email: string; emailVerified: boolean };

  beforeAll(async () => {
    process.env.REGISTRATION_OPEN = "";
    process.env.ADMIN_EMAILS = adminEmail;
    await signUpWithProof({ name: "Admin", password, startToken: await issueStartToken(adminEmail) });
    [admin] = await authDb.select().from(user).where(eq(user.email, adminEmail));
    const issued = await issueAppInvitation(admin, memberEmail);
    if (!issued.ok) throw new Error(issued.reason);
    await signUpWithProof({ name: "Członek", password, appInvitationSecret: issued.secret });
  });

  afterAll(() => {
    for (const [name, value] of [["REGISTRATION_OPEN", saved.open], ["ADMIN_EMAILS", saved.admins]] as const) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });

  it("refuses a signed-in confirmed non-admin and an anonymous request; nothing is invited or canceled", async () => {
    const target = address("cel");
    const pending = address("oczekujaca");
    await issueAppInvitation(admin, pending);
    for (const headers of [await signedIn(memberEmail, password), new Headers()]) {
      request.headers = headers;
      expect(await inviteToAppAction({}, form({ email: target }))).toEqual({ error: expect.stringContaining("administrator") });
      expect(await appInvitationRowAction({}, form({ email: pending, intent: "resend" })))
        .toMatchObject({ error: expect.stringContaining("administrator") });
      expect(await appInvitationRowAction({}, form({ email: pending, intent: "cancel" })))
        .toMatchObject({ error: expect.stringContaining("administrator") });
    }
    const listed = (await listAppInvitations(admin))?.map(({ email }) => email);
    expect(listed).toContain(pending);
    expect(listed).not.toContain(target);
  });

  it("lets the administrator's session invite and cancel", async () => {
    const target = address("cel-admina");
    request.headers = await signedIn(adminEmail, password);
    expect(await inviteToAppAction({}, form({ email: target }))).toEqual({ notice: "Wysłano zaproszenie." });
    expect(await appInvitationRowAction({}, form({ email: target, intent: "cancel" })))
      .toEqual({ intent: "cancel", notice: `Anulowano zaproszenie dla ${target}.` });
    expect((await listAppInvitations(admin))?.map(({ email }) => email)).not.toContain(target);
  });
});

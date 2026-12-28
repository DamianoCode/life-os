import "dotenv/config";
import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { appPool } from "../../src/db/database";
import { auth, authDb, calendarFeedLock } from "../../src/lib/auth";
import { passwordChangedSubject } from "../../src/lib/password-mail";
import { changePassword } from "../../src/modules/account/service";
import { createCalendarFeed, findCalendarFeedUser, getCalendarFeedStatus } from "../../src/modules/calendar/feed/service";
import { hashFeedToken } from "../../src/modules/calendar/feed/token";
import { password, person, queryAs, type Person } from "../fixtures/full-home";

const mail = vi.hoisted(() => ({ send: vi.fn(async (_to: string, _subject: string, _message: string) => {}) }));
vi.mock("../../src/lib/mail", () => ({ sendMail: mail.send }));

// Hashing passwords and waiting for locks takes long on a busy machine.
vi.setConfig({ testTimeout: 30_000 });
beforeEach(() => mail.send.mockClear());
afterAll(async () => { await Promise.all([appPool.end(), authDb.$client.end()]); });

/** What "Nie pamiętam hasła" e-mails. */
async function resetToken(userId: string) {
  const token = randomUUID();
  await (await auth.$context).internalAdapter.createVerificationValue({
    identifier: `reset-password:${token}`, value: userId, expiresAt: new Date(Date.now() + 60_000),
  });
  return token;
}

/** As the page after the link sends it. */
async function reset(token: string, newPassword = `nowe-${password}`) {
  const base = process.env.BETTER_AUTH_URL!;
  const response = await auth.handler(new Request(`${base}/api/auth/reset-password`, {
    method: "POST", headers: { "content-type": "application/json", origin: base }, body: JSON.stringify({ token, newPassword }),
  }));
  return { status: response.status, body: await response.json() as unknown };
}

const signedIn = async ({ headers }: Person) => await auth.api.getSession({ headers }) !== null;
const link = async (someone: Person) => {
  const token = await createCalendarFeed(someone.id);
  if (!token) throw new Error("No link");
  return () => findCalendarFeedUser(hashFeedToken(token));
};

describe("„Nie pamiętam hasła” and the calendar link", () => {
  it("ends the link together with the sessions, says so on the page and by e-mail, and leaves other people's links", async () => {
    const [ola, jan] = await Promise.all([person("Ola"), person("Jan")]);
    const [owner, other] = [await link(ola), await link(jan)];
    expect(await reset(await resetToken(ola.id))).toEqual({ status: 200, body: { status: true, calendarDisabled: true } });
    expect([await signedIn(ola), await owner(), await other()]).toEqual([false, null, jan.id]);
    await vi.waitFor(() => expect(mail.send).toHaveBeenCalledTimes(1));
    const [to, subject, text] = mail.send.mock.calls[0];
    expect([to, subject]).toEqual([ola.email, passwordChangedSubject]);
    expect(text).toContain("dodaj kalendarz od nowa");
    expect(text).toContain("/kalendarz/subskrypcja");
  });

  it("does not mention a calendar to someone who had no link", async () => {
    const ola = await person("Ola");
    expect((await reset(await resetToken(ola.id))).body).toEqual({ status: true, calendarDisabled: false });
    await vi.waitFor(() => expect(mail.send).toHaveBeenCalledTimes(1));
    expect(mail.send.mock.calls[0][2]).not.toMatch(/kalendarz/i);
  });

  it("changes nothing with a wrong or used token", async () => {
    const ola = await person("Ola");
    const works = await link(ola);
    expect((await reset(randomUUID())).status).toBe(400);
    expect([await signedIn(ola), await works()]).toEqual([true, ola.id]);
    const token = await resetToken(ola.id);
    expect((await reset(token)).status).toBe(200);
    const renewed = await link(ola);
    expect((await reset(token)).status).toBe(400);
    expect(await renewed()).toBe(ola.id);
    await vi.waitFor(() => expect(mail.send).toHaveBeenCalledTimes(1));
  });

  it("is a success for the person also when the e-mail cannot be prepared", async () => {
    const ola = await person("Ola");
    const token = await resetToken(ola.id);
    mail.send.mockRejectedValueOnce(new Error("SMTP down"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await reset(token)).status).toBe(200);
    await vi.waitFor(() => expect(log).toHaveBeenCalledWith("[account] Password change e-mail delivery failed"));
    log.mockRestore();
  });

  it("keeps the link, the sessions and the old password when any part of it fails", async () => {
    const ola = await person("Ola");
    const works = await link(ola);
    const token = await resetToken(ola.id);
    const { internalAdapter } = await auth.$context;
    // After the link and the sessions are gone, in the same transaction.
    const broken = vi.spyOn(internalAdapter, "updatePassword").mockRejectedValueOnce(new Error("disk full"));
    const answer = await reset(token).catch(() => ({ status: 500 }));
    broken.mockRestore();
    expect(answer.status).toBe(500);
    expect([await signedIn(ola), await works()]).toEqual([true, ola.id]);
    await auth.api.signInEmail({ body: { email: ola.email, password } });
    expect(mail.send).not.toHaveBeenCalled();
    expect((await reset(token)).status).toBe(200);
    expect(await works()).toBeNull();
  });

  it("leaves no link made by a request let in just before the reset", async () => {
    const ola = await person("Ola");
    let release = () => {};
    const held = new Promise<void>((resolve) => { release = resolve; });
    let locked = () => {};
    const holding = new Promise<void>((resolve) => { locked = resolve; });
    // Holds the link's lock, so the reset and the new link both wait, the reset first.
    const holder = authDb.transaction(async (tx) => { await tx.execute(calendarFeedLock(ola.id)); locked(); await held; });
    await holding;
    const waiting = async (count: number) => vi.waitFor(async () => {
      const { rows } = await queryAs<{ waiting: number }>(null, "select count(*)::int as waiting from pg_locks where locktype = 'advisory' and not granted and database = (select oid from pg_database where datname = current_database())");
      expect(rows[0].waiting).toBeGreaterThanOrEqual(count);
    }, 8_000);
    const resetting = reset(await resetToken(ola.id));
    await waiting(1);
    expect(await signedIn(ola)).toBe(true);
    const making = createCalendarFeed(ola.id, "", () => signedIn(ola));
    await waiting(2);
    release();
    await holder;
    expect((await resetting).status).toBe(200);
    expect(await making).toBeNull();
    expect(await getCalendarFeedStatus(ola.id)).toBeNull();
  });

  it("the sign-in role finds whose a link is and deletes it, but never reads the token's hash", async () => {
    await expect(authDb.execute("select token_hash from calendar_feeds")).rejects.toMatchObject({ cause: { code: "42501" } });
    await expect(authDb.execute("insert into calendar_feeds (user_id, token_hash) values ('x', 'y')")).rejects.toMatchObject({ cause: { code: "42501" } });
  });
});

describe("a password changed in „Konto”", () => {
  const change = async (someone: Person, disableCalendar: boolean) => {
    const next = `nowe-${password}`;
    const result = await changePassword(someone.headers, someone, { current: password, next, confirmation: next, revokeOthers: true, disableCalendar });
    if (!result.ok) throw new Error(result.reason);
    await vi.waitFor(() => expect(mail.send).toHaveBeenCalledTimes(1));
    return { calendar: result.calendar, text: mail.send.mock.calls[0][2] };
  };

  it("leaves the link alone and tells how to end it", async () => {
    const ola = await person("Ola");
    const works = await link(ola);
    const { calendar, text } = await change(ola, false);
    expect([calendar, await works()]).toEqual(["active", ola.id]);
    expect(text).toContain("i wyłączy link kalendarza");
    expect(text).not.toContain("od nowa");
  });

  it("disables it when asked", async () => {
    const ola = await person("Ola");
    const works = await link(ola);
    const { calendar, text } = await change(ola, true);
    expect([calendar, await works()]).toEqual(["disabled", null]);
    expect(text).toContain("dodaj kalendarz od nowa");
  });

  it("says nothing about a calendar without a link", async () => {
    const { calendar, text } = await change(await person("Ola"), true);
    expect(calendar).toBe("none");
    expect(text).not.toMatch(/kalendarz/i);
  });
});

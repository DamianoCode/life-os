import "dotenv/config";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { appPool, asUser } from "../../src/db/database";
import { auth, authDb } from "../../src/lib/auth";
import { todayInWarsaw } from "../../src/lib/warsaw-date";
import { createCalendarEvent, deleteCalendarEvent } from "../../src/modules/calendar/events";
import { createFeedLimits, handleFeedGet, type FeedDeps } from "../../src/modules/calendar/feed/http";
import { feedCutoff } from "../../src/modules/calendar/feed/ics";
import {
  createCalendarFeed, disableCalendarFeed, findCalendarFeedUser, getCalendarFeedStatus, loadCalendarFeed, touchCalendarFeed,
} from "../../src/modules/calendar/feed/service";
import { hashFeedToken } from "../../src/modules/calendar/feed/token";
import { addDays } from "../../src/lib/iso-day";

async function account(name: string) {
  const email = `${randomUUID()}@example.test`;
  const { headers, response } = await auth.api.signUpEmail({
    body: { name, email, password: randomUUID() }, returnHeaders: true,
  });
  const cookie = headers.getSetCookie().map((entry) => entry.split(";")[0]).join("; ");
  return { id: response.user.id, email, headers: new Headers({ cookie }) };
}

const today = todayInWarsaw();
const cutoff = feedCutoff(today);
const soon = addDays(today, 3);

const deps = (): FeedDeps => ({
  findUser: findCalendarFeedUser, load: loadCalendarFeed, touch: touchCalendarFeed,
  limits: createFeedLimits(), cutoff: () => cutoff,
});

async function fetchFeed(token: string, init: RequestInit = {}) {
  const request = new Request(`http://localhost/kalendarz/ics/${token}.ics`, init);
  return handleFeedGet(request, `${token}.ics`, deps());
}

/** The SQL error code of a refused statement (drizzle wraps the driver's error). */
async function sqlCode(operation: Promise<unknown>) {
  try {
    await operation;
    return null;
  } catch (error) {
    const cause = (error as { cause?: { code?: string }; code?: string });
    return cause.cause?.code ?? cause.code ?? "unknown";
  }
}

describe("calendar ICS feed", () => {
  let owner: Awaited<ReturnType<typeof account>>;
  let member: Awaited<ReturnType<typeof account>>;
  let stranger: Awaited<ReturnType<typeof account>>;

  beforeAll(async () => {
    [owner, member, stranger] = await Promise.all([account("Właściciel"), account("Domownik"), account("Obca osoba")]);
  }, 30_000);

  afterAll(async () => {
    await Promise.all([appPool.end(), authDb.$client.end()]);
  });

  it("keeps each link to its owner (RLS) and finds the owner only by the token's hash", async () => {
    const token = await createCalendarFeed(owner.id);
    expect(await findCalendarFeedUser(hashFeedToken(token))).toBe(owner.id);
    expect(await findCalendarFeedUser(hashFeedToken(`${token}x`))).toBeNull();

    // Another person sees no row, changes none and cannot write one in the owner's name.
    const seen = await asUser(stranger.id, (tx) => tx.execute(sql`select user_id, token_hash from public.calendar_feeds`));
    expect(seen.rows).toEqual([]);
    const updated = await asUser(stranger.id, (tx) => tx.execute(sql`update public.calendar_feeds set last_used_at = now() where user_id = ${owner.id}`));
    expect(updated.rowCount).toBe(0);
    const deleted = await asUser(stranger.id, (tx) => tx.execute(sql`delete from public.calendar_feeds where user_id = ${owner.id}`));
    expect(deleted.rowCount).toBe(0);
    await expect(sqlCode(asUser(stranger.id, (tx) => tx.execute(sql`
      insert into public.calendar_feeds (user_id, token_hash) values (${owner.id}, ${"a".repeat(64)})
    `)))).resolves.toBe("42501");
    // The owner sees exactly their own row, and the hash, never the token.
    const mine = await asUser(owner.id, (tx) => tx.execute<{ token_hash: string }>(sql`select token_hash from public.calendar_feeds`));
    expect(mine.rows).toEqual([{ token_hash: hashFeedToken(token) }]);
    // Without a person (no life_os.user_id) the table is empty to the app role.
    const anonymous = await appPool.query("select count(*)::int as count from public.calendar_feeds");
    expect(anonymous.rows[0].count).toBe(0);
  });

  it("serves the person's shared and private events, never someone else's private ones", async () => {
    const home = await auth.api.createOrganization({ headers: owner.headers, body: { name: "Dom z kanałem", slug: randomUUID() } });
    if (!home) throw new Error("Missing test household");
    await auth.api.addMember({ body: { organizationId: home.id, userId: member.id, role: "member" } });

    await createCalendarEvent(owner.id, home.id, { day: soon, title: "Wspólna kolacja", visibility: "shared", startTime: "19:00", endTime: "21:00" });
    await createCalendarEvent(owner.id, home.id, { day: soon, title: "Prywatne właściciela", visibility: "private" });
    await createCalendarEvent(member.id, home.id, { day: soon, title: "Prywatne domownika", visibility: "private" });
    await createCalendarEvent(member.id, undefined, { day: soon, title: "Bez gospodarstwa", visibility: "private" });
    await createCalendarEvent(member.id, home.id, {
      day: soon, title: "Basen co tydzień", visibility: "shared", startTime: "07:00", endTime: "08:00",
      repeat: { frequency: "daily", interval: 7, count: 5 },
    });
    await createCalendarEvent(member.id, home.id, { day: addDays(cutoff, -1), title: "Za stare", visibility: "private" });
    await createCalendarEvent(stranger.id, undefined, { day: soon, title: "Cudze", visibility: "private" });

    const token = await createCalendarFeed(member.id);
    const response = await fetchFeed(token);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/calendar; charset=utf-8");
    expect(response.headers.get("cache-control")).toMatch(/^private/);
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(response.headers.get("x-robots-tag")).toMatch(/noindex/);
    const body = await response.text();
    expect(body).toContain("SUMMARY:Wspólna kolacja");
    expect(body).toContain("SUMMARY:Prywatne domownika");
    expect(body).toContain("SUMMARY:Bez gospodarstwa");
    expect(body).toContain("SUMMARY:Basen co tydzień");
    expect(body).toContain("RRULE:FREQ=DAILY;INTERVAL=7;COUNT=5;WKST=MO");
    expect(body).not.toContain("Prywatne właściciela");
    expect(body).not.toContain("Cudze");
    expect(body).not.toContain("Za stare");
    // No people in the text: no names, no e-mails.
    for (const person of [owner, member, stranger]) expect(body).not.toContain(person.email);
    expect(body).not.toMatch(/Właściciel|Domownik|Obca osoba/);

    // The same rows give the same ETag: a client that has it gets 304.
    const etag = response.headers.get("etag");
    expect(etag).toBeTruthy();
    const again = await fetchFeed(token, { headers: { "If-None-Match": etag! } });
    expect(again.status).toBe(304);
    expect(await again.text()).toBe("");

    // Removed from the household: its shared events leave the feed at the next fetch; private ones stay.
    await auth.api.removeMember({ headers: owner.headers, body: { organizationId: home.id, memberIdOrEmail: member.email } });
    const after = await fetchFeed(token, { headers: { "If-None-Match": etag! } });
    expect(after.status).toBe(200);
    const left = await after.text();
    expect(left).not.toContain("Wspólna kolacja");
    expect(left).not.toContain("Basen co tydzień");
    expect(left).toContain("SUMMARY:Prywatne domownika");
    expect(left).toContain("SUMMARY:Bez gospodarstwa");
  });

  it("changes the ETag when an event is deleted", async () => {
    const person = await account("Usuwająca");
    const { id } = await createCalendarEvent(person.id, undefined, { day: soon, title: "Do usunięcia", visibility: "private" });
    await createCalendarEvent(person.id, undefined, { day: soon, title: "Zostaje", visibility: "private" });
    const token = await createCalendarFeed(person.id);
    const before = await fetchFeed(token);
    const etag = before.headers.get("etag")!;
    await deleteCalendarEvent(person.id, id);
    const after = await fetchFeed(token, { headers: { "If-None-Match": etag } });
    expect(after.status).toBe(200);
    expect(after.headers.get("etag")).not.toBe(etag);
    expect(await after.text()).not.toContain("Do usunięcia");
  });

  it("a new link stops the old one at once; a disabled link gets the same 404 as an unknown one", async () => {
    const person = await account("Zmieniająca link");
    const first = await createCalendarFeed(person.id);
    expect((await fetchFeed(first)).status).toBe(200);
    const second = await createCalendarFeed(person.id);
    expect(second).not.toBe(first);

    const old = await fetchFeed(first);
    expect(old.status).toBe(404);
    expect((await fetchFeed(second)).status).toBe(200);

    await disableCalendarFeed(person.id);
    expect(await getCalendarFeedStatus(person.id)).toBeNull();
    const disabled = await fetchFeed(second);
    const unknown = await fetchFeed("B".repeat(43));
    const malformed = await handleFeedGet(new Request("http://localhost/kalendarz/ics/nie-token"), "nie-token", deps());
    for (const response of [old, disabled, unknown, malformed]) {
      expect(response.status).toBe(404);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.text()).toBe("Nie znaleziono.\n");
    }
  });

  it("notes when the link was last used, at most once an hour", async () => {
    const person = await account("Używająca");
    const token = await createCalendarFeed(person.id);
    expect((await getCalendarFeedStatus(person.id))?.lastUsedAt).toBeNull();
    await fetchFeed(token);
    const first = (await getCalendarFeedStatus(person.id))?.lastUsedAt;
    expect(first).toBeInstanceOf(Date);
    await fetchFeed(token);
    expect((await getCalendarFeedStatus(person.id))?.lastUsedAt?.getTime()).toBe(first!.getTime());
  });

  it("limits fetches per link", async () => {
    const person = await account("Odświeżająca");
    const token = await createCalendarFeed(person.id);
    const limits = createFeedLimits();
    const get = () => handleFeedGet(new Request("http://localhost/x"), token, { ...deps(), limits });
    for (let index = 0; index < 30; index += 1) expect((await get()).status).toBe(200);
    const refused = await get();
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get("retry-after"))).toBeGreaterThan(0);
  }, 30_000);

  it("counts unknown links only in the instance limit, so random tokens leave no per-link state", async () => {
    const limits = createFeedLimits();
    for (let index = 0; index < 50; index += 1) {
      const response = await handleFeedGet(new Request("http://localhost/x"), randomUUID().replaceAll("-", "").padEnd(43, "A"), { ...deps(), limits });
      expect(response.status).toBe(404);
    }
    expect(limits.linkCount()).toBe(0);
  });
});

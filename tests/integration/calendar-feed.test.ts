import "dotenv/config";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { appPool, asUser } from "../../src/db/database";
import { auth, authDb } from "../../src/lib/auth";
import { todayInWarsaw } from "../../src/lib/warsaw-date";
import { calendarEvents } from "../../src/db/calendar-schema";
import { createCalendarEvent, deleteCalendarEvent, updateCalendarEvent } from "../../src/modules/calendar/events";
import { ruleEndDay } from "../../src/modules/calendar/recurrence";
import { eq } from "drizzle-orm";
import { createFeedLimits, handleFeedGet, type FeedDeps } from "../../src/modules/calendar/feed/http";
import { feedCutoff } from "../../src/modules/calendar/feed/ics";
import {
  calendarFeedContent, createCalendarFeed, disableCalendarFeed, feedVersion, findCalendarFeedUser, getCalendarFeedStatus,
  loadCalendarFeed, touchCalendarFeed,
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
  limits: createFeedLimits(), today: () => today,
});

/** A new link, made without a form's version check. */
async function newLink(userId: string) {
  const token = await createCalendarFeed(userId);
  if (!token) throw new Error("No link");
  return token;
}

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
    const token = await newLink(owner.id);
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

    const token = await newLink(member.id);
    const response = await fetchFeed(token);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/calendar; charset=utf-8");
    expect(response.headers.get("cache-control")).toBe("private, no-cache");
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
    const token = await newLink(person.id);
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
    const first = await newLink(person.id);
    expect((await fetchFeed(first)).status).toBe(200);
    const second = await newLink(person.id);
    expect(second).not.toBe(first);

    const old = await fetchFeed(first);
    expect(old.status).toBe(404);
    expect((await fetchFeed(second)).status).toBe(200);

    await disableCalendarFeed(person.id);
    expect(await getCalendarFeedStatus(person.id)).toBeNull();
    const disabled = await fetchFeed(second);
    const unknown = await fetchFeed("B".repeat(43));
    // A segment that cannot be a token is refused before SQL, with the same answer.
    const malformed = await handleFeedGet(new Request("http://localhost/kalendarz/ics/nie-token"), "nie-token", deps());
    for (const response of [old, disabled, unknown, malformed]) {
      expect(response.status).toBe(404);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.text()).toBe("Nie znaleziono.\n");
    }
  });

  it("notes when the link was last used, at most once an hour", async () => {
    const person = await account("Używająca");
    const token = await newLink(person.id);
    expect((await getCalendarFeedStatus(person.id))?.lastUsedAt).toBeNull();
    await fetchFeed(token);
    const first = (await getCalendarFeedStatus(person.id))?.lastUsedAt;
    expect(first).toBeInstanceOf(Date);
    await fetchFeed(token);
    expect((await getCalendarFeedStatus(person.id))?.lastUsedAt?.getTime()).toBe(first!.getTime());
  });

  it("limits fetches per link", async () => {
    const person = await account("Odświeżająca");
    const token = await newLink(person.id);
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

  it("refuses a form sent against an older link state: a refresh never makes another link", async () => {
    const person = await account("Odświeżająca formularz");
    const first = await createCalendarFeed(person.id, "");
    expect(first).not.toBeNull();
    // The same "Utwórz link" again (a refresh without JavaScript): refused, the first link still works.
    await expect(createCalendarFeed(person.id, "")).resolves.toBeNull();
    expect(await findCalendarFeedUser(hashFeedToken(first!))).toBe(person.id);
    const version = feedVersion(await getCalendarFeedStatus(person.id));
    const second = await createCalendarFeed(person.id, version);
    expect(second).not.toBeNull();
    // A replace or disable sent with the first state is refused too.
    await expect(createCalendarFeed(person.id, version)).resolves.toBeNull();
    await expect(disableCalendarFeed(person.id, version)).resolves.toBe(false);
    expect(await findCalendarFeedUser(hashFeedToken(second!))).toBe(person.id);
    await expect(disableCalendarFeed(person.id, feedVersion(await getCalendarFeedStatus(person.id)))).resolves.toBe(true);
    expect(await getCalendarFeedStatus(person.id)).toBeNull();
  });

  it("reads nothing when the link changed after the lookup (checked again in the read snapshot)", async () => {
    const person = await account("Zmieniająca w trakcie");
    await createCalendarEvent(person.id, undefined, { day: soon, title: "Coś", visibility: "private" });
    const old = await newLink(person.id);
    await newLink(person.id);
    await expect(loadCalendarFeed(person.id, cutoff, today, hashFeedToken(old))).resolves.toBeNull();
    // Without a hash (the subscription page) the events are read.
    expect((await loadCalendarFeed(person.id, cutoff, today))?.entries).toHaveLength(1);
  });

  it("keeps repeat_end_day on every save path: create, only, following, all", async () => {
    const person = await account("Zapisująca serie");
    const start = addDays(today, 1);
    const endOf = async (id: string) => {
      const [row] = await asUser(person.id, (tx) => tx.select().from(calendarEvents).where(eq(calendarEvents.id, id)));
      return row;
    };
    const daily = { frequency: "daily" as const, interval: 2, count: 5 };
    const { id } = await createCalendarEvent(person.id, undefined, { day: start, title: "Seria", visibility: "private", repeat: daily });
    let row = await endOf(id);
    expect(row.repeatEndDay).toBe(addDays(start, 8));
    const rule = { frequency: "daily" as const, interval: 2, weekdays: null, monthlyMode: null, until: null, count: 5 };
    // "Tylko to": the rule stays, and so does the day.
    await updateCalendarEvent(person.id, {
      id, occurrence: addDays(start, 2), scope: "only", revision: row.revision, visibility: "private",
      day: addDays(start, 2), title: "Jedno", repeat: daily,
    });
    row = await endOf(id);
    expect(row.repeatEndDay).toBe(addDays(start, 8));
    // "Wszystkie", moved by one day: the end moves too.
    await updateCalendarEvent(person.id, {
      id, occurrence: start, scope: "all", revision: row.revision, visibility: "private", confirmDrop: "z" + addDays(start, 2),
      day: addDays(start, 1), title: "Seria", repeat: daily,
    });
    row = await endOf(id);
    expect(row.day).toBe(addDays(start, 1));
    expect(row.repeatEndDay).toBe(ruleEndDay(row.day, rule));
    // "To i następne" from the third occurrence: the old part ends the day before, the new one has its own end.
    const at = addDays(row.day, 4);
    await updateCalendarEvent(person.id, {
      id, occurrence: at, scope: "following", revision: row.revision, visibility: "private",
      day: at, title: "Dalej", repeat: daily,
    });
    row = await endOf(id);
    expect(row.repeatUntil).toBe(addDays(at, -1));
    expect(row.repeatEndDay).toBe(addDays(at, -1));
    const tail = await asUser(person.id, (tx) => tx.select().from(calendarEvents).where(eq(calendarEvents.title, "Dalej")));
    expect(tail).toHaveLength(1);
    expect(tail[0].repeatCount).toBe(3);
    expect(tail[0].repeatEndDay).toBe(addDays(at, 4));
    // A write path that forgets the column fails instead of going stale.
    await expect(sqlCode(asUser(person.id, (tx) => tx.execute(sql`
      insert into public.calendar_events (owner_user_id, visibility, day, title, repeat_frequency)
      values (${person.id}, 'private', ${start}, 'Bez końca', 'daily')
    `)))).resolves.toBe("23514");
  });

  it("over its limits leaves out whole events, never part of a series, and finished series take no place", async () => {
    const person = await account("Z limitami");
    const old = addDays(cutoff, -400);
    // Finished long ago (COUNT, no UNTIL): never a candidate.
    for (let index = 0; index < 3; index += 1) {
      await createCalendarEvent(person.id, undefined, { day: old, title: `Stara ${index}`, visibility: "private", repeat: { frequency: "daily", interval: 1, count: 3 } });
    }
    const single = await createCalendarEvent(person.id, undefined, { day: soon, title: "Pojedyncze", visibility: "private" });
    const big = await createCalendarEvent(person.id, undefined, { day: soon, title: "Seria z wyjątkami", visibility: "private", repeat: { frequency: "daily", interval: 1, count: 10 } });
    for (let index = 1; index <= 3; index += 1) {
      const [row] = await asUser(person.id, (tx) => tx.select().from(calendarEvents).where(eq(calendarEvents.id, big.id)));
      await deleteCalendarEvent(person.id, { id: big.id, occurrence: addDays(soon, index), scope: "only", revision: row.revision });
    }
    const titles = (feed: Awaited<ReturnType<typeof loadCalendarFeed>>) => feed?.entries.map((entry) => entry.event.title).sort();

    const roomy = await loadCalendarFeed(person.id, cutoff, today, undefined, { events: 2, exceptions: 3 });
    expect(titles(roomy)).toEqual(["Pojedyncze", "Seria z wyjątkami"]);
    expect(roomy?.omitted).toBe(0);
    expect(roomy?.entries.find((entry) => entry.event.id === big.id)?.series?.cancelled).toHaveLength(3);

    // Two exceptions of budget for a series with three: the series is left out whole.
    const tight = await loadCalendarFeed(person.id, cutoff, today, undefined, { events: 2, exceptions: 2 });
    expect(titles(tight)).toEqual(["Pojedyncze"]);
    expect(tight?.omitted).toBe(1);

    // One event of room: the other one is counted as left out.
    const one = await loadCalendarFeed(person.id, cutoff, today, undefined, { events: 1, exceptions: 10 });
    expect(one?.entries).toHaveLength(1);
    expect(one?.omitted).toBe(1);
    expect(single.id).toBeTruthy();

    await expect(calendarFeedContent(person.id, cutoff, today)).resolves.toEqual({ events: 2, omitted: 0 });
  });
});

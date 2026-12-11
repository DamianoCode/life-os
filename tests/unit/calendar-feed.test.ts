import ICAL from "ical.js";
import { describe, expect, it } from "vitest";
import {
  buildCalendar, escapeText, feedCutoff, feedEtag, foldLine, qualifyFeed, ruleValue, warsawToUtc,
  type FeedEvent, type FeedException,
} from "../../src/modules/calendar/feed/ics";
import { feedUrl, hashFeedToken, parseFeedTokenParam } from "../../src/modules/calendar/feed/token";
import { clientAddress, createFeedLimits, etagMatches } from "../../src/modules/calendar/feed/http";
import { addDays } from "../../src/lib/iso-day";
import { expandSeries, ruleEndDay, type RepeatRule } from "../../src/modules/calendar/recurrence";

const stamp = new Date("2026-12-01T10:00:00Z");
let counter = 0;

function event(overrides: Partial<FeedEvent> = {}): FeedEvent {
  counter += 1;
  return {
    id: `00000000-0000-4000-8000-${String(counter).padStart(12, "0")}`,
    private: false, rule: null, revision: 3, createdAt: stamp, updatedAt: stamp, exceptions: [],
    day: "2027-03-02", startTime: "09:00", endTime: "10:00", title: "Basen", location: null, note: null,
    ...overrides,
  };
}

const rule = (overrides: Partial<RepeatRule>): RepeatRule => ({
  frequency: "weekly", interval: 1, weekdays: null, monthlyMode: null, until: null, count: null, ...overrides,
});

const cancelled = (occurrenceDay: string): FeedException => ({ occurrenceDay, cancelled: true, updatedAt: stamp });
const changed = (occurrenceDay: string, fields: Partial<Extract<FeedException, { cancelled: false }>> = {}): FeedException => ({
  occurrenceDay, cancelled: false, updatedAt: stamp, day: occurrenceDay, startTime: "09:00", endTime: "10:00",
  title: "Basen", location: null, note: null, ...fields,
});

/** The feed text of these events, qualified with `cutoff`. */
const calendar = (events: FeedEvent[], cutoff = "2026-01-01") => buildCalendar(qualifyFeed(events, cutoff)).text;
const inFeed = (event: FeedEvent, cutoff: string) => qualifyFeed([event], cutoff).length === 1;

/** Content lines with folding undone. */
function unfold(text: string): string[] {
  return text.replace(/\r\n /g, "").split("\r\n").filter((line) => line !== "");
}

function vevents(text: string): string[][] {
  const lines = unfold(text);
  const result: string[][] = [];
  let current: string[] | null = null;
  for (const line of lines) {
    if (line === "BEGIN:VEVENT") current = [];
    else if (line === "END:VEVENT" && current) {
      result.push(current);
      current = null;
    } else current?.push(line);
  }
  return result;
}

describe("text escaping and folding", () => {
  it("escapes backslash, semicolon, comma and every kind of line break", () => {
    expect(escapeText("a\\b;c,d\ne\r\nf\rg")).toBe("a\\\\b\\;c\\,d\\ne\\nf\\ng");
  });

  it("leaves short lines alone and ends every line with CRLF", () => {
    expect(foldLine("SUMMARY:Basen")).toBe("SUMMARY:Basen\r\n");
  });

  it("folds at 75 octets without splitting a Polish character on the boundary", () => {
    // 74 ASCII octets, then "ż" (2 octets) would end at octet 76: it must start the next line instead.
    const line = `SUMMARY:${"a".repeat(66)}żółć gęślą jaźń ${"ą".repeat(80)}`;
    const folded = foldLine(line);
    const physical = folded.split("\r\n").filter((part) => part !== "");
    for (const part of physical) expect(new TextEncoder().encode(part).length).toBeLessThanOrEqual(75);
    expect(physical[0]).toBe(`SUMMARY:${"a".repeat(66)}`);
    expect(physical[1].startsWith(" żółć")).toBe(true);
    expect(physical.slice(1).every((part) => part.startsWith(" "))).toBe(true);
    expect(folded.replace(/\r\n /g, "")).toBe(`${line}\r\n`);
    // Every line decodes as valid UTF-8 on its own.
    for (const part of physical) expect(new TextDecoder("utf-8", { fatal: true }).decode(new TextEncoder().encode(part))).toBe(part);
  });

  it("folds a long ASCII line at 75, then 74 octets after the leading space", () => {
    const line = `DESCRIPTION:${"x".repeat(200)}`;
    const physical = foldLine(line).split("\r\n").filter((part) => part !== "");
    expect(physical.map((part) => part.length)).toEqual([75, 75, 1 + (line.length - 75 - 74)]);
    expect(foldLine(line).replace(/\r\n /g, "")).toBe(`${line}\r\n`);
  });

  it("keeps a 4-byte character outside the BMP (𝄞) whole and every line at most 75 octets", () => {
    const line = `SUMMARY:${"ą".repeat(30)}𝄞${"ż".repeat(40)}𝄞`;
    const physical = foldLine(line).split("\r\n").filter((part) => part !== "");
    for (const part of physical) {
      expect(new TextEncoder().encode(part).length).toBeLessThanOrEqual(75);
      expect(new TextDecoder("utf-8", { fatal: true }).decode(new TextEncoder().encode(part))).toBe(part);
    }
    expect(foldLine(line).replace(/\r\n /g, "")).toBe(`${line}\r\n`);
  });

  it("keeps an emoji (a surrogate pair, 4 octets) whole", () => {
    const folded = foldLine(`DESCRIPTION:${"x".repeat(62)}🙂🙂`);
    const physical = folded.split("\r\n").filter((part) => part !== "");
    expect(physical[0]).toBe(`DESCRIPTION:${"x".repeat(62)}`);
    expect(physical[1]).toBe(" 🙂🙂");
  });
});

describe("RRULE", () => {
  it("writes every mode of the app's rules, always with WKST=MO", () => {
    expect(ruleValue("2027-03-03", rule({ interval: 2, weekdays: [1, 3, 5], count: 10 }), true))
      .toBe("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE,FR;COUNT=10;WKST=MO");
    expect(ruleValue("2027-01-31", rule({ frequency: "monthly", monthlyMode: "day", count: 5 }), false))
      .toBe("FREQ=MONTHLY;BYMONTHDAY=31;COUNT=5;WKST=MO");
    expect(ruleValue("2027-03-09", rule({ frequency: "monthly", monthlyMode: "weekday", count: 5 }), false))
      .toBe("FREQ=MONTHLY;BYDAY=2TU;COUNT=5;WKST=MO");
    expect(ruleValue("2027-01-29", rule({ frequency: "monthly", monthlyMode: "weekday", count: 5 }), false))
      .toBe("FREQ=MONTHLY;BYDAY=5FR;COUNT=5;WKST=MO");
    expect(ruleValue("2027-03-26", rule({ frequency: "monthly", monthlyMode: "last_weekday", count: 5 }), false))
      .toBe("FREQ=MONTHLY;BYDAY=-1FR;COUNT=5;WKST=MO");
    expect(ruleValue("2028-02-29", rule({ frequency: "yearly", count: 3 }), false))
      .toBe("FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=29;COUNT=3;WKST=MO");
    expect(ruleValue("2027-03-01", rule({ frequency: "daily", interval: 3, until: "2027-06-30" }), false))
      .toBe("FREQ=DAILY;INTERVAL=3;UNTIL=20270630;WKST=MO");
  });

  it("gives UNTIL the type of DTSTART: a date for all-day events, UTC end of the Warsaw day for timed ones", () => {
    // Summer (CEST, UTC+2) and winter (CET, UTC+1).
    expect(ruleValue("2027-03-01", rule({ frequency: "daily", until: "2027-06-30" }), true)).toContain("UNTIL=20270630T215959Z");
    expect(ruleValue("2027-01-01", rule({ frequency: "daily", until: "2027-01-31" }), true)).toContain("UNTIL=20270131T225959Z");
    expect(ruleValue("2027-01-01", rule({ frequency: "daily", until: "2027-01-31" }), false)).toContain("UNTIL=20270131;");
  });

  it("ends an endless series on 2100-12-31, where the app stops expanding", () => {
    expect(ruleValue("2027-03-02", rule({ weekdays: [2] }), false)).toContain("UNTIL=21001231;");
    expect(ruleValue("2027-03-02", rule({ weekdays: [2] }), true)).toContain("UNTIL=21001231T225959Z");
  });

  it("cuts a COUNT reaching past 2100 to the dates the app has, without UNTIL", () => {
    // Every 99 years from 2026: the second date (2125) is past the app's end.
    const value = ruleValue("2026-01-01", rule({ frequency: "yearly", interval: 99, count: 2 }), false);
    expect(value).toBe("FREQ=YEARLY;INTERVAL=99;BYMONTH=1;BYMONTHDAY=1;COUNT=1;WKST=MO");
    expect(ruleValue("2100-12-01", rule({ frequency: "daily", count: 50 }), true)).toContain("COUNT=31;");
  });

  it("gives every rule the day after which it has no occurrence (repeat_end_day)", () => {
    expect(ruleEndDay("2027-01-31", rule({ frequency: "monthly", monthlyMode: "day", count: 3 }))).toBe("2027-05-31");
    expect(ruleEndDay("2028-02-29", rule({ frequency: "yearly", count: 2 }))).toBe("2032-02-29");
    expect(ruleEndDay("2027-03-01", rule({ frequency: "daily", until: "2027-03-20" }))).toBe("2027-03-20");
    expect(ruleEndDay("2027-03-02", rule({ weekdays: [2] }))).toBe("2100-12-31");
    expect(ruleEndDay("2026-01-01", rule({ frequency: "yearly", interval: 99, count: 2 }))).toBe("2026-01-01");
  });

  it("converts Warsaw wall-clock times across both DST changes", () => {
    expect(warsawToUtc("2027-03-28", "01:30:00").toISOString()).toBe("2027-03-28T00:30:00.000Z");
    expect(warsawToUtc("2027-03-28", "03:30:00").toISOString()).toBe("2027-03-28T01:30:00.000Z");
    expect(warsawToUtc("2027-10-31", "04:00:00").toISOString()).toBe("2027-10-31T03:00:00.000Z");
  });
});

describe("calendar", () => {
  it("has the calendar header, the Warsaw time zone and CRLF line ends", () => {
    const text = calendar([]);
    const lines = unfold(text);
    expect(text.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(text.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
    expect(lines.slice(0, 8)).toEqual([
      "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Life OS//Kalendarz//PL", "CALSCALE:GREGORIAN",
      "X-WR-CALNAME:Life OS", "X-WR-TIMEZONE:Europe/Warsaw", "REFRESH-INTERVAL;VALUE=DURATION:PT1H", "X-PUBLISHED-TTL:PT1H",
    ]);
    expect(lines).toContain("BEGIN:VTIMEZONE");
    expect(lines).toContain("TZID:Europe/Warsaw");
    // A subscription is not an iTIP message.
    expect(lines.some((line) => line.startsWith("METHOD"))).toBe(false);
  });

  it("writes a timed event with TZID, a stable UID, SEQUENCE from the revision and only title, place and note", () => {
    const single = event({ title: "Dentysta; gabinet, 2", location: "ul. Kwiatowa 5", note: "Zabrać kartę\nI skierowanie", private: true });
    const [lines] = vevents(calendar([single]));
    expect(lines).toEqual([
      `UID:${single.id}@life-os`, "DTSTAMP:20261201T100000Z", "LAST-MODIFIED:20261201T100000Z", "SEQUENCE:3", "CLASS:PRIVATE",
      "CREATED:20261201T100000Z",
      "DTSTART;TZID=Europe/Warsaw:20270302T090000", "DTEND;TZID=Europe/Warsaw:20270302T100000",
      "SUMMARY:Dentysta\\; gabinet\\, 2", "LOCATION:ul. Kwiatowa 5", "DESCRIPTION:Zabrać kartę\\nI skierowanie",
    ]);
  });

  it("writes an all-day event as DATE with DTEND the next day, and a start without end without DTEND", () => {
    const [allDay, startOnly] = vevents(calendar([
      event({ day: "2027-12-31", startTime: null, endTime: null }), event({ day: "2028-01-05", endTime: null }),
    ]));
    expect(allDay).toContain("DTSTART;VALUE=DATE:20271231");
    expect(allDay).toContain("DTEND;VALUE=DATE:20280101");
    expect(startOnly).toContain("DTSTART;TZID=Europe/Warsaw:20280105T090000");
    expect(startOnly.some((line) => line.startsWith("DTEND"))).toBe(false);
  });

  it("writes EXDATE and RECURRENCE-ID from the rule date and the series' start time, the changed copy with its own", () => {
    const series = event({
      rule: rule({ weekdays: [2], count: 6 }),
      exceptions: [cancelled("2027-03-09"), changed("2027-03-16", { day: "2027-03-18", startTime: "17:00", endTime: null, title: "Basen później" })],
    });
    const [master, override] = vevents(calendar([series]));
    expect(master).toContain("RRULE:FREQ=WEEKLY;BYDAY=TU;COUNT=6;WKST=MO");
    expect(master).toContain("EXDATE;TZID=Europe/Warsaw:20270309T090000");
    expect(override).toEqual([
      `UID:${series.id}@life-os`, "DTSTAMP:20261201T100000Z", "LAST-MODIFIED:20261201T100000Z", "SEQUENCE:3",
      "RECURRENCE-ID;TZID=Europe/Warsaw:20270316T090000",
      "DTSTART;TZID=Europe/Warsaw:20270318T170000", "SUMMARY:Basen później",
    ]);
  });

  it("uses DATE for EXDATE and RECURRENCE-ID of an all-day series, also when the changed copy got a time", () => {
    const series = event({
      startTime: null, endTime: null, rule: rule({ weekdays: [2], count: 6 }),
      exceptions: [cancelled("2027-03-09"), changed("2027-03-16", { startTime: "08:00", endTime: "09:00" })],
    });
    const [master, override] = vevents(calendar([series]));
    expect(master).toContain("EXDATE;VALUE=DATE:20270309");
    expect(master).toContain("RRULE:FREQ=WEEKLY;BYDAY=TU;COUNT=6;WKST=MO");
    expect(override).toContain("RECURRENCE-ID;VALUE=DATE:20270316");
    expect(override).toContain("DTSTART;TZID=Europe/Warsaw:20270316T080000");
  });

  it("leaves out orphaned exceptions: dates off the rule, past its end, or under a single event", () => {
    const series = event({
      rule: rule({ weekdays: [2], until: "2027-03-23" }),
      exceptions: [cancelled("2027-03-10"), changed("2027-03-30"), cancelled("2027-03-16")],
    });
    const single = event({ day: "2027-05-05", exceptions: [cancelled("2027-05-05"), changed("2027-05-05")] });
    const events = vevents(calendar([series, single]));
    expect(events).toHaveLength(2);
    expect(events[0].filter((line) => line.startsWith("EXDATE"))).toEqual(["EXDATE;TZID=Europe/Warsaw:20270316T090000"]);
    expect(events.flat().some((line) => line.startsWith("RECURRENCE-ID"))).toBe(false);
  });

  it("after „To i następne” writes the old part with its UNTIL and the new series separately; an emptied part is left out", () => {
    // The old part kept 2027-03-02 and 2027-03-09 and both were cancelled: nothing left of it.
    const emptied = event({ rule: rule({ weekdays: [2], until: "2027-03-15" }), exceptions: [cancelled("2027-03-02"), cancelled("2027-03-09")] });
    const head = event({ rule: rule({ weekdays: [2], until: "2027-03-15" }) });
    const tail = event({ day: "2027-03-16", startTime: "18:00", endTime: "19:00", rule: rule({ weekdays: [2], count: 4 }) });
    expect(inFeed(emptied, "2026-01-01")).toBe(false);
    const events = vevents(calendar([emptied, head, tail]));
    expect(events).toHaveLength(2);
    expect(events[0]).toContain("RRULE:FREQ=WEEKLY;BYDAY=TU;UNTIL=20270315T225959Z;WKST=MO");
    expect(events[1]).toContain("RRULE:FREQ=WEEKLY;BYDAY=TU;COUNT=4;WKST=MO");
    expect(events[0][0]).not.toBe(events[1][0]);
  });

  it("keeps single events from the cutoff on and series with an occurrence from the cutoff on", () => {
    const cutoff = "2026-12-11";
    expect(inFeed(event({ day: "2026-12-10" }), cutoff)).toBe(false);
    expect(inFeed(event({ day: "2026-12-11" }), cutoff)).toBe(true);
    // Weekly from 2026-11-03 with 5 occurrences: the last one is 2026-12-01, before the cutoff.
    expect(inFeed(event({ day: "2026-11-03", rule: rule({ weekdays: [2], count: 5 }) }), cutoff)).toBe(false);
    expect(inFeed(event({ day: "2026-11-03", rule: rule({ weekdays: [2], count: 7 }) }), cutoff)).toBe(true);
    // The only occurrence left after the cutoff is cancelled…
    expect(inFeed(event({ day: "2026-11-03", rule: rule({ weekdays: [2], count: 7 }), exceptions: [cancelled("2026-12-15")] }), cutoff)).toBe(false);
    // …but one moved past the cutoff keeps the series.
    expect(inFeed(event({ day: "2026-11-03", rule: rule({ weekdays: [2], count: 5 }), exceptions: [changed("2026-12-01", { day: "2026-12-20" })] }), cutoff)).toBe(true);
  });
});

describe("qualification", () => {
  it("does not count cancelled or replaced rule days, and checks a changed copy by its own day", () => {
    const cutoff = "2027-01-02";
    // COUNT=1 on 2 January, moved to 1 January: nothing from the cutoff on.
    const moved = event({ day: "2027-01-02", rule: rule({ frequency: "daily", count: 1 }), exceptions: [changed("2027-01-02", { day: "2027-01-01" })] });
    expect(inFeed(moved, cutoff)).toBe(false);
    // Two days, the first moved back before the cutoff, the second cancelled.
    const both = event({
      day: "2027-01-02", rule: rule({ frequency: "daily", count: 2 }),
      exceptions: [changed("2027-01-02", { day: "2026-12-20" }), cancelled("2027-01-03")],
    });
    expect(inFeed(both, cutoff)).toBe(false);
    // The same with the second left as it is: shown.
    expect(inFeed({ ...both, exceptions: [both.exceptions[0]] }, cutoff)).toBe(true);
    // A copy moved forward past the cutoff from a rule day before it: shown.
    const forward = event({ day: "2026-12-01", rule: rule({ frequency: "daily", count: 1 }), exceptions: [changed("2026-12-01", { day: "2027-01-05" })] });
    expect(inFeed(forward, cutoff)).toBe(true);
    expect(qualifyFeed([moved, forward], cutoff).map((entry) => entry.event.id)).toEqual([forward.id]);
  });
});

describe("size limit", () => {
  it("leaves out whole entries that do not fit, never part of a series", () => {
    const note = "n".repeat(400);
    const series = event({
      rule: rule({ weekdays: [2], count: 40 }), note,
      exceptions: Array.from({ length: 30 }, (_, index) => changed(addDays("2027-03-02", 7 * index), { note: `${note}${index}` })),
    });
    const singles = Array.from({ length: 5 }, (_, index) => event({ day: addDays("2027-06-01", index), note }));
    const entries = qualifyFeed([...singles, series], "2026-01-01");
    const full = buildCalendar(entries, Number.POSITIVE_INFINITY);
    expect(full.omitted).toBe(0);
    const limit = Buffer.byteLength(full.text) - 1000;
    const cut = buildCalendar(entries, limit);
    expect(cut.omitted).toBe(1);
    expect(Buffer.byteLength(cut.text)).toBeLessThanOrEqual(limit);
    expect(cut.text).not.toContain(`UID:${series.id}`);
    expect(vevents(cut.text)).toHaveLength(5);
    expect(cut.text.endsWith("END:VCALENDAR\r\n")).toBe(true);
  });
});

describe("feed helpers", () => {
  it("cuts 12 months back, 29 February to 28 February", () => {
    expect(feedCutoff("2026-12-11")).toBe("2025-12-11");
    expect(feedCutoff("2028-02-29")).toBe("2027-02-28");
  });

  it("changes the ETag with a revision, a deleted event, an exception, the order and the cutoff", () => {
    const first = event();
    const second = event();
    const tag = (events: FeedEvent[], cutoff = "2026-01-01") => feedEtag(qualifyFeed(events, cutoff), cutoff);
    const base = tag([first, second]);
    expect(base).toMatch(/^W\/"[A-Za-z0-9_-]{32}"$/);
    expect(tag([first, second])).toBe(base);
    // The order decides which entries fit the size limit, so it is part of the tag.
    expect(tag([second, first])).not.toBe(base);
    expect(tag([first])).not.toBe(base);
    expect(tag([{ ...first, revision: 4 }, second])).not.toBe(base);
    expect(tag([{ ...first, rule: rule({ weekdays: [2] }), exceptions: [cancelled("2027-03-09")] }, second]))
      .not.toBe(tag([{ ...first, rule: rule({ weekdays: [2] }) }, second]));
    expect(tag([first, second], "2026-01-02")).not.toBe(base);
  });

  it("matches If-None-Match weakly, in a list and with *", () => {
    expect(etagMatches('W/"abc"', 'W/"abc"')).toBe(true);
    expect(etagMatches('"abc"', 'W/"abc"')).toBe(true);
    expect(etagMatches('"x", W/"abc"', 'W/"abc"')).toBe(true);
    expect(etagMatches("*", 'W/"abc"')).toBe(true);
    expect(etagMatches('W/"abd"', 'W/"abc"')).toBe(false);
    expect(etagMatches(null, 'W/"abc"')).toBe(false);
  });

  it("takes the client address only from the header named in TRUST_PROXY, the last X-Forwarded-For entry", () => {
    const headers = new Headers({ "x-forwarded-for": "6.6.6.6, 10.0.0.7", "x-real-ip": "10.0.0.8" });
    expect(clientAddress(headers, undefined)).toBeNull();
    expect(clientAddress(headers, "")).toBeNull();
    expect(clientAddress(headers, "X-Forwarded-For")).toBe("10.0.0.7");
    expect(clientAddress(headers, "x-real-ip")).toBe("10.0.0.8");
    expect(clientAddress(new Headers(), "x-real-ip")).toBeNull();
  });

  it("limits a client address to 60 a minute, a link to 30 per 10 minutes and 1500 a day", () => {
    let time = 1_000_000;
    const limits = createFeedLimits(() => time);
    for (let index = 0; index < 60; index += 1) expect(limits.takeAddress("10.0.0.1").allowed).toBe(true);
    expect(limits.takeAddress("10.0.0.1").allowed).toBe(false);
    expect(limits.takeAddress("10.0.0.2").allowed).toBe(true);
    for (let index = 0; index < 30; index += 1) expect(limits.takeLink("hash").allowed).toBe(true);
    expect(limits.takeLink("hash").allowed).toBe(false);
    // Three devices every 5 minutes for a day (864 fetches) stay within the daily window.
    const day = createFeedLimits(() => time);
    for (let index = 0; index < 864; index += 1) {
      expect(day.takeLink("apple").allowed).toBe(true);
      time += 100_000;
    }
  });

  it("accepts a 43-character base64url token with or without .ics and builds both addresses", () => {
    const token = "A".repeat(42) + "_";
    expect(parseFeedTokenParam(token)).toBe(token);
    expect(parseFeedTokenParam(`${token}.ics`)).toBe(token);
    expect(parseFeedTokenParam(`${token}x`)).toBeNull();
    expect(parseFeedTokenParam("../etc")).toBeNull();
    expect(hashFeedToken(token)).toMatch(/^[0-9a-f]{64}$/);
    expect(feedUrl("https://life.example/", token)).toBe(`https://life.example/kalendarz/ics/${token}.ics`);
  });
});

type Shown = { start: string; end: string; startUtc: string; endUtc: string };

/** Every occurrence of every series in `text` as ical.js reads it: local start and end, and both as UTC instants. */
function icalOccurrences(text: string): Map<string, Shown[]> {
  const parsedCalendar = new ICAL.Component(ICAL.parse(text));
  const zone = parsedCalendar.getFirstSubcomponent("vtimezone");
  if (zone) ICAL.TimezoneService.register(zone);
  const components = parsedCalendar.getAllSubcomponents("vevent");
  const masters = components.filter((component) => !component.hasProperty("recurrence-id"));
  const result = new Map<string, Shown[]>();
  for (const component of masters) {
    const uid = String(component.getFirstPropertyValue("uid"));
    const parsed = new ICAL.Event(component);
    for (const other of components) {
      if (other !== component && other.hasProperty("recurrence-id") && String(other.getFirstPropertyValue("uid")) === uid) parsed.relateException(other);
    }
    const shown: Shown[] = [];
    const iterator = parsed.iterator();
    // To the app's last day: the iterator itself ends the series (COUNT, UNTIL).
    for (let next = iterator.next(), guard = 0; next && guard < 50_000; next = iterator.next(), guard += 1) {
      if (next.toString().slice(0, 10) > "2100-12-31") break;
      const { startDate, endDate } = parsed.getOccurrenceDetails(next);
      shown.push({
        start: startDate.toString(), end: endDate.toString(),
        startUtc: startDate.isDate ? startDate.toString() : startDate.toJSDate().toISOString(),
        endUtc: endDate.isDate ? endDate.toString() : endDate.toJSDate().toISOString(),
      });
    }
    result.set(uid, shown.sort((left, right) => left.start.localeCompare(right.start)));
  }
  return result;
}

/** What Life OS shows for the series, in the same shape: wall-clock times in Warsaw, all-day events as dates. */
function appOccurrences(series: FeedEvent): Shown[] {
  return expandSeries(series, series.exceptions, "2000-01-01", "2100-12-31").map(({ day, startTime, endTime }) => {
    if (startTime === null) return { start: day, end: addDays(day, 1), startUtc: day, endUtc: addDays(day, 1) };
    const end = endTime ?? startTime;
    return {
      start: `${day}T${startTime}:00`, end: `${day}T${end}:00`,
      startUtc: warsawToUtc(day, `${startTime}:00`).toISOString(), endUtc: warsawToUtc(day, `${end}:00`).toISOString(),
    };
  }).sort((left, right) => left.start.localeCompare(right.start));
}

describe("the feed read by an independent parser (ical.js)", () => {
  const cases: { name: string; event: FeedEvent }[] = [
    { name: "every 2 weeks on Mon, Wed, Fri until a summer day", event: event({ day: "2027-03-03", rule: rule({ interval: 2, weekdays: [1, 3, 5], until: "2027-07-14" }) }) },
    { name: "23:30 daily until a summer day", event: event({ day: "2027-06-20", startTime: "23:30", endTime: null, rule: rule({ frequency: "daily", until: "2027-07-02" }) }) },
    { name: "23:30 daily until a winter day", event: event({ day: "2027-01-20", startTime: "23:30", endTime: "23:45", rule: rule({ frequency: "daily", until: "2027-02-02" }) }) },
    { name: "monthly on the 31st, 10 times, all day", event: event({ day: "2027-01-31", startTime: null, endTime: null, rule: rule({ frequency: "monthly", monthlyMode: "day", count: 10 }) }) },
    { name: "monthly on the 2nd Tuesday, endless (to 2100)", event: event({ day: "2027-03-09", startTime: "18:30", endTime: "20:00", rule: rule({ frequency: "monthly", monthlyMode: "weekday" }) }) },
    { name: "monthly on the 5th Friday, 6 times", event: event({ day: "2027-01-29", rule: rule({ frequency: "monthly", monthlyMode: "weekday", count: 6 }) }) },
    { name: "monthly on the last Friday, every 2 months, 8 times", event: event({ day: "2027-03-26", rule: rule({ frequency: "monthly", interval: 2, monthlyMode: "last_weekday", count: 8 }) }) },
    { name: "yearly on 29 February, endless (to 2100)", event: event({ day: "2028-02-29", startTime: null, endTime: null, rule: rule({ frequency: "yearly" }) }) },
    { name: "yearly every 99 years, COUNT past 2100", event: event({ day: "2026-01-01", rule: rule({ frequency: "yearly", interval: 99, count: 2 }) }) },
    { name: "every 3 days until a date, all day", event: event({ day: "2027-03-01", startTime: null, endTime: null, rule: rule({ frequency: "daily", interval: 3, until: "2027-04-30" }) }) },
    { name: "weekly evening across both DST changes", event: event({ day: "2027-03-14", startTime: "18:00", endTime: "19:30", rule: rule({ weekdays: [7], count: 40 }) }) },
    { name: "daily 09:00 endless (to 2100)", event: event({ day: "2090-01-01", rule: rule({ frequency: "daily" }) }) },
    {
      name: "weekly with a cancelled, a moved and a changed occurrence (COUNT counts before EXDATE)",
      event: event({
        day: "2027-03-02", rule: rule({ weekdays: [2, 4], count: 10 }),
        exceptions: [cancelled("2027-03-04"), changed("2027-03-09", { day: "2027-03-12", startTime: "07:15", endTime: "08:00" }), changed("2027-03-18", { title: "Basen z trenerem" })],
      }),
    },
    {
      name: "all-day weekly with a cancelled occurrence and one moved and given a time",
      event: event({
        day: "2027-05-03", startTime: null, endTime: null, rule: rule({ weekdays: [1], until: "2027-06-28" }),
        exceptions: [cancelled("2027-05-10"), changed("2027-05-17", { day: "2027-05-19", startTime: "12:00", endTime: "13:00" })],
      }),
    },
    {
      name: "timed weekly with one occurrence made all-day",
      event: event({ day: "2027-10-05", rule: rule({ weekdays: [2], count: 5 }), exceptions: [changed("2027-10-19", { startTime: null, endTime: null })] }),
    },
  ];

  for (const { name, event: series } of cases) {
    it(`expands like recurrence.ts, starts and ends, local and UTC: ${name}`, () => {
      const parsed = icalOccurrences(calendar([series], "2025-12-01")).get(`${series.id}@life-os`);
      const expected = appOccurrences(series);
      expect(expected.length).toBeGreaterThan(0);
      expect(parsed).toEqual(expected);
    });
  }
});

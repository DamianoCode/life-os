import ICAL from "ical.js";
import { describe, expect, it } from "vitest";
import {
  buildCalendar, escapeText, feedCutoff, feedEtag, foldLine, inFeed, ruleValue, warsawToUtc,
  type FeedEvent, type FeedException,
} from "../../src/modules/calendar/feed/ics";
import { feedUrls, hashFeedToken, parseFeedTokenParam } from "../../src/modules/calendar/feed/token";
import { etagMatches } from "../../src/modules/calendar/feed/http";
import { expandSeries, type RepeatRule } from "../../src/modules/calendar/recurrence";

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

  it("converts Warsaw wall-clock times across both DST changes", () => {
    expect(warsawToUtc("2027-03-28", "01:30:00").toISOString()).toBe("2027-03-28T00:30:00.000Z");
    expect(warsawToUtc("2027-03-28", "03:30:00").toISOString()).toBe("2027-03-28T01:30:00.000Z");
    expect(warsawToUtc("2027-10-31", "04:00:00").toISOString()).toBe("2027-10-31T03:00:00.000Z");
  });
});

describe("calendar", () => {
  it("has the calendar header, the Warsaw time zone and CRLF line ends", () => {
    const text = buildCalendar([], "2026-01-01");
    const lines = unfold(text);
    expect(text.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(text.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
    expect(lines.slice(0, 9)).toEqual([
      "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Life OS//Kalendarz//PL", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
      "X-WR-CALNAME:Life OS", "X-WR-TIMEZONE:Europe/Warsaw", "REFRESH-INTERVAL;VALUE=DURATION:PT1H", "X-PUBLISHED-TTL:PT1H",
    ]);
    expect(lines).toContain("BEGIN:VTIMEZONE");
    expect(lines).toContain("TZID:Europe/Warsaw");
  });

  it("writes a timed event with TZID, a stable UID, SEQUENCE from the revision and only title, place and note", () => {
    const single = event({ title: "Dentysta; gabinet, 2", location: "ul. Kwiatowa 5", note: "Zabrać kartę\nI skierowanie", private: true });
    const [lines] = vevents(buildCalendar([single], "2026-01-01"));
    expect(lines).toEqual([
      `UID:${single.id}@life-os`, "DTSTAMP:20261201T100000Z", "LAST-MODIFIED:20261201T100000Z", "SEQUENCE:3", "CLASS:PRIVATE",
      "CREATED:20261201T100000Z",
      "DTSTART;TZID=Europe/Warsaw:20270302T090000", "DTEND;TZID=Europe/Warsaw:20270302T100000",
      "SUMMARY:Dentysta\\; gabinet\\, 2", "LOCATION:ul. Kwiatowa 5", "DESCRIPTION:Zabrać kartę\\nI skierowanie",
    ]);
  });

  it("writes an all-day event as DATE with DTEND the next day, and a start without end without DTEND", () => {
    const [allDay, startOnly] = vevents(buildCalendar([
      event({ day: "2027-12-31", startTime: null, endTime: null }), event({ day: "2028-01-05", endTime: null }),
    ], "2026-01-01"));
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
    const [master, override] = vevents(buildCalendar([series], "2026-01-01"));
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
    const [master, override] = vevents(buildCalendar([series], "2026-01-01"));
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
    const events = vevents(buildCalendar([series, single], "2026-01-01"));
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
    const events = vevents(buildCalendar([emptied, head, tail], "2026-01-01"));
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

describe("feed helpers", () => {
  it("cuts 12 months back, 29 February to 28 February", () => {
    expect(feedCutoff("2026-12-11")).toBe("2025-12-11");
    expect(feedCutoff("2028-02-29")).toBe("2027-02-28");
  });

  it("changes the ETag with a revision, a deleted event, an exception and the cutoff; not with the order", () => {
    const first = event();
    const second = event();
    const tag = feedEtag([first, second], "2026-01-01");
    expect(tag).toMatch(/^W\/"[A-Za-z0-9_-]{32}"$/);
    expect(feedEtag([second, first], "2026-01-01")).toBe(tag);
    expect(feedEtag([first], "2026-01-01")).not.toBe(tag);
    expect(feedEtag([{ ...first, revision: 4 }, second], "2026-01-01")).not.toBe(tag);
    expect(feedEtag([{ ...first, exceptions: [cancelled("2027-03-09")] }, second], "2026-01-01")).not.toBe(tag);
    expect(feedEtag([first, second], "2026-01-02")).not.toBe(tag);
  });

  it("matches If-None-Match weakly, in a list and with *", () => {
    expect(etagMatches('W/"abc"', 'W/"abc"')).toBe(true);
    expect(etagMatches('"abc"', 'W/"abc"')).toBe(true);
    expect(etagMatches('"x", W/"abc"', 'W/"abc"')).toBe(true);
    expect(etagMatches("*", 'W/"abc"')).toBe(true);
    expect(etagMatches('W/"abd"', 'W/"abc"')).toBe(false);
    expect(etagMatches(null, 'W/"abc"')).toBe(false);
  });

  it("accepts a 43-character base64url token with or without .ics and builds both addresses", () => {
    const token = "A".repeat(42) + "_";
    expect(parseFeedTokenParam(token)).toBe(token);
    expect(parseFeedTokenParam(`${token}.ics`)).toBe(token);
    expect(parseFeedTokenParam(`${token}x`)).toBeNull();
    expect(parseFeedTokenParam("../etc")).toBeNull();
    expect(hashFeedToken(token)).toMatch(/^[0-9a-f]{64}$/);
    expect(feedUrls("https://life.example/", token)).toEqual({
      https: `https://life.example/kalendarz/ics/${token}.ics`, webcal: `webcal://life.example/kalendarz/ics/${token}.ics`,
    });
  });
});

/** Occurrences (day and start time, local) of every VEVENT series in `text`, expanded by ical.js, from `from` to `to`. */
function icalOccurrences(text: string, from: string, to: string): Map<string, string[]> {
  const calendar = new ICAL.Component(ICAL.parse(text));
  const zone = calendar.getFirstSubcomponent("vtimezone");
  if (zone) ICAL.TimezoneService.register(zone);
  const components = calendar.getAllSubcomponents("vevent");
  const masters = components.filter((component) => !component.hasProperty("recurrence-id"));
  const result = new Map<string, string[]>();
  for (const component of masters) {
    const uid = String(component.getFirstPropertyValue("uid"));
    const parsed = new ICAL.Event(component);
    for (const other of components) {
      if (other !== component && other.hasProperty("recurrence-id") && String(other.getFirstPropertyValue("uid")) === uid) parsed.relateException(other);
    }
    const shown: string[] = [];
    const iterator = parsed.iterator();
    for (let next = iterator.next(), guard = 0; next && guard < 20_000; next = iterator.next(), guard += 1) {
      // Rule dates past the range (plus the furthest an occurrence is moved in these tests) end the walk.
      if (next.toString().slice(0, 10) > "2032-12-31") break;
      const details = parsed.getOccurrenceDetails(next);
      const start = details.startDate.toString();
      const day = start.slice(0, 10);
      if (day >= from && day <= to) shown.push(`${day} ${details.startDate.isDate ? "" : start.slice(11, 16)}`.trim());
    }
    result.set(uid, shown.sort());
  }
  return result;
}

describe("the feed read by an independent parser (ical.js)", () => {
  const from = "2026-12-01";
  const to = "2030-12-31";
  const cases: { name: string; event: FeedEvent }[] = [
    { name: "every 2 weeks on Mon, Wed, Fri until a summer day", event: event({ day: "2027-03-03", rule: rule({ interval: 2, weekdays: [1, 3, 5], until: "2027-07-14" }) }) },
    { name: "23:30 daily until a summer day", event: event({ day: "2027-06-20", startTime: "23:30", endTime: null, rule: rule({ frequency: "daily", until: "2027-07-02" }) }) },
    { name: "23:30 daily until a winter day", event: event({ day: "2027-01-20", startTime: "23:30", endTime: "23:45", rule: rule({ frequency: "daily", until: "2027-02-02" }) }) },
    { name: "monthly on the 31st, 10 times, all day", event: event({ day: "2027-01-31", startTime: null, endTime: null, rule: rule({ frequency: "monthly", monthlyMode: "day", count: 10 }) }) },
    { name: "monthly on the 2nd Tuesday, endless", event: event({ day: "2027-03-09", startTime: "18:30", endTime: "20:00", rule: rule({ frequency: "monthly", monthlyMode: "weekday" }) }) },
    { name: "monthly on the 5th Friday, 6 times", event: event({ day: "2027-01-29", rule: rule({ frequency: "monthly", monthlyMode: "weekday", count: 6 }) }) },
    { name: "monthly on the last Friday, every 2 months, 8 times", event: event({ day: "2027-03-26", rule: rule({ frequency: "monthly", interval: 2, monthlyMode: "last_weekday", count: 8 }) }) },
    { name: "yearly on 29 February, 3 times, all day", event: event({ day: "2028-02-29", startTime: null, endTime: null, rule: rule({ frequency: "yearly", count: 3 }) }) },
    { name: "every 3 days until a date, all day", event: event({ day: "2027-03-01", startTime: null, endTime: null, rule: rule({ frequency: "daily", interval: 3, until: "2027-04-30" }) }) },
    { name: "weekly across the October DST change", event: event({ day: "2027-10-17", startTime: "02:30", endTime: "03:30", rule: rule({ weekdays: [7], count: 4 }) }) },
    {
      name: "weekly with a cancelled, a moved and a changed occurrence (COUNT counts before EXDATE)",
      event: event({
        day: "2027-03-02", rule: rule({ weekdays: [2, 4], count: 10 }),
        exceptions: [cancelled("2027-03-04"), changed("2027-03-09", { day: "2027-03-12", startTime: "07:15" }), changed("2027-03-18", { title: "Basen z trenerem" })],
      }),
    },
    {
      name: "all-day weekly with a cancelled occurrence and one moved and given a time",
      event: event({
        day: "2027-05-03", startTime: null, endTime: null, rule: rule({ weekdays: [1], until: "2027-06-28" }),
        exceptions: [cancelled("2027-05-10"), changed("2027-05-17", { day: "2027-05-19", startTime: "12:00", endTime: "13:00" })],
      }),
    },
  ];

  for (const { name, event: series } of cases) {
    it(`expands like recurrence.ts: ${name}`, () => {
      const text = buildCalendar([series], "2025-12-01");
      const parsed = icalOccurrences(text, from, to).get(`${series.id}@life-os`);
      const expected = expandSeries(series, series.exceptions, from, to)
        .map((occurrence) => `${occurrence.day} ${occurrence.startTime ?? ""}`.trim()).sort();
      expect(expected.length).toBeGreaterThan(0);
      expect(parsed).toEqual(expected);
    });
  }
});

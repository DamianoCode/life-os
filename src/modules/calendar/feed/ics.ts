/**
 * The ICS feed (RFC 5545) of one person's calendar: pure text building, no database, no clock.
 * Same input, same bytes: DTSTAMP comes from the event's own `updatedAt`, so the ETag can come from the rows.
 *
 * - Times are local to the household (`Europe/Warsaw`), so timed events carry `TZID=Europe/Warsaw` with its VTIMEZONE.
 *   A floating time (no zone) is read differently by clients: Outlook takes it as UTC.
 * - All-day events: `DTSTART;VALUE=DATE` and `DTEND` the next day.
 * - A series: RRULE (always `WKST=MO`, `UNTIL` of the DTSTART's type: DATE, or a UTC DATE-TIME as RFC 5545 requires
 *   with TZID; an endless series ends 2100-12-31, where the app stops), EXDATE for cancelled occurrences and one VEVENT
 *   with the same UID and RECURRENCE-ID for every changed one. EXDATE and RECURRENCE-ID are the rule date with the
 *   series' own start time (its DTSTART), never the time of the changed copy.
 * - Exceptions on days the rule does not have (or under a single event) are left out; a series with no occurrence
 *   from `cutoff` on (none left at all, or all before it) is left out. `qualifyFeed` decides this once per response.
 * - No `METHOD`: a subscription is not an iTIP message (PUBLISH would also need an ORGANIZER on every event).
 */
import { createHash } from "node:crypto";
import { addDays } from "../../../lib/iso-day";
import { householdTimeZone } from "../../../lib/warsaw-date";
import {
  isoWeekday, occurrencesBetween, repeatLimits, weekdayOrdinal, type OccurrenceException, type OccurrenceFields, type RepeatRule,
} from "../recurrence";

export type FeedException = OccurrenceException & { updatedAt: Date };

/** A single event or a series, as the feed sees it: times "HH:MM", no household, no people. */
export type FeedEvent = OccurrenceFields & {
  id: string;
  private: boolean;
  rule: RepeatRule | null;
  revision: number;
  createdAt: Date;
  updatedAt: Date;
  exceptions: readonly FeedException[];
};

export const feedCalendarName = "Life OS";
/** Suggested refresh for clients that honour it (Google ignores it and refreshes on its own, rarely). */
export const feedRefresh = "PT1H";
/** Changes when the generated text changes for the same rows, so clients holding an old ETag get the new text. */
export const feedFormatVersion = "2";
/** The largest body sent (UTF-8 octets); entries that do not fit are left out whole, never half a series. */
export const feedMaxBytes = 4 * 1024 * 1024;
const uidDomain = "life-os";

const weekdayCodes = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"] as const;

/** TEXT value escaping (RFC 5545 3.3.11): backslash, semicolon, comma, line breaks. */
export function escapeText(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r\n|\r|\n/g, "\\n");
}

/**
 * Folds one content line into lines of at most 75 octets (RFC 5545 3.1), each continuation starting with a space,
 * never inside a UTF-8 character (nor between the halves of a surrogate pair). Lines end with CRLF.
 */
export function foldLine(line: string): string {
  // Most lines are short ASCII: no work beyond one test.
  const ascii = /^[\x00-\x7f]*$/.test(line);
  if (ascii && line.length <= 75) return `${line}\r\n`;
  if (ascii) {
    const parts = [line.slice(0, 75)];
    for (let index = 75; index < line.length; index += 74) parts.push(line.slice(index, index + 74));
    return `${parts.join("\r\n ")}\r\n`;
  }
  const parts: string[] = [];
  let from = 0;
  let size = 0;
  for (let index = 0; index < line.length;) {
    const point = line.codePointAt(index)!;
    const units = point > 0xffff ? 2 : 1;
    const bytes = point < 0x80 ? 1 : point < 0x800 ? 2 : point < 0x10000 ? 3 : 4;
    // The first line holds 75 octets, a continuation 74 after its leading space.
    if (size + bytes > (parts.length === 0 ? 75 : 74)) {
      parts.push(line.slice(from, index));
      from = index;
      size = 0;
    }
    size += bytes;
    index += units;
  }
  parts.push(line.slice(from));
  return `${parts.join("\r\n ")}\r\n`;
}

const compactDay = (day: string) => day.replaceAll("-", "");
const compactTime = (time: string) => `${time.slice(0, 2)}${time.slice(3, 5)}00`;

/** A UTC instant as `YYYYMMDDTHHMMSSZ`. */
export function utcStamp(instant: Date): string {
  return instant.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

const offsetFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: householdTimeZone, hourCycle: "h23",
  year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
});

/** Minutes Warsaw is ahead of UTC at `instant` (60 in winter, 120 in summer). */
function warsawOffsetMinutes(instant: number): number {
  const parts = Object.fromEntries(offsetFormat.formatToParts(new Date(instant)).map(({ type, value }) => [type, value]));
  const local = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
  return Math.round((local - instant) / 60_000);
}

/** The UTC instant of a Warsaw wall-clock time (`HH:MM:SS`) on `day`. */
export function warsawToUtc(day: string, time: string): Date {
  const [hours, minutes, seconds] = time.split(":").map(Number);
  const wall = Date.parse(`${day}T00:00:00Z`) + ((hours * 60 + minutes) * 60 + (seconds ?? 0)) * 1000;
  const guess = wall - warsawOffsetMinutes(wall) * 60_000;
  return new Date(wall - warsawOffsetMinutes(guess) * 60_000);
}

/** A DATE or a Warsaw DATE-TIME property: `DTSTART;VALUE=DATE:20270302` or `DTSTART;TZID=Europe/Warsaw:20270302T090000`. */
function dateProperty(name: string, day: string, time: string | null): string {
  return time === null
    ? `${name};VALUE=DATE:${compactDay(day)}`
    : `${name};TZID=${householdTimeZone}:${compactDay(day)}T${compactTime(time)}`;
}

/** The RRULE value; `timed` decides the type of UNTIL (it follows DTSTART). */
export function ruleValue(start: string, rule: RepeatRule, timed: boolean): string {
  const parts = [`FREQ=${rule.frequency.toUpperCase()}`];
  if (rule.interval > 1) parts.push(`INTERVAL=${rule.interval}`);
  const startDate = new Date(`${start}T00:00:00Z`);
  if (rule.frequency === "weekly") {
    parts.push(`BYDAY=${(rule.weekdays ?? [isoWeekday(start)]).map((weekday) => weekdayCodes[weekday - 1]).join(",")}`);
  } else if (rule.frequency === "monthly") {
    const code = weekdayCodes[isoWeekday(start) - 1];
    const mode = rule.monthlyMode ?? "day";
    if (mode === "day") parts.push(`BYMONTHDAY=${startDate.getUTCDate()}`);
    else if (mode === "weekday") parts.push(`BYDAY=${weekdayOrdinal(start)}${code}`);
    else parts.push(`BYDAY=-1${code}`);
  } else if (rule.frequency === "yearly") {
    parts.push(`BYMONTH=${startDate.getUTCMonth() + 1}`, `BYMONTHDAY=${startDate.getUTCDate()}`);
  }
  if (rule.count !== null) {
    // The app stops at 2100-12-31: a COUNT reaching past it is cut to the dates before (no UNTIL beside COUNT).
    parts.push(`COUNT=${occurrencesBetween(start, rule, start, repeatLimits.lastDay, rule.count).length}`);
  } else {
    const until = rule.until ?? repeatLimits.lastDay;
    parts.push(`UNTIL=${timed ? utcStamp(warsawToUtc(until, "23:59:59")) : compactDay(until)}`);
  }
  parts.push("WKST=MO");
  return parts.join(";");
}

export type ChangedException = FeedException & { cancelled: false };
/** A series as the feed writes it: its valid exceptions only. */
export type FeedSeries = { cancelled: FeedException[]; changed: ChangedException[] };
/** One qualified event: a single event (`series` null) or a series with what of it goes into the feed. */
export type FeedEntry = { event: FeedEvent; series: FeedSeries | null };

/**
 * What of a series goes into the feed, or null when nothing of it is shown from `cutoff` on. Exceptions on days the
 * rule does not have are dropped. Shown means a rule day from `cutoff` on that is neither cancelled nor replaced by a
 * changed copy, or a changed copy whose own day is from `cutoff` on.
 */
export function feedSeries(event: FeedEvent, cutoff: string): FeedSeries | null {
  const { rule } = event;
  if (!rule) return null;
  const days = event.exceptions.map((exception) => exception.occurrenceDay).sort();
  // One expansion over the exceptions' span (COUNT rules walk from the start anyway).
  const valid = new Set(days.length > 0 ? occurrencesBetween(event.day, rule, days[0], days[days.length - 1]) : []);
  const kept = event.exceptions.filter((exception) => valid.has(exception.occurrenceDay))
    .sort((left, right) => left.occurrenceDay.localeCompare(right.occurrenceDay));
  const cancelled = kept.filter((exception) => exception.cancelled);
  const changed = kept.filter((exception): exception is ChangedException => !exception.cancelled);
  if (changed.some((exception) => exception.day >= cutoff)) return { cancelled, changed };
  // Rule days taken by an exception never count; looking one past all of them is enough.
  const taken = new Set(kept.map((exception) => exception.occurrenceDay));
  const ruleDays = occurrencesBetween(event.day, rule, cutoff, repeatLimits.lastDay, taken.size + 1);
  return ruleDays.some((day) => !taken.has(day)) ? { cancelled, changed } : null;
}

/** The events of a feed generated with this `cutoff` (12 months back), each qualified once, in the given order. */
export function qualifyFeed(events: readonly FeedEvent[], cutoff: string): FeedEntry[] {
  const entries: FeedEntry[] = [];
  for (const event of events) {
    if (!event.rule) {
      if (event.day >= cutoff) entries.push({ event, series: null });
      continue;
    }
    const series = feedSeries(event, cutoff);
    if (series) entries.push({ event, series });
  }
  return entries;
}

function fieldLines(fields: OccurrenceFields): string[] {
  const lines = [dateProperty("DTSTART", fields.day, fields.startTime)];
  if (fields.startTime === null) lines.push(dateProperty("DTEND", addDays(fields.day, 1), null));
  else if (fields.endTime !== null) lines.push(dateProperty("DTEND", fields.day, fields.endTime));
  lines.push(`SUMMARY:${escapeText(fields.title)}`);
  if (fields.location) lines.push(`LOCATION:${escapeText(fields.location)}`);
  if (fields.note) lines.push(`DESCRIPTION:${escapeText(fields.note)}`);
  return lines;
}

function eventLines({ event, series }: FeedEntry): string[] {
  const uid = `UID:${event.id}@${uidDomain}`;
  const common = (updatedAt: Date) => [
    uid, `DTSTAMP:${utcStamp(updatedAt)}`, `LAST-MODIFIED:${utcStamp(updatedAt)}`, `SEQUENCE:${event.revision}`,
    ...(event.private ? ["CLASS:PRIVATE"] : []),
  ];
  if (!event.rule || !series) {
    return ["BEGIN:VEVENT", ...common(event.updatedAt), `CREATED:${utcStamp(event.createdAt)}`, ...fieldLines(event), "END:VEVENT"];
  }
  const timed = event.startTime !== null;
  const lines = [
    "BEGIN:VEVENT", ...common(event.updatedAt), `CREATED:${utcStamp(event.createdAt)}`, ...fieldLines(event),
    `RRULE:${ruleValue(event.day, event.rule, timed)}`,
    ...series.cancelled.map((exception) => dateProperty("EXDATE", exception.occurrenceDay, event.startTime)),
    "END:VEVENT",
  ];
  for (const exception of series.changed) {
    lines.push(
      "BEGIN:VEVENT", ...common(exception.updatedAt),
      dateProperty("RECURRENCE-ID", exception.occurrenceDay, event.startTime),
      ...fieldLines(exception), "END:VEVENT",
    );
  }
  return lines;
}

/** Europe/Warsaw since 1996 (EU rules): CEST from the last Sunday of March, CET from the last Sunday of October. */
const warsawTimeZone = [
  "BEGIN:VTIMEZONE", `TZID:${householdTimeZone}`, `X-LIC-LOCATION:${householdTimeZone}`,
  "BEGIN:DAYLIGHT", "TZOFFSETFROM:+0100", "TZOFFSETTO:+0200", "TZNAME:CEST", "DTSTART:19700329T020000",
  "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU", "END:DAYLIGHT",
  "BEGIN:STANDARD", "TZOFFSETFROM:+0200", "TZOFFSETTO:+0100", "TZNAME:CET", "DTSTART:19701025T030000",
  "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU", "END:STANDARD",
  "END:VTIMEZONE",
];

/**
 * The whole VCALENDAR (CRLF line ends, folded) from qualified entries, taken in their order (most important first)
 * while they fit `maxBytes`; an entry that does not fit is left out whole and counted in `omitted`.
 */
export function buildCalendar(entries: readonly FeedEntry[], maxBytes = feedMaxBytes): { text: string; omitted: number } {
  const head = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Life OS//Kalendarz//PL", "CALSCALE:GREGORIAN",
    `X-WR-CALNAME:${escapeText(feedCalendarName)}`, `X-WR-TIMEZONE:${householdTimeZone}`,
    `REFRESH-INTERVAL;VALUE=DURATION:${feedRefresh}`, `X-PUBLISHED-TTL:${feedRefresh}`,
    ...warsawTimeZone,
  ].map(foldLine).join("");
  const tail = foldLine("END:VCALENDAR");
  const blocks = [head];
  let size = Buffer.byteLength(head) + Buffer.byteLength(tail);
  let omitted = 0;
  for (const entry of entries) {
    const block = eventLines(entry).map(foldLine).join("");
    const bytes = Buffer.byteLength(block);
    if (size + bytes > maxBytes) {
      omitted += 1;
      continue;
    }
    blocks.push(block);
    size += bytes;
  }
  blocks.push(tail);
  return { text: blocks.join(""), omitted };
}

/**
 * A weak ETag from what the text is built from: every entry's id, revision and change time (series, then exceptions),
 * in order, the cutoff day and the format version. A deleted event or a lost household changes the set, so the tag changes too.
 */
export function feedEtag(entries: readonly FeedEntry[], cutoff: string): string {
  const hash = createHash("sha256").update(`${feedFormatVersion}|${cutoff}`);
  // In the entries' order: it decides which entries fit the size limit.
  for (const { event } of entries) {
    hash.update(`|${event.id}:${event.revision}:${event.updatedAt.getTime()}`);
    const exceptions = [...event.exceptions].sort((left, right) => left.occurrenceDay.localeCompare(right.occurrenceDay));
    for (const exception of exceptions) hash.update(`,${exception.occurrenceDay}:${exception.updatedAt.getTime()}`);
  }
  return `W/"${hash.digest("base64url").slice(0, 32)}"`;
}

/** The day 12 months before `today` (29 February goes to 28 February). */
export function feedCutoff(today: string): string {
  const [year, month, day] = today.split("-").map(Number);
  const last = new Date(Date.UTC(year - 1, month, 0)).getUTCDate();
  return `${year - 1}-${String(month).padStart(2, "0")}-${String(Math.min(day, last)).padStart(2, "0")}`;
}

import Link from "next/link";
import type { ReactNode } from "react";
import { formatAmount } from "@/modules/budget/plan";
import { formatQuantity } from "@/modules/kitchen/ingredients";
import { expiryStatus } from "@/modules/pantry/expiry";
import { calendarItemKey, formatExpenseTotal, visibleForCell } from "@/modules/calendar/group";
import { calendarKinds, type CalendarItem, type CalendarKind } from "@/modules/calendar/types";
import { slotLabels, dayNumber, shortWeekdayLabel } from "../_meal-plan/plan-text";
import { expiryPhrase, expiryTone } from "../_pantry/pantry-text";
import { servingsLabel } from "../_recipes/recipe-text";
import { RepeatIcon, StrokeIcon } from "../icons";
import { chipParts, dayLabel, dayName, emptyRunLabel, expenseCountLabel } from "./calendar-text";

const kindPaths: Record<CalendarKind, ReactNode> = {
  event: <path d="M4.5 6.5h15v13h-15zM4.5 10.5h15M8.5 4.5v4M15.5 4.5v4M10.5 15h3" />,
  task: <path d="M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17zM8.5 12.2l2.4 2.4 4.6-4.8" />,
  bill: <path d="M19 9.5A7.5 7.5 0 0 0 5.6 7.6M5 4.5v3.5h3.5M5 14.5a7.5 7.5 0 0 0 13.4 1.9M19 19.5V16h-3.5M12 9.5v5" />,
  meal: <path d="M5 20.5h14M6.5 20.5c-1.5-2.5-2-5-2-8h15c0 3-.5 5.5-2 8M9 9c0-2 1.5-2 1.5-4M13.5 9c0-2 1.5-2 1.5-4" />,
  expiry: <path d="M7 3.5h10M7 20.5h10M8 3.5c0 4 4 5.5 4 8.5s-4 4.5-4 8.5M16 3.5c0 4-4 5.5-4 8.5s4 4.5 4 8.5" />,
  expenses: <path d="M3.5 8.5h17v11h-17zM3.5 8.5l2.5-4h12l2.5 4M15 14h2.5" />,
};

/** The glyph of a kind; its hue comes from `[data-kind]`. */
export function KindIcon({ kind, size = 16 }: { kind: CalendarKind; size?: number }) {
  return <StrokeIcon size={size}>{kindPaths[kind]}</StrokeIcon>;
}

/** A small padlock for private events. */
export function LockIcon({ size = 14 }: { size?: number }) {
  return <StrokeIcon size={size}><path d="M6.5 10.5h11v9h-11zM9 10.5V8a3 3 0 0 1 6 0v2.5" /></StrokeIcon>;
}

/** Said after a repeating entry's title, for screen readers. */
export const repeatsText = " (powtarza się)";

const repeats = (item: CalendarItem) => item.kind === "event" ? item.occurrence !== null : item.kind === "task" && item.repeats;
/** A coming day of a repeating task: drawn with a dashed outline, so it does not look like a task to do. */
const isForecast = (item: CalendarItem) => item.kind === "task" && item.forecast;

/** Where an entry leads; the calendar passes its own for events, so the open view and filters are kept. */
export type EntryHref = (item: CalendarItem) => string;
const ownHref: EntryHref = (item) => item.href;

/** Expiry items take the /zapasy tone of their date: past, within three days, within a week. */
const toneOf = (item: CalendarItem, today: string) => item.kind === "expiry" ? expiryTone(expiryStatus(item.date, today)) : undefined;

/** A finished task or a paid bill: struck through, with its word for screen readers. */
const doneWord = (item: CalendarItem) => item.kind === "task" && item.done ? "zrobione" : item.kind === "bill" && item.paid ? "zapłacone" : null;

/** One entry in a month cell: kind dot and text (CSS leaves out what a narrow cell has no room for); done tasks and paid bills are struck through. */
function Chip({ item, today }: { item: CalendarItem; today: string }) {
  const { lead, text } = chipParts(item);
  return (
    <span className="cal-chip" data-kind={item.kind} data-done={doneWord(item) !== null || undefined}
      data-forecast={isForecast(item) || undefined} data-tone={toneOf(item, today)}>
      <span className="cal-dot" aria-hidden="true" />
      <span className="cal-chip-text">{lead && <span className="cal-chip-lead">{lead} </span>}{text}</span>
      {repeats(item) && <span className="cal-chip-repeat"><RepeatIcon size={12} /><span className="sr-only">{repeatsText}</span></span>}
      {item.kind === "event" && item.private && <span className="cal-chip-lock"><LockIcon size={12} /><span className="sr-only"> (prywatne)</span></span>}
      {doneWord(item) && <span className="sr-only"> ({doneWord(item)})</span>}
    </span>
  );
}

/** The second line of an entry: who, which meal, how much, how soon. */
export function entryMeta(item: CalendarItem, today: string): string | null {
  switch (item.kind) {
    case "task": {
      const who = item.shared ? (item.assigneeName ?? "Wspólne") : "Prywatne";
      return [item.done ? "Zrobione" : item.forecast ? "Zapowiedź" : null, item.time, who].filter(Boolean).join(" · ");
    }
    case "bill": {
      const amount = `${item.estimated ? "ok. " : ""}${formatAmount(BigInt(item.amountMinor))}`;
      return `${amount} · ${item.paid ? "zapłacone" : item.date < today ? "po terminie" : "do zapłaty"}`;
    }
    case "meal": return `${slotLabels[item.slot]} · ${servingsLabel(item.servings)}`;
    case "expiry": {
      const amount = formatQuantity(item.quantity, item.unit);
      const when = expiryPhrase(item.date, today);
      // "po terminie 2 dni" says the word itself.
      return [amount, item.date < today ? when : `termin ${when}`].filter(Boolean).join(" · ");
    }
    case "expenses": return expenseCountLabel(item.count);
    case "event": return [item.time && (item.endTime ? `${item.time}–${item.endTime}` : item.time), item.location].filter(Boolean).join(" · ") || null;
  }
}

/**
 * One entry as a link to where it lives (the task list, the bill, the recipe or week, the pantry, the month's expenses,
 * an event's edit form in the day panel). Private events add a padlock and "Prywatne" to the second line.
 */
export function EntryLink({ item, today, href = ownHref }: { item: CalendarItem; today: string; href?: EntryHref }) {
  const meta = entryMeta(item, today);
  const locked = item.kind === "event" && item.private;
  const title = item.kind === "expenses" ? `Wydatki ${formatExpenseTotal(item.totalMinor)}` : item.title;
  return (
    <Link className="cal-entry" href={href(item)} data-kind={item.kind}
      data-done={doneWord(item) !== null || undefined} data-forecast={isForecast(item) || undefined}
      data-tone={toneOf(item, today)}>
      <span className="cal-entry-icon" aria-hidden="true"><KindIcon kind={item.kind} /></span>
      <span className="cal-entry-text">
        <span className="cal-entry-title">
          {title}{doneWord(item) && <span className="sr-only"> ({doneWord(item)})</span>}
          {repeats(item) && <span className="cal-entry-repeat"><RepeatIcon size={13} /><span className="sr-only">{repeatsText}</span></span>}
        </span>
        {(meta || locked) && (
          <span className="cal-entry-meta">
            {meta}
            {locked && <>{meta && " · "}<span className="cal-private"><LockIcon size={13} />Prywatne</span></>}
          </span>
        )}
      </span>
    </Link>
  );
}

export function Entries({ items, today, entryHref }: { items: readonly CalendarItem[]; today: string; entryHref?: EntryHref }) {
  return (
    <ul className="cal-entries">
      {items.map((item) => <li key={calendarItemKey(item)}><EntryLink item={item} today={today} href={entryHref} /></li>)}
    </ul>
  );
}

const weekdayHeads = ["Pon", "Wt", "Śr", "Czw", "Pt", "Sob", "Nd"];

/**
 * Six weeks from Monday as a list of day cells. The day number is a link that opens the day panel and,
 * stretched over the cell, makes the whole cell clickable; the chips are plain text inside the cell.
 * On phones the chips fold into one dot per kind.
 */
export function MonthGrid({ label, days, byDay, today, dayHref }: {
  label: string;
  days: readonly { date: string; inMonth: boolean }[];
  byDay: ReadonlyMap<string, CalendarItem[]>;
  today: string;
  dayHref: (day: string) => string;
}) {
  return (
    <section className="cal-month panel" aria-label={`Miesiąc: ${label}`}>
      <div className="cal-weekdays" aria-hidden="true">{weekdayHeads.map((day) => <span key={day}>{day}</span>)}</div>
      <ol className="cal-month-grid">
        {days.map(({ date, inMonth }) => {
          const items = byDay.get(date) ?? [];
          const { shown, more } = visibleForCell(items, 3);
          const kinds = calendarKinds.filter((kind) => items.some((item) => item.kind === kind));
          return (
            <li key={date} className="cal-cell" data-date={date} data-out={!inMonth || undefined}
              data-today={date === today || undefined} data-empty={items.length === 0 || undefined}>
              <h3 className="cal-cell-heading">
                <Link className="cal-cell-link" href={dayHref(date)} scroll={false} data-day-link={date}
                  aria-label={dayName(date, items.length)} aria-current={date === today ? "date" : undefined}>
                  {dayNumber(date)}
                </Link>
              </h3>
              {items.length > 0 && (
                <>
                  <ul className="cal-chips" aria-hidden="true">
                    {shown.map((item) => <li key={calendarItemKey(item)}><Chip item={item} today={today} /></li>)}
                    {more > 0 && <li className="cal-more">+{more} więcej</li>}
                  </ul>
                  <span className="cal-dots" aria-hidden="true">
                    {kinds.map((kind) => <span key={kind} className="cal-dot" data-kind={kind} />)}
                  </span>
                </>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** Seven days side by side, four and three where seven would be too narrow, or stacked; every entry listed. */
export function WeekColumns({ days, byDay, today, dayHref, entryHref }: {
  days: readonly string[];
  byDay: ReadonlyMap<string, CalendarItem[]>;
  today: string;
  dayHref: (day: string) => string;
  entryHref?: EntryHref;
}) {
  return (
    <ol className="cal-week">
      {days.map((date) => {
        const items = byDay.get(date) ?? [];
        return (
          <li key={date} className="cal-week-day panel" data-date={date} data-today={date === today || undefined}>
            <h3 className="cal-week-heading">
              <Link href={dayHref(date)} scroll={false} data-day-link={date} aria-label={dayName(date, items.length)}
                aria-current={date === today ? "date" : undefined}>
                <small>{shortWeekdayLabel(date)}</small><span>{dayNumber(date)}</span>
              </Link>
            </h3>
            {items.length > 0 ? <Entries items={items} today={today} entryHref={entryHref} /> : <p className="cal-empty">Brak wpisów</p>}
          </li>
        );
      })}
    </ol>
  );
}

/** Days with entries as headed groups; each run of empty days folds into one muted line. */
export function AgendaList({ days, byDay, today, dayHref, entryHref }: {
  days: readonly string[];
  byDay: ReadonlyMap<string, CalendarItem[]>;
  today: string;
  dayHref: (day: string) => string;
  entryHref?: EntryHref;
}) {
  const rows: ({ kind: "day"; date: string; items: CalendarItem[] } | { kind: "empty"; days: string[] })[] = [];
  for (const date of days) {
    const items = byDay.get(date) ?? [];
    const last = rows[rows.length - 1];
    if (items.length > 0) rows.push({ kind: "day", date, items });
    else if (last?.kind === "empty") last.days.push(date);
    else rows.push({ kind: "empty", days: [date] });
  }
  return (
    <ol className="cal-agenda panel">
      {rows.map((row) => row.kind === "day" ? (
        <li key={row.date} className="cal-agenda-day" data-date={row.date} data-today={row.date === today || undefined}>
          <h2 className="cal-agenda-heading">
            <Link href={dayHref(row.date)} scroll={false} data-day-link={row.date} aria-label={dayName(row.date, row.items.length)}
              aria-current={row.date === today ? "date" : undefined}>
              {dayLabel(row.date)}{row.date === today && <span className="cal-today-badge">dziś</span>}
            </Link>
          </h2>
          <Entries items={row.items} today={today} entryHref={entryHref} />
        </li>
      ) : (
        <li key={row.days[0]} className="cal-agenda-empty" data-date={row.days[0]}>
          {emptyRunLabel(row.days)} · Brak wpisów
        </li>
      ))}
    </ol>
  );
}

/** Kind links keep the selection in the URL, including without JavaScript. */
export function KindFilters({ chips }: {
  chips: readonly { kind: CalendarKind; label: string; active: boolean; href: string | null }[];
}) {
  const hidden = chips.filter(({ active }) => !active).length;
  return (
    <details className="cal-filters">
      <summary className="secondary">
        <StrokeIcon size={16}><path d="M4 6h16M7 12h10M10 18h4" /></StrokeIcon>
        Filtry{hidden > 0 && <span aria-label={`Ukryte rodzaje wpisów: ${hidden}`}> ({hidden})</span>}
      </summary>
      <nav className="cal-kinds" aria-label="Rodzaje wpisów">
        <ul>
          {chips.map(({ kind, label, active, href }) => (
            <li key={kind}>
              {href ? (
                <Link className="cal-kind" href={href} scroll={false} data-kind={kind} data-active={active || undefined}
                  aria-label={`${active ? "Ukryj" : "Pokaż"}: ${label}`}>
                  <KindIcon kind={kind} /><span aria-hidden="true">{label}</span>
                </Link>
              ) : (
                <span className="cal-kind" data-kind={kind} data-active title="Co najmniej jeden rodzaj zostaje widoczny">
                  <KindIcon kind={kind} /><span>{label}</span><span className="sr-only"> (jedyny widoczny rodzaj)</span>
                </span>
              )}
            </li>
          ))}
        </ul>
      </nav>
    </details>
  );
}

export function Arrow({ direction }: { direction: "left" | "right" }) {
  return <StrokeIcon size={20}><path d={direction === "left" ? "m14.5 6-6 6 6 6" : "m9.5 6 6 6-6 6"} /></StrokeIcon>;
}

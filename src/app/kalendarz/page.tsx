import { headers } from "next/headers";
import Link from "next/link";
import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { loginPath } from "@/lib/return-path";
import { todayInWarsaw } from "@/lib/warsaw-date";
import { agendaRange, daysBetween, monthGrid, parseCalendarView, parseMonthParam, weekRangeOf, type CalendarView } from "@/modules/calendar/grid";
import { calendarItemKey, groupByDay, parseKindsParam } from "@/modules/calendar/group";
import { getCalendarEvent } from "@/modules/calendar/events";
import { getCalendarSnapshot } from "@/modules/calendar/snapshot";
import { maxOccurrencesPerRange } from "@/modules/calendar/recurrence";
import { calendarKinds, type CalendarItem, type CalendarKind } from "@/modules/calendar/types";
import { entriesLabel, kindLabels, monthLabel, rangeLabel, dayLabel } from "../_calendar/calendar-text";
import {
  agendaDays, anchorForMonth, calendarHref, coveringRanges, newEventParam, parseDayParam, stepLocation, toggleKind,
  type CalendarLocation,
} from "../_calendar/calendar-url";
import {
  AgendaList, Arrow, Entries, KindFilters, KindIcon, MonthGrid, WeekColumns, type EntryHref,
} from "../_calendar/calendar-views";
import { repeatSummary } from "../_calendar/repeat-text";
import { DaySheet } from "../_calendar/day-sheet";
import { DropEventParam } from "../_calendar/drop-event-param";
import { DeleteEvent, EventForm } from "../_calendar/event-form";
import { RememberKinds } from "../_calendar/remember-kinds";
import { taskDateLabel } from "../_tasks/task-dates";
import { QuickAddTask } from "../_tasks/quick-add-task";
import { AppShell } from "../app-shell";
import { householdStartLabel } from "../household-start";
import { RepeatIcon, StrokeIcon } from "../icons";

export const metadata = { title: "Kalendarz" };
export const viewport = { viewportFit: "cover" };

const first = (value: string | string[] | undefined) => Array.isArray(value) ? value[0] : value;

const viewLabels: Record<CalendarView, string> = { miesiac: "Miesiąc", tydzien: "Tydzień", agenda: "Agenda" };

export default async function CalendarPage({ searchParams }: {
  searchParams: Promise<Record<"dom" | "widok" | "miesiac" | "dzien" | "rodzaje" | "panel" | "wydarzenie" | "wystapienie", string | string[] | undefined>>;
}) {
  const requestHeaders = await headers();
  const session = await auth.api.getSession({ headers: requestHeaders });
  const query = await searchParams;
  if (!session) {
    const event = first(query.wydarzenie);
    if (!event) redirect("/logowanie");
    // From a notification: signing in comes back to the event.
    const params = new URLSearchParams();
    for (const name of ["dom", "panel", "wydarzenie", "wystapienie"] as const) {
      const value = first(query[name]);
      if (value) params.set(name, value);
    }
    redirect(loginPath(`/kalendarz?${params}`));
  }

  const households = (await auth.api.listOrganizations({ headers: requestHeaders }))
    .sort((a, b) => a.name.localeCompare(b.name, "pl"));
  const dom = first(query.dom);
  const household = dom ? households.find(({ id }) => id === dom) : households[0];
  const today = todayInWarsaw();

  // No `?widok=` is the default screen: the month on wide screens, the agenda on phones (both rendered, CSS picks).
  const rawView = first(query.widok);
  const view = rawView === undefined ? null : parseCalendarView(rawView);
  const month = parseMonthParam(first(query.miesiac), today);
  const anchor = parseDayParam(query.dzien) ?? (view === "tydzien" || view === "agenda" ? today : anchorForMonth(month, today));
  const rawKinds = first(query.rodzaje);
  const kindSet = parseKindsParam(rawKinds);
  const kinds = calendarKinds.filter((kind) => kindSet.has(kind));
  const panel = parseDayParam(query.panel) ?? undefined;
  const location: CalendarLocation = {
    householdId: household?.id, view, month, anchor, kinds: rawKinds === undefined ? null : kinds, panel,
  };
  const href = (change: Partial<CalendarLocation>) => calendarHref({ ...location, ...change }, today);

  // What each layout shows, then one load per ≤ 42-day stretch (normally exactly one).
  const grid = monthGrid(month);
  const week = weekRangeOf(anchor);
  const agenda = agendaRange(anchor, agendaDays);
  const shown: CalendarView[] = view === null ? ["miesiac", "agenda"] : [view];
  const rangeOf = (layout: CalendarView) => layout === "miesiac" ? grid : layout === "tydzien" ? week : agenda;
  // The data layer reads 2000–2100 only; grids at the edges reach a few days past it.
  const clip = ({ from, to }: { from: string; to: string }) => ({
    from: from < "2000-01-01" ? "2000-01-01" : from, to: to > "2100-12-31" ? "2100-12-31" : to,
  });
  const ranges = coveringRanges([...shown.map(rangeOf), ...(panel ? [{ from: panel, to: panel }] : [])].map(clip));
  const snapshots = await Promise.all(ranges.map(({ from, to }) => getCalendarSnapshot(session.user.id, household?.id, from, to, kinds)));
  const seen = new Set<string>();
  const items: CalendarItem[] = snapshots.flatMap((snapshot) => snapshot.items).filter((item) => {
    const key = `${calendarItemKey(item)}:${item.date}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const householdAccessible = snapshots.every((snapshot) => snapshot.householdAccessible);
  const truncated = snapshots.some((snapshot) => snapshot.truncated);
  const allDays = [...new Set([...shown.flatMap((layout) => daysBetween(rangeOf(layout))), ...(panel ? [panel] : [])])];
  const byDay = groupByDay(items, allDays);
  const dayHref = (day: string) => href({ panel: day });
  // Events open in their day's panel at this same address, so the view and filters stay as they are.
  const entryHref: EntryHref = (item) => item.kind === "event"
    ? href({ panel: item.date, event: item.id, occurrence: item.occurrence ?? undefined }) : item.href;
  const calendarBase = href({ panel: undefined });
  const addEventHref = href({ panel: panel ?? today, event: newEventParam });
  const sharedHousehold = household && householdAccessible ? household : undefined;

  const chips = calendarKinds.map((kind) => {
    const next = toggleKind(kinds, kind);
    return { kind, label: kindLabels[kind], active: kindSet.has(kind), href: next ? href({ kinds: next, panel: undefined }) : null };
  });

  const note = (!household || !householdAccessible) && (
    <p className="cal-note" role="note">
      {dom && !household ? "To gospodarstwo jest niedostępne. " : !household ? "" : "Nie masz już dostępu do tego gospodarstwa. "}
      Bez gospodarstwa kalendarz pokazuje tylko Twoje prywatne zadania i wydarzenia.{" "}
      <Link href="/gospodarstwo">{households.length === 0 ? await householdStartLabel() : "Przejdź do gospodarstw"}</Link>
      {", aby widzieć też wspólne zadania i wydarzenia, opłaty, jadłospis, terminy i wydatki."}
    </p>
  );

  function screen(layout: CalendarView, auto: boolean) {
    const days = daysBetween(rangeOf(layout));
    const label = layout === "miesiac" ? monthLabel(month)
      : layout === "tydzien" ? rangeLabel(days)
        : anchor === today ? `Najbliższe ${agendaDays} dni` : rangeLabel(days);
    const current = layout === "miesiac" ? month === today.slice(0, 7)
      : layout === "tydzien" ? days.includes(today) : anchor === today;
    const previous = stepLocation(location, layout, -1);
    const next = stepLocation(location, layout, 1);
    const periodName = (step: CalendarLocation) => layout === "miesiac" ? monthLabel(step.month)
      : rangeLabel(daysBetween(layout === "tydzien" ? weekRangeOf(step.anchor) : agendaRange(step.anchor, agendaDays)));
    const unit = layout === "miesiac" ? "miesiąc" : layout === "tydzien" ? "tydzień" : `${agendaDays} dni`;
    const switchHref = (target: CalendarView) => href({
      view: target, panel: undefined,
      month: target === "miesiac" && layout !== "miesiac" ? anchor.slice(0, 7) : month,
      anchor: layout === "miesiac" && target !== "miesiac" ? anchorForMonth(month, today) : anchor,
    });

    return (
      <div className="cal-screen" data-layout={layout} data-auto={auto || undefined}>
        <header className="cal-header">
          <div className="page-title">
            <h1>Kalendarz</h1>
            <p>{household ? household.name : "Prywatne"}</p>
          </div>
          <nav className="month-nav cal-period" aria-label="Okres">
            <Link className="month-nav-step" href={calendarHref(previous, today)} scroll={false}
              aria-label={`Poprzedni ${unit}: ${periodName(previous)}`}><Arrow direction="left" /></Link>
            <p className="cal-period-label" aria-live="polite">{label}</p>
            <Link className="month-nav-step" href={calendarHref(next, today)} scroll={false}
              aria-label={`Następny ${unit}: ${periodName(next)}`}><Arrow direction="right" /></Link>
          </nav>
          <Link className="secondary cal-today" scroll={false} aria-current={current ? "date" : undefined}
            href={href({ view: auto ? null : layout, month: today.slice(0, 7), anchor: today, panel: undefined })}>Dziś</Link>
          <nav className="task-scope cal-views" aria-label="Widok kalendarza">
            {(Object.keys(viewLabels) as CalendarView[]).map((target) => (
              <Link key={target} href={switchHref(target)} scroll={false} aria-current={target === layout ? "page" : undefined}>
                {viewLabels[target]}
              </Link>
            ))}
          </nav>
          <KindFilters chips={chips} />
          <Link className="primary cal-add-event" href={addEventHref} scroll={false}>
            <StrokeIcon size={18}><path d="M12 5v14M5 12h14" /></StrokeIcon>Dodaj wydarzenie
          </Link>
        </header>
        {note}
        {truncated && (
          <p className="cal-note" role="note">
            Pokazano pierwsze {maxOccurrencesPerRange} wpisów wydarzeń z tego okresu. Wybierz krótszy okres, żeby zobaczyć resztę.
          </p>
        )}
        {layout === "miesiac" && (
          <MonthGrid label={label} days={grid.days} byDay={byDay} today={today} dayHref={dayHref} />
        )}
        {layout === "tydzien" && <WeekColumns days={days} byDay={byDay} today={today} dayHref={dayHref} entryHref={entryHref} />}
        {layout === "agenda" && <AgendaList days={days} byDay={byDay} today={today} dayHref={dayHref} entryHref={entryHref} />}
      </div>
    );
  }

  const panelItems = panel ? byDay.get(panel) ?? [] : [];
  const filtered = kinds.length < calendarKinds.length;
  const panelHref = href({ panel });
  const backToDay = panel && (
    <Link className="quiet plan-sheet-back cal-sheet-back" href={panelHref} scroll={false}>
      <Arrow direction="left" />{dayLabel(panel)}
    </Link>
  );

  // The panel shows the day's list, the add form (`?wydarzenie=nowe`) or one event's edit form (`?wydarzenie=<id>`,
  // for a repeating event with `&wystapienie=<rule date>` of the occurrence opened).
  const eventParam = panel ? first(query.wydarzenie) : undefined;
  const occurrenceParam = parseDayParam(query.wystapienie) ?? undefined;
  const editedEvent = eventParam && eventParam !== newEventParam && eventIdPattern.test(eventParam)
    ? await getCalendarEvent(session.user.id, eventParam, occurrenceParam) : null;
  let sheet: { title: string; subtitle: string; body: ReactNode } = { title: "", subtitle: "", body: null };
  if (panel && eventParam === newEventParam) {
    sheet = {
      title: "Nowe wydarzenie",
      subtitle: dayLabel(panel),
      body: (
        <>
          {backToDay}
          <EventForm key={`new:${panel}`} mode="create" day={panel} householdId={sharedHousehold?.id ?? ""}
            canChooseVisibility={sharedHousehold !== undefined} defaultVisibility={sharedHousehold ? "shared" : "private"}
            calendarBase={calendarBase} />
        </>
      ),
    };
  } else if (panel && eventParam && editedEvent) {
    // Only the author may switch between Wspólne and Prywatne, and only for an event kept in a household.
    const owner = editedEvent.ownerUserId === session.user.id;
    // A repeating event shows the occurrence opened (it may have been changed on its own).
    const shown = editedEvent.occurrence ?? editedEvent;
    sheet = {
      title: shown.title,
      subtitle: [
        dayLabel(shown.day), eventTimeLabel(shown.startTime, shown.endTime),
        editedEvent.visibility === "private" ? "Prywatne" : "Wspólne",
      ].join(" · "),
      body: (
        <>
          {backToDay}
          {editedEvent.rule && (
            <p className="cal-repeat-line">
              <RepeatIcon size={16} />
              <span><span className="sr-only">Powtarzanie: </span>{repeatSummary(editedEvent.day, editedEvent.rule)}</span>
              {editedEvent.occurrence?.changed && <span className="cal-repeat-changed">Zmienione tylko to wydarzenie</span>}
            </p>
          )}
          <EventForm key={`edit:${editedEvent.id}:${editedEvent.occurrence?.occurrence ?? ""}:${editedEvent.revision}`} mode="edit" day={shown.day} event={{
            id: editedEvent.id, householdId: editedEvent.householdId, visibility: editedEvent.visibility, day: shown.day,
            startTime: shown.startTime, endTime: shown.endTime, title: shown.title,
            location: shown.location, note: shown.note, repeat: editedEvent.rule,
            occurrence: editedEvent.occurrence?.occurrence ?? null, exceptionCount: editedEvent.exceptionCount,
            reminderMinutes: editedEvent.reminderMinutes,
            seriesStart: editedEvent.day, revision: editedEvent.revision,
          }}
            canChooseVisibility={owner && editedEvent.householdId !== null}
            defaultVisibility={editedEvent.visibility} calendarBase={calendarBase}
            reopenHref={href({ panel, event: editedEvent.id, occurrence: editedEvent.occurrence?.occurrence })} />
          <DeleteEvent key={`delete:${editedEvent.revision}`} id={editedEvent.id} title={shown.title}
            occurrence={editedEvent.occurrence?.occurrence ?? null} revision={editedEvent.revision} />
        </>
      ),
    };
  } else if (panel) {
    sheet = {
      title: dayLabel(panel),
      subtitle: panelSubtitle(panel, today, panelItems.length),
      body: (
        <>
          {eventParam && (
            // A deleted event (also right after "Tak, usuń") or one this account cannot see: the day instead.
            <p className="plan-sheet-note" role="status">
              <DropEventParam />Tego wydarzenia nie ma już w kalendarzu.
            </p>
          )}
          {filtered && (
            <p className="plan-sheet-note">
              Widoczne rodzaje: {kinds.map((kind) => kindLabels[kind].toLowerCase()).join(", ")}.{" "}
              <Link href={href({ kinds: [...calendarKinds] })} scroll={false}>Pokaż wszystkie</Link>
            </p>
          )}
          {kinds.map((kind) => {
            const group = panelItems.filter((item) => item.kind === kind);
            if (group.length === 0) return null;
            return <DayGroup key={kind} kind={kind} items={group} today={today} entryHref={entryHref} />;
          })}
          {panelItems.length === 0 && <p className="cal-empty">Nic nie zaplanowano na ten dzień.</p>}
          <section className="cal-sheet-add" aria-labelledby="cal-add-task-heading">
            <div className="cal-sheet-add-head">
              <h3 id="cal-add-task-heading">Dodaj zadanie na ten dzień</h3>
              <Link className="secondary cal-sheet-add-event" href={href({ panel, event: newEventParam })} scroll={false}>
                <StrokeIcon size={18}><path d="M12 5v14M5 12h14" /></StrokeIcon>Dodaj wydarzenie
              </Link>
            </div>
            <QuickAddTask key={panel} household={sharedHousehold} plannedFor={panel}
              defaultScope={sharedHousehold ? "household" : "personal"} label="Dodaj zadanie na ten dzień" />
          </section>
        </>
      ),
    };
  }

  return (
    <AppShell module="kalendarz" userId={session.user.id} userName={session.user.name} households={households} household={household}
      householdHref={(item) => calendarHref({ ...location, householdId: item.id, panel: undefined }, today)}>
      <main className="page cal-page">
        <RememberKinds current={rawKinds ?? null} />
        {view === null ? (
          <>
            <div className="cal-auto-wide">{screen("miesiac", true)}</div>
            <div className="cal-auto-narrow">{screen("agenda", true)}</div>
          </>
        ) : screen(view, false)}
        <p className="cal-subscribe">
          <Link href={household ? `/kalendarz/subskrypcja?dom=${encodeURIComponent(household.id)}` : "/kalendarz/subskrypcja"}>
            Subskrybuj w innym kalendarzu
          </Link>
          <span>Google, Apple, Outlook</span>
        </p>
        {panel && (
          <DaySheet key={panel} day={panel} title={sheet.title} closeHref={href({ panel: undefined })} subtitle={sheet.subtitle}>
            {sheet.body}
          </DaySheet>
        )}
      </main>
    </AppShell>
  );
}

/** "dziś · 3 wpisy"; yesterday, today and tomorrow are named, other days only counted. */
function panelSubtitle(day: string, today: string, count: number) {
  const relative = taskDateLabel(day, today);
  const counted = count === 0 ? "Brak wpisów" : entriesLabel(count);
  return ["wczoraj", "dziś", "jutro"].includes(relative) ? `${relative} · ${counted}` : counted;
}

/** Event ids are UUIDs; anything else never reaches the database. */
const eventIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** "14:30–15:15", "14:30" or "cały dzień". */
function eventTimeLabel(start: string | null, end: string | null) {
  if (!start) return "cały dzień";
  return end ? `${start.slice(0, 5)}–${end.slice(0, 5)}` : start.slice(0, 5);
}

function DayGroup({ kind, items, today, entryHref }: {
  kind: CalendarKind; items: CalendarItem[]; today: string; entryHref: EntryHref;
}) {
  const id = `cal-group-${kind}`;
  return (
    <section className="cal-group" data-kind={kind} aria-labelledby={id}>
      <h3 id={id}><span className="cal-group-icon" aria-hidden="true"><KindIcon kind={kind} size={16} /></span>{kindLabels[kind]}</h3>
      <Entries items={items} today={today} entryHref={entryHref} />
    </section>
  );
}

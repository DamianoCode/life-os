import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { todayInWarsaw } from "@/lib/warsaw-date";
import { agendaRange, daysBetween, monthGrid, parseCalendarView, parseMonthParam, weekRangeOf, type CalendarView } from "@/modules/calendar/grid";
import { groupByDay, parseKindsParam } from "@/modules/calendar/group";
import { getCalendarSnapshot } from "@/modules/calendar/snapshot";
import { calendarKinds, type CalendarItem, type CalendarKind } from "@/modules/calendar/types";
import { entriesLabel, kindLabels, monthLabel, rangeLabel, dayLabel } from "../_calendar/calendar-text";
import {
  agendaDays, anchorForMonth, calendarHref, coveringRanges, parseDayParam, stepLocation, toggleKind, type CalendarLocation,
} from "../_calendar/calendar-url";
import { AgendaList, Arrow, EntryLink, KindChips, KindIcon, MonthGrid, WeekColumns } from "../_calendar/calendar-views";
import { DaySheet } from "../_calendar/day-sheet";
import { RememberKinds } from "../_calendar/remember-kinds";
import { taskDateLabel } from "../_tasks/task-dates";
import { QuickAddTask } from "../_tasks/quick-add-task";
import { AppShell } from "../app-shell";

export const metadata = { title: "Kalendarz" };
export const viewport = { viewportFit: "cover" };

const first = (value: string | string[] | undefined) => Array.isArray(value) ? value[0] : value;

const viewLabels: Record<CalendarView, string> = { miesiac: "Miesiąc", tydzien: "Tydzień", agenda: "Agenda" };

export default async function CalendarPage({ searchParams }: {
  searchParams: Promise<Record<"dom" | "widok" | "miesiac" | "dzien" | "rodzaje" | "panel", string | string[] | undefined>>;
}) {
  const requestHeaders = await headers();
  const session = await auth.api.getSession({ headers: requestHeaders });
  if (!session) redirect("/logowanie");

  const query = await searchParams;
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
    const key = `${item.kind}:${item.id}:${item.date}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const householdAccessible = snapshots.every((snapshot) => snapshot.householdAccessible);
  const allDays = [...new Set([...shown.flatMap((layout) => daysBetween(rangeOf(layout))), ...(panel ? [panel] : [])])];
  const byDay = groupByDay(items, allDays);
  const dayHref = (day: string) => href({ panel: day });

  const chips = calendarKinds.map((kind) => {
    const next = toggleKind(kinds, kind);
    return { kind, label: kindLabels[kind], active: kindSet.has(kind), href: next ? href({ kinds: next, panel: undefined }) : null };
  });

  const note = (!household || !householdAccessible) && (
    <p className="cal-note" role="note">
      {dom && !household ? "To gospodarstwo jest niedostępne. " : !household ? "" : "Nie masz już dostępu do tego gospodarstwa. "}
      Bez gospodarstwa kalendarz pokazuje tylko Twoje prywatne zadania.{" "}
      <Link href="/gospodarstwo">{households.length === 0 ? "Utwórz gospodarstwo" : "Przejdź do gospodarstw"}</Link>
      {", aby widzieć też wspólne zadania, jadłospis, terminy i wydatki."}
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
          <KindChips chips={chips} />
        </header>
        {note}
        {layout === "miesiac" && (
          <MonthGrid label={label} days={grid.days} byDay={byDay} today={today} dayHref={dayHref} />
        )}
        {layout === "tydzien" && <WeekColumns days={days} byDay={byDay} today={today} dayHref={dayHref} />}
        {layout === "agenda" && <AgendaList days={days} byDay={byDay} today={today} dayHref={dayHref} />}
      </div>
    );
  }

  const panelItems = panel ? byDay.get(panel) ?? [] : [];
  const filtered = kinds.length < calendarKinds.length;

  return (
    <AppShell module="kalendarz" userName={session.user.name} households={households} household={household}
      householdHref={(item) => calendarHref({ ...location, householdId: item.id, panel: undefined }, today)}>
      <main className="page cal-page">
        <RememberKinds current={rawKinds ?? null} />
        {view === null ? (
          <>
            <div className="cal-auto-wide">{screen("miesiac", true)}</div>
            <div className="cal-auto-narrow">{screen("agenda", true)}</div>
          </>
        ) : screen(view, false)}
        {panel && (
          <DaySheet key={panel} day={panel} title={dayLabel(panel)} closeHref={href({ panel: undefined })}
            subtitle={panelSubtitle(panel, today, panelItems.length)}>
            {filtered && (
              <p className="plan-sheet-note">
                Widoczne rodzaje: {kinds.map((kind) => kindLabels[kind].toLowerCase()).join(", ")}.{" "}
                <Link href={href({ kinds: [...calendarKinds] })} scroll={false}>Pokaż wszystkie</Link>
              </p>
            )}
            {kinds.map((kind) => {
              const group = panelItems.filter((item) => item.kind === kind);
              if (group.length === 0) return null;
              return <DayGroup key={kind} kind={kind} items={group} today={today} />;
            })}
            {panelItems.length === 0 && <p className="cal-empty">Nic nie zaplanowano na ten dzień.</p>}
            <section className="cal-sheet-add" aria-labelledby="cal-add-task-heading">
              <h3 id="cal-add-task-heading">Dodaj zadanie na ten dzień</h3>
              <QuickAddTask key={panel} household={household && householdAccessible ? household : undefined} plannedFor={panel}
                defaultScope={household && householdAccessible ? "household" : "personal"} label="Dodaj zadanie na ten dzień" />
            </section>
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

function DayGroup({ kind, items, today }: { kind: CalendarKind; items: CalendarItem[]; today: string }) {
  const id = `cal-group-${kind}`;
  return (
    <section className="cal-group" data-kind={kind} aria-labelledby={id}>
      <h3 id={id}><span className="cal-group-icon" aria-hidden="true"><KindIcon kind={kind} size={16} /></span>{kindLabels[kind]}</h3>
      <ul className="cal-entries">
        {items.map((item) => <li key={`${item.kind}:${item.id}`}><EntryLink item={item} today={today} /></li>)}
      </ul>
    </section>
  );
}

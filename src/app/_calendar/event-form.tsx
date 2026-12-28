"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { startTransition, useActionState, useEffect, useId, useRef, useState } from "react";
import { FormMessage } from "@/app/forms";
import { ReminderField, reminderValue } from "@/app/_notifications/reminder-field";
import { useHydrated } from "@/app/use-hydrated";
import {
  createCalendarEventAction, deleteCalendarEventAction, updateCalendarEventAction, type CalendarEventFormState,
} from "@/modules/calendar/actions";
import type { EventField } from "@/modules/calendar/event-form";
import { changedStart, sameRule, type RepeatRule } from "@/modules/calendar/recurrence";
import { RepeatFields } from "./repeat-fields";
import { followDay, initialRepeat, repeatFromValues, ruleOfState, validDay } from "./repeat-state";

const dayDiff = (later: string, earlier: string) => (Date.parse(`${later}T00:00:00Z`) - Date.parse(`${earlier}T00:00:00Z`)) / 86_400_000;

/** The stored event, as `getCalendarEvent` returns it; for a repeating event the fields of the occurrence opened. */
export type EditedEvent = {
  id: string;
  householdId: string | null;
  visibility: "shared" | "private";
  day: string;
  startTime: string | null;
  endTime: string | null;
  title: string;
  location: string | null;
  note: string | null;
  repeat: RepeatRule | null;
  /** Minutes before the start, of the whole series; `null` = the default. */
  reminderMinutes: number | null;
  /** The rule date of the occurrence opened; `null` for a single event. */
  occurrence: string | null;
  /** Changed or deleted single occurrences of the series. */
  exceptionCount: number;
  /** The series' first day (DTSTART): "Wszystkie wydarzenia" counts the rule from it. */
  seriesStart: string;
  /** The series revision the form shows; a save against an older one is refused. */
  revision: number;
};

type Scope = "only" | "following" | "all";
const scopeLabels: Record<Scope, string> = {
  only: "Tylko to wydarzenie", following: "To i następne", all: "Wszystkie wydarzenia",
};

const hhmm = (time: string | null | undefined) => time ? time.slice(0, 5) : "";

/** The address of the day panel for `day`: the calendar's address without a panel, plus `panel=`. */
const panelHref = (base: string, day: string) => `${base}${base.includes("?") ? "&" : "?"}panel=${day}`;

/** "2 zmienione wydarzenia" */
function changedLabel(count: number) {
  const units = count % 10;
  const tens = count % 100;
  if (count === 1) return "1 zmienione albo usunięte wydarzenie";
  return `${count} ${units >= 2 && units <= 4 && (tens < 12 || tens > 14) ? "zmienione albo usunięte wydarzenia" : "zmienionych albo usuniętych wydarzeń"}`;
}

/**
 * Adding or editing an event inside the day panel. A plain form posting to a server action, so it works without
 * JavaScript; there "Cały dzień" is simply leaving both times empty. With JavaScript the checkbox hides the times
 * and a successful save goes back to the day's list. An occurrence of a repeating event asks which ones to change.
 */
export function EventForm({ mode, day, event, householdId, canChooseVisibility, defaultVisibility, calendarBase, reopenHref }: {
  mode: "create" | "edit";
  day: string;
  event?: EditedEvent;
  /** A new event's household ("" for none); an edit keeps the event's own. */
  householdId?: string;
  /** Wspólne / Prywatne radios; otherwise `defaultVisibility` is sent as is. */
  canChooseVisibility: boolean;
  defaultVisibility: "shared" | "private";
  /** The calendar address without `panel=`, for going back to a day after saving. */
  calendarBase: string;
  /** This form's own address, to open the event again after a conflict. */
  reopenHref?: string;
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const id = useId();
  const [state, action, pending] = useActionState<CalendarEventFormState, FormData>(
    mode === "create" ? createCalendarEventAction : updateCalendarEventAction, {},
  );
  // After a refused save without JavaScript the page renders with what was sent: the form starts from it.
  const sent = state.values;
  const [title, setTitle] = useState(sent?.title ?? event?.title ?? "");
  const [date, setDate] = useState(sent?.day ?? event?.day ?? day);
  const [allDay, setAllDay] = useState(sent ? sent.startTime === "" : event ? event.startTime === null : false);
  const [startTime, setStartTime] = useState(sent?.startTime ?? hhmm(event?.startTime));
  const [endTime, setEndTime] = useState(sent?.endTime ?? hhmm(event?.endTime));
  const savedReminder = reminderValue("event", event?.reminderMinutes);
  const [reminder, setReminder] = useState(sent?.reminder || savedReminder);
  const [location, setLocation] = useState(sent?.location ?? event?.location ?? "");
  const [note, setNote] = useState(sent?.note ?? event?.note ?? "");
  const [visibility, setVisibility] = useState(
    sent?.visibility === "shared" || sent?.visibility === "private" ? sent.visibility : event?.visibility ?? defaultVisibility,
  );
  const [repeat, setRepeat] = useState(() => sent ? repeatFromValues(sent) : initialRepeat(event?.repeat ?? null, event?.day ?? day));
  const [scope, setScope] = useState<Scope>(() => sent?.scope === "following" || sent?.scope === "all" ? sent.scope : "only");
  const savedDay = useRef(date);
  const formRef = useRef<HTMLFormElement>(null);
  const recurring = event?.occurrence != null;

  // A saved event: back to its day's list, which now shows it.
  useEffect(() => {
    if (!state.error && !state.fieldErrors && (state.eventId || state.notice)) {
      router.replace(panelHref(calendarBase, savedDay.current), { scroll: false });
    }
  }, [state, router, calendarBase]);

  // Field errors: focus the first invalid field (the first choice inside an invalid group).
  useEffect(() => {
    if (!state.fieldErrors || pending) return;
    const invalidField = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    (invalidField instanceof HTMLFieldSetElement ? invalidField.querySelector<HTMLElement>("input") : invalidField)?.focus();
  }, [state.fieldErrors, pending]);

  const errors = state.fieldErrors ?? {};
  const errorId = (field: EventField) => `${id}-${field}-error`;
  const invalid = (field: EventField) => errors[field]
    ? { "aria-invalid": true as const, "aria-describedby": errorId(field) } : {};
  const error = (field: EventField) => errors[field]
    ? <span id={errorId(field)} className="form-error cal-field-error">{errors[field]}</span> : null;
  const label = mode === "create" ? "Nowe wydarzenie" : "Edytuj wydarzenie";
  const showTimes = !hydrated || !allDay;

  // With JavaScript the scope follows what changed: the rule never changes for one occurrence, visibility only for all.
  const ruleChanged = recurring && !sameRule(ruleOfState(repeat), event?.repeat ?? null);
  const reminderChanged = recurring && !allDay && reminder !== savedReminder;
  const visibilityChanged = recurring && visibility !== event?.visibility;
  const allowed = (option: Scope) => !hydrated || (option === "all" || (!visibilityChanged && (option !== "only" || !(ruleChanged || reminderChanged))));
  const effectiveScope: Scope = allowed(scope) ? scope : allowed("following") ? "following" : "all";
  // The day the rule is counted from, as the service will count it: "Wszystkie" moves the series start, the other
  // scopes the opened occurrence's rule date (it may have been moved on its own), as far as the date field moved.
  const anchorOf = (value: string) => {
    if (!recurring || !event?.occurrence || !validDay(value) || !validDay(event.day)) return value;
    const shift = dayDiff(value, event.day);
    return changedStart(effectiveScope === "all" ? "all" : "following", event.seriesStart, event.occurrence, shift);
  };
  const ruleDay = anchorOf(date);

  return (
    <form ref={formRef} action={action} className="cal-event-form field-stack" aria-label={label} noValidate={hydrated}
      onSubmit={(submit) => {
        savedDay.current = date;
        // Submitted here rather than by React's form action, which resets the form afterwards: a reset <select> falls
        // back to its first option ("Nie powtarzaj") while the state keeps the rule, and the next save would drop it.
        // Without JavaScript the browser posts the form to the same action.
        submit.preventDefault();
        const data = new FormData(submit.currentTarget);
        startTransition(() => action(data));
      }}>
      {event && <input type="hidden" name="id" value={event.id} />}
      {event?.occurrence && <input type="hidden" name="occurrence" value={event.occurrence} />}
      {event && <input type="hidden" name="calendarBase" value={calendarBase} />}
      {event && <input type="hidden" name="revision" value={event.revision} />}
      {mode === "create" && <input type="hidden" name="householdId" value={householdId ?? ""} />}
      <div className="cal-field">
        <label>Tytuł
          <input name="title" value={title} onChange={(change) => setTitle(change.target.value)} maxLength={120} required
            autoFocus={mode === "create"} data-autofocus={mode === "create" || undefined} placeholder="np. Dentysta" {...invalid("title")} />
        </label>
        {error("title")}
      </div>
      <div className="cal-field">
        <label>Dzień
          <input name="day" type="date" value={date} required min="2000-01-01" max="2100-12-31" {...invalid("day")}
            onChange={(change) => {
              // A weekly rule on one weekday follows the day, as in Google Calendar; for one occurrence the rule stays.
              if (!recurring) setRepeat(followDay(repeat, date, change.target.value));
              else if (effectiveScope !== "only") setRepeat(followDay(repeat, anchorOf(date), anchorOf(change.target.value)));
              setDate(change.target.value);
            }} />
        </label>
        {error("day")}
      </div>
      <fieldset className="cal-event-time">
        <legend>Godzina</legend>
        {hydrated ? (
          <label className="cal-check">
            <input type="checkbox" checked={allDay} onChange={(change) => setAllDay(change.target.checked)} />
            <span>Cały dzień</span>
          </label>
        ) : (
          <p className="cal-hint">Zostaw obie godziny puste, jeśli wydarzenie trwa cały dzień.</p>
        )}
        {showTimes ? (
          <div className="cal-event-times">
            <div className="cal-field">
              <label>Od
                <input name="startTime" type="time" value={startTime} onChange={(change) => setStartTime(change.target.value)}
                  {...invalid("startTime")} />
              </label>
              {error("startTime")}
            </div>
            <div className="cal-field">
              <label>Do <span className="optional">(opcjonalnie)</span>
                <input name="endTime" type="time" value={endTime} onChange={(change) => setEndTime(change.target.value)}
                  {...invalid("endTime")} />
              </label>
              {error("endTime")}
            </div>
          </div>
        ) : (
          <>
            <input type="hidden" name="startTime" value="" />
            <input type="hidden" name="endTime" value="" />
          </>
        )}
      </fieldset>
      {(!hydrated || (!allDay && startTime !== "")) && (
        <div className="cal-field">
          <ReminderField value={reminder} onChange={setReminder} />
          {error("reminder")}
        </div>
      )}
      <RepeatFields day={ruleDay} hydrated={hydrated} state={repeat} onChange={setRepeat} error={error} invalid={invalid} />
      <div className="cal-field">
        <label>Miejsce <span className="optional">(opcjonalnie)</span>
          <input name="location" value={location} onChange={(change) => setLocation(change.target.value)} maxLength={120}
            {...invalid("location")} />
        </label>
        {error("location")}
      </div>
      <div className="cal-field">
        <label>Notatka <span className="optional">(opcjonalnie)</span>
          <textarea name="note" rows={3} value={note} onChange={(change) => setNote(change.target.value)} maxLength={500}
            {...invalid("note")} />
        </label>
        {error("note")}
      </div>
      {canChooseVisibility ? (
        <fieldset className="cal-visibility">
          <legend>Widoczność</legend>
          <div className="task-scope-toggle">
            <label><input type="radio" name="visibility" value="shared" checked={visibility === "shared"}
              onChange={() => setVisibility("shared")} /><span>Wspólne</span></label>
            <label><input type="radio" name="visibility" value="private" checked={visibility === "private"}
              onChange={() => setVisibility("private")} /><span>Prywatne</span></label>
          </div>
        </fieldset>
      ) : (
        <>
          <input type="hidden" name="visibility" value={defaultVisibility} />
          <p className="cal-hint">
            {defaultVisibility === "private" ? "Prywatne: widzisz je tylko Ty." : "Wspólne: widzą je wszyscy domownicy."}
          </p>
        </>
      )}
      {recurring && (
        <fieldset className="cal-scope">
          <legend>Zapisz zmiany w</legend>
          <div className="cal-repeat-options">
            {(Object.keys(scopeLabels) as Scope[]).map((option) => (
              <label key={option} className="cal-check">
                <input type="radio" name="scope" value={option} checked={effectiveScope === option} disabled={!allowed(option)}
                  onChange={() => setScope(option)} />
                <span>{scopeLabels[option]}</span>
              </label>
            ))}
          </div>
          <p className="cal-hint">
            {visibilityChanged ? "Widoczność zmienia się dla wszystkich wydarzeń serii."
              : ruleChanged ? "Powtarzanie zmienia się dla tego i następnych albo dla wszystkich wydarzeń."
                : reminderChanged ? "Przypomnienie zmienia się dla tego i następnych albo dla wszystkich wydarzeń."
                  : "Powtarzanie i przypomnienie zmienisz dla „To i następne” albo „Wszystkie wydarzenia”, widoczność tylko dla wszystkich."}
          </p>
          {(event?.exceptionCount ?? 0) > 0 && (
            <p className="cal-hint">
              W tej serii jest {changedLabel(event?.exceptionCount ?? 0)}. Te, które przestaną pasować do zmienionego
              powtarzania albo dnia, zostaną usunięte; zapytamy o to przed zapisem.
            </p>
          )}
        </fieldset>
      )}
      {state.confirm && (
        <label className="cal-check cal-confirm-drop">
          <input type="checkbox" name="confirmDrop" value={state.confirm.token} />
          <span>Tak, zapisz mimo to</span>
        </label>
      )}
      {state.conflict && reopenHref && (
        <p className="cal-hint"><Link href={reopenHref} scroll={false}>Otwórz wydarzenie ponownie</Link></p>
      )}
      <FormMessage state={state.fieldErrors ? { error: state.error } : state} />
      <div className="cal-event-actions">
        <button className="primary" disabled={pending}>
          {pending ? "Zapisywanie…" : mode === "create" ? "Dodaj wydarzenie" : "Zapisz zmiany"}
        </button>
      </div>
    </form>
  );
}

/**
 * "Usuń wydarzenie" opens an in-panel confirmation; only "Tak, usuń" deletes. Works without JavaScript (<details>).
 * For an occurrence of a repeating event the confirmation asks which ones: only it, it and the following, or all.
 * After a delete the page re-renders without the event, so the panel itself falls back to the day (see the page).
 */
export function DeleteEvent({ id, title, occurrence, revision }: {
  id: string; title: string; occurrence: string | null; revision: number;
}) {
  const [state, action, pending] = useActionState<CalendarEventFormState, FormData>(deleteCalendarEventAction, {});
  const confirmRef = useRef<HTMLDetailsElement>(null);

  return (
    <details ref={confirmRef} className="recipe-delete cal-event-delete" onKeyDown={(key) => {
      // Escape closes the confirmation and gives focus back to "Usuń wydarzenie", like "Anuluj".
      if (key.key !== "Escape" || !confirmRef.current?.open) return;
      key.preventDefault();
      key.stopPropagation();
      confirmRef.current.open = false;
      confirmRef.current.querySelector("summary")?.focus();
    }}>
      <summary className="quiet recipe-delete-start">
        <svg className="icon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false" fill="none"
          stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M5 7h14M10 7V5h4v2M7 7l.8 12h8.4L17 7M10.5 10.5v5M13.5 10.5v5" />
        </svg>
        Usuń wydarzenie
      </summary>
      <form action={action} className="recipe-delete-confirm" aria-label={`Potwierdź usunięcie wydarzenia ${title}`}>
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="revision" value={revision} />
        {occurrence && <input type="hidden" name="occurrence" value={occurrence} />}
        <p>Usunąć wydarzenie „{title}”? Tego nie można cofnąć.</p>
        {occurrence && (
          <fieldset className="cal-scope">
            <legend className="sr-only">Które wydarzenia usunąć</legend>
            <div className="cal-repeat-options">
              {(Object.keys(scopeLabels) as Scope[]).map((option) => (
                <label key={option} className="cal-check">
                  <input type="radio" name="scope" value={option} defaultChecked={option === "only"} />
                  <span>{scopeLabels[option]}</span>
                </label>
              ))}
            </div>
          </fieldset>
        )}
        <div className="recipe-delete-actions">
          <button className="danger" disabled={pending}>{pending ? "Usuwanie…" : "Tak, usuń"}</button>
          <button type="button" className="quiet" onClick={() => {
            if (!confirmRef.current) return;
            confirmRef.current.open = false;
            confirmRef.current.querySelector("summary")?.focus();
          }}>Anuluj</button>
        </div>
        <FormMessage state={state} />
      </form>
    </details>
  );
}

"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { FormMessage } from "@/app/forms";
import {
  createCalendarEventAction, deleteCalendarEventAction, updateCalendarEventAction, type CalendarEventFormState,
} from "@/modules/calendar/actions";

type Field = "title" | "day" | "startTime" | "endTime" | "location" | "note";

/** The stored event, as `getCalendarEvent` returns it. */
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
};

const hhmm = (time: string | null | undefined) => time ? time.slice(0, 5) : "";

/** `true` once the page runs JavaScript; the server render and a no-JS page get `false`. */
const subscribe = () => () => {};
const useHydrated = () => useSyncExternalStore(subscribe, () => true, () => false);

/** The address of the day panel for `day`: the calendar's address without a panel, plus `panel=`. */
const panelHref = (base: string, day: string) => `${base}${base.includes("?") ? "&" : "?"}panel=${day}`;

/**
 * Adding or editing an event inside the day panel. A plain form posting to a server action, so it works without
 * JavaScript; there "Cały dzień" is simply leaving both times empty. With JavaScript the checkbox hides the times
 * and a successful save goes back to the day's list.
 */
export function EventForm({ mode, day, event, householdId, canChooseVisibility, defaultVisibility, calendarBase }: {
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
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const id = useId();
  const [state, action, pending] = useActionState<CalendarEventFormState, FormData>(
    mode === "create" ? createCalendarEventAction : updateCalendarEventAction, {},
  );
  const [title, setTitle] = useState(event?.title ?? "");
  const [date, setDate] = useState(event?.day ?? day);
  const [allDay, setAllDay] = useState(event ? event.startTime === null : false);
  const [startTime, setStartTime] = useState(hhmm(event?.startTime));
  const [endTime, setEndTime] = useState(hhmm(event?.endTime));
  const [location, setLocation] = useState(event?.location ?? "");
  const [note, setNote] = useState(event?.note ?? "");
  const [visibility, setVisibility] = useState(event?.visibility ?? defaultVisibility);
  const savedDay = useRef(date);
  const formRef = useRef<HTMLFormElement>(null);

  // A saved event: back to its day's list, which now shows it.
  useEffect(() => {
    if (!state.error && !state.fieldErrors && (state.eventId || state.notice)) {
      router.replace(panelHref(calendarBase, savedDay.current), { scroll: false });
    }
  }, [state, router, calendarBase]);

  // Field errors: focus the first invalid field.
  useEffect(() => {
    if (state.fieldErrors && !pending) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [state.fieldErrors, pending]);

  const errors = state.fieldErrors ?? {};
  const errorId = (field: Field) => `${id}-${field}-error`;
  const invalid = (field: Field) => errors[field]
    ? { "aria-invalid": true as const, "aria-describedby": errorId(field) } : {};
  const error = (field: Field) => errors[field]
    ? <span id={errorId(field)} className="form-error cal-field-error">{errors[field]}</span> : null;
  const label = mode === "create" ? "Nowe wydarzenie" : "Edytuj wydarzenie";
  const showTimes = !hydrated || !allDay;

  return (
    <form ref={formRef} action={action} className="cal-event-form field-stack" aria-label={label} noValidate={hydrated}
      onSubmit={() => { savedDay.current = date; }}>
      {event && <input type="hidden" name="id" value={event.id} />}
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
          <input name="day" type="date" value={date} onChange={(change) => setDate(change.target.value)} required
            min="2000-01-01" max="2100-12-31" {...invalid("day")} />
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
 * After a delete the page re-renders without the event, so the panel itself falls back to the day (see the page).
 */
export function DeleteEvent({ id, title }: { id: string; title: string }) {
  const [state, action, pending] = useActionState<CalendarEventFormState, FormData>(deleteCalendarEventAction, {});
  const confirmRef = useRef<HTMLDetailsElement>(null);

  return (
    <details ref={confirmRef} className="recipe-delete cal-event-delete">
      <summary className="quiet recipe-delete-start">
        <svg className="icon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false" fill="none"
          stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M5 7h14M10 7V5h4v2M7 7l.8 12h8.4L17 7M10.5 10.5v5M13.5 10.5v5" />
        </svg>
        Usuń wydarzenie
      </summary>
      <form action={action} className="recipe-delete-confirm" aria-label={`Potwierdź usunięcie wydarzenia ${title}`}>
        <input type="hidden" name="id" value={id} />
        <p>Usunąć wydarzenie „{title}”? Tego nie można cofnąć.</p>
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

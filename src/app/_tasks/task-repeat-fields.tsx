"use client";

import { useEffect, useId, useState } from "react";
import { RepeatIcon } from "@/app/icons";
import { useHydrated } from "@/app/use-hydrated";
import { isoWeekday } from "@/modules/calendar/recurrence";
import { completionFrequencyOf, firstDay, type CompletionFrequency, type TaskRepeat, type TaskSeriesRule } from "@/modules/tasks/repeat";
import type { SubmittedTaskValues, TaskRepeatErrors, TaskRepeatField } from "@/modules/tasks/repeat-form";
import { dayLabel } from "../_calendar/calendar-text";
import { RepeatFields } from "../_calendar/repeat-fields";
import { initialRepeat, repeatFromValues, ruleOfState, validDay, type RepeatState } from "../_calendar/repeat-state";
import { intervalUnit } from "../_calendar/repeat-text";
import { taskRepeatLabel } from "./repeat-text";

type Mode = "" | TaskRepeat["mode"];
type State = { mode: Mode; calendar: RepeatState; interval: string; frequency: CompletionFrequency };

const modes: { value: Mode; label: string; example: string }[] = [
  { value: "", label: "Nie powtarzaj", example: "" },
  { value: "calendar", label: "Według kalendarza", example: "np. co wtorek albo co miesiąc" },
  { value: "completion", label: "Po wykonaniu", example: "np. 14 dni od ostatniego razu" },
];

/** Weekly on the task's own weekday, and two weeks after completion: enough for most chores. */
function initialState(repeat: TaskRepeat | null, sent?: SubmittedTaskValues): State {
  const calendar = initialRepeat(repeat?.mode === "calendar" ? repeat.rule : null, "");
  const saved: State = {
    mode: repeat?.mode ?? "", calendar: { ...calendar, frequency: calendar.frequency || "weekly" },
    interval: String(repeat?.mode === "completion" ? repeat.interval : 14),
    frequency: repeat?.mode === "completion" ? repeat.frequency : "daily",
  };
  if (!sent) return saved;
  return {
    mode: modes.find(({ value }) => value === sent.repeatMode)?.value ?? "", calendar: repeatFromValues(sent.calendar),
    interval: sent.completionInterval, frequency: completionFrequencyOf(sent.completionFrequency),
  };
}

/**
 * "Powtarzanie", folded so that adding an ordinary task stays short. Works without JavaScript: every field is in the
 * form, CSS (`:has`) shows those of the chosen kind and the server reads only them. No weekday chosen means the
 * weekday of the task's day, which is also what the fields show as long as nobody picks another.
 */
export function TaskRepeatFields({ repeat, day, savedDay, ruleDay, today, sent, errors }: {
  /** The saved repeat, counted from this occurrence. */
  repeat: TaskRepeat | null;
  /** The form's day field right now; empty means today. */
  day: string;
  /** The day the form was opened with and the rule's own day of this occurrence (it may have been moved), when editing. */
  savedDay?: string | null;
  ruleDay?: string | null;
  today: string;
  sent?: SubmittedTaskValues;
  errors?: TaskRepeatErrors;
}) {
  const hydrated = useHydrated();
  const id = useId();
  const [state, setState] = useState(() => initialState(repeat, sent));
  const [restart, setRestart] = useState(false);
  const [open, setOpen] = useState(() => sent !== undefined && sent.repeatMode !== "");
  // An error in the folded part must be seen.
  useEffect(() => {
    if (errors) setOpen(true);
  }, [errors]);
  const set = (change: Partial<State>) => setState({ ...state, ...change });

  const field = validDay(day) ? day : today;
  const counted = ruleDay && !restart && day === (savedDay ?? "") ? ruleDay : field;
  const calendar = hydrated && state.calendar.weekdays.length === 0
    ? { ...state.calendar, weekdays: [isoWeekday(counted)] } : state.calendar;
  const rule = ruleOfState(calendar);
  const start = rule && firstDay(counted, rule);
  const now: TaskSeriesRule | null = state.mode === "completion"
    ? { mode: "completion", frequency: state.frequency, interval: Number(state.interval) || 1 }
    : state.mode === "calendar" && rule ? { mode: "calendar", rule, startDay: counted } : null;

  const errorId = (name: TaskRepeatField) => `${id}-${name}`;
  const invalid = (name: TaskRepeatField) => errors?.[name] ? { "aria-invalid": true as const, "aria-describedby": errorId(name) } : {};
  const error = (name: TaskRepeatField) => errors?.[name]
    ? <span id={errorId(name)} className="form-error cal-field-error">{errors?.[name]}</span> : null;

  return (
    <details className="task-repeat" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        <RepeatIcon size={18} /><span>Powtarzanie</span>
        <span className="task-repeat-now">{now ? taskRepeatLabel(now) : "nie powtarza się"}</span>
        <svg className="icon task-row-chevron" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"
          fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg>
      </summary>
      <div className="task-repeat-body">
        <fieldset>
          <legend className="sr-only">Rodzaj powtarzania</legend>
          {modes.map(({ value, label, example }) => (
            <label key={value} className="task-repeat-mode">
              <input type="radio" name="repeatMode" value={value} checked={state.mode === value} onChange={() => set({ mode: value })} />
              <span>{label}{example && <small>{example}</small>}</span>
            </label>
          ))}
        </fieldset>
        <div className="task-repeat-calendar">
          <RepeatFields always day={counted} hydrated={hydrated} state={calendar} onChange={(next) => set({ calendar: next })}
            error={error} invalid={invalid} />
          {!hydrated && <p className="cal-hint">Bez zaznaczonego dnia tygodnia liczy się dzień zadania. Zadanie bez dnia zaczyna się dziś.</p>}
          {hydrated && start && start !== ruleDay && <p className="cal-hint">Pierwszy termin: {dayLabel(start).toLowerCase()}.</p>}
          {ruleDay && (
            <label className="cal-check">
              <input type="checkbox" name="repeatRestart" value="1" checked={restart} onChange={(change) => setRestart(change.target.checked)} />
              <span>Licz od nowa od wpisanej wyżej daty</span>
            </label>
          )}
          <p className="cal-hint">Pominięte terminy się nie zbierają: na liście jest zawsze jedno zadanie.</p>
        </div>
        <div className="task-repeat-completion">
          <div>
            <div className="task-repeat-after">
              <input name="completionInterval" type="number" inputMode="numeric" min={1} max={99} value={state.interval}
                aria-label="Ile czasu po wykonaniu" onChange={(change) => set({ interval: change.target.value })} {...invalid("completionInterval")} />
              <select name="completionFrequency" aria-label="Jednostka czasu po wykonaniu" value={state.frequency}
                onChange={(change) => set({ frequency: completionFrequencyOf(change.target.value) })}>
                {(["daily", "weekly", "monthly"] as const).map((frequency) => (
                  <option key={frequency} value={frequency}>{intervalUnit(frequency, hydrated ? Number(state.interval) || 1 : 5)}</option>
                ))}
              </select>
              <span>po wykonaniu</span>
            </div>
            {error("completionInterval")}
          </div>
          <p className="cal-hint">Następny termin liczy się od dnia, w którym naprawdę ukończysz zadanie.</p>
        </div>
      </div>
    </details>
  );
}

"use client";

import type { ReactNode } from "react";
import { repeatLimits, type RepeatFrequency, type RepeatRule } from "@/modules/calendar/recurrence";
import { ruleOfState, validDay, type RepeatState } from "./repeat-state";
import {
  canRepeatOnLast, fullWeekdays, intervalUnit, monthlyDayLabel, monthlyLastLabel, monthlyWeekdayLabel, repeatSummary,
  shortWeekdays,
} from "./repeat-text";

const frequencyLabels: Record<RepeatFrequency | "", string> = {
  "": "Nie powtarzaj", daily: "Codziennie", weekly: "Co tydzień", monthly: "Co miesiąc", yearly: "Co rok",
};

/**
 * "Powtarzaj" and, once a repeat is chosen, its details: every N, weekdays (weekly), which day (monthly) and the end.
 * All fields are always in the form; CSS (`:has`) shows those of the chosen frequency, so the form stays short and
 * works the same without JavaScript. The server reads only the fields of the chosen frequency and end.
 */
export function RepeatFields({ day, hydrated, state, onChange, error, invalid, always = false }: {
  day: string;
  /** Whether it repeats at all is asked elsewhere (tasks): no "Nie powtarzaj" here. */
  always?: boolean;
  /** False on the server and without JavaScript. */
  hydrated: boolean;
  state: RepeatState;
  onChange: (next: RepeatState) => void;
  error: (field: "repeat" | "repeatInterval" | "repeatWeekdays" | "repeatMonthly" | "repeatUntil" | "repeatCount") => ReactNode;
  invalid: (field: "repeat" | "repeatInterval" | "repeatWeekdays" | "repeatMonthly" | "repeatUntil" | "repeatCount") => object;
}) {
  const set = (change: Partial<RepeatState>) => onChange({ ...state, ...change });
  const interval = Number(state.interval) || 1;
  const rule = ruleOfState(state);
  // Without JavaScript the date field may change after rendering: labels that depend on the day stay neutral then,
  // every monthly choice is offered, and the server checks the choice against the day sent.
  const dayValid = hydrated && validDay(day);

  return (
    <div className="cal-repeat">
      <div className="cal-field">
        <label>{always ? "Jak często" : "Powtarzaj"}
          <select name="repeat" className="cal-repeat-select" value={state.frequency}
            onChange={(change) => set({ frequency: change.target.value as RepeatState["frequency"] })} {...invalid("repeat")}>
            {(Object.keys(frequencyLabels) as (RepeatFrequency | "")[]).filter((value) => value !== "" || !always).map((value) => (
              <option key={value} value={value}>{frequencyLabels[value]}</option>
            ))}
          </select>
        </label>
        {error("repeat")}
      </div>
      <div className="cal-repeat-details">
        <div className="cal-field">
          <label className="cal-repeat-interval">
            <span>Co</span>
            <input name="repeatInterval" type="number" inputMode="numeric" min={1} max={repeatLimits.maxInterval} value={state.interval}
              onChange={(change) => set({ interval: change.target.value })} {...invalid("repeatInterval")} />
            {(["daily", "weekly", "monthly", "yearly"] as const).map((frequency) => (
              <span key={frequency} className="cal-repeat-unit" data-frequency={frequency}>{intervalUnit(frequency, interval)}</span>
            ))}
          </label>
          {error("repeatInterval")}
        </div>
        <fieldset className="cal-repeat-weekly" {...invalid("repeatWeekdays")}>
          <legend>W dni tygodnia</legend>
          <div className="cal-weekdays-pick">
            {shortWeekdays.map((short, index) => {
              const weekday = index + 1;
              return (
                <label key={short} className="cal-weekday">
                  <input type="checkbox" name="repeatWeekdays" value={weekday} aria-label={fullWeekdays[index]}
                    checked={state.weekdays.includes(weekday)}
                    onChange={(change) => set({
                      weekdays: change.target.checked ? [...state.weekdays, weekday] : state.weekdays.filter((item) => item !== weekday),
                    })} />
                  <span aria-hidden="true">{short}</span>
                </label>
              );
            })}
          </div>
          {error("repeatWeekdays")}
        </fieldset>
        <fieldset className="cal-repeat-monthly" {...invalid("repeatMonthly")}>
          <legend>Którego dnia</legend>
          <div className="cal-repeat-options">
            <label className="cal-check"><input type="radio" name="repeatMonthly" value="day" checked={state.monthlyMode === "day"}
              onChange={() => set({ monthlyMode: "day" })} /><span>{dayValid ? `${monthlyDayLabel(day)} miesiąca` : "Tego samego dnia miesiąca (np. 15.)"}</span></label>
            <label className="cal-check"><input type="radio" name="repeatMonthly" value="weekday" checked={state.monthlyMode === "weekday"}
              onChange={() => set({ monthlyMode: "weekday" })} /><span>{dayValid ? `${monthlyWeekdayLabel(day)} miesiąca` : "W ten sam dzień tygodnia (np. 2. wtorek)"}</span></label>
            {(!dayValid || canRepeatOnLast(day) || state.monthlyMode === "last_weekday") && (
              <label className="cal-check"><input type="radio" name="repeatMonthly" value="last_weekday" checked={state.monthlyMode === "last_weekday"}
                onChange={() => set({ monthlyMode: "last_weekday" })} /><span>{dayValid ? `${monthlyLastLabel(day)} miesiąca` : "W ostatni taki dzień tygodnia (np. ostatni piątek)"}</span></label>
            )}
          </div>
          {error("repeatMonthly")}
        </fieldset>
        <fieldset className="cal-repeat-end">
          <legend>Koniec</legend>
          <div className="cal-repeat-options">
            <label className="cal-check"><input type="radio" name="repeatEnd" value="never" checked={state.end === "never"}
              onChange={() => set({ end: "never" })} /><span>Nigdy</span></label>
            <div className="cal-repeat-end-row">
              <label className="cal-check"><input type="radio" name="repeatEnd" value="until" checked={state.end === "until"}
                onChange={() => set({ end: "until" })} /><span>Do dnia</span></label>
              <input name="repeatUntil" type="date" value={state.until} aria-label="Ostatni dzień powtarzania"
                onChange={(change) => set({ until: change.target.value, end: "until" })} {...invalid("repeatUntil")} />
            </div>
            {error("repeatUntil")}
            <div className="cal-repeat-end-row">
              <label className="cal-check"><input type="radio" name="repeatEnd" value="count" checked={state.end === "count"}
                onChange={() => set({ end: "count" })} /><span>Po</span></label>
              <input name="repeatCount" type="number" inputMode="numeric" min={1} max={repeatLimits.maxCount} value={state.count}
                aria-label="Liczba powtórzeń" onChange={(change) => set({ count: change.target.value, end: "count" })} {...invalid("repeatCount")} />
              <span>razach</span>
            </div>
            {error("repeatCount")}
          </div>
        </fieldset>
        {rule && dayValid && <p className="cal-repeat-summary">{repeatSummary(day, rule)}</p>}
      </div>
    </div>
  );
}

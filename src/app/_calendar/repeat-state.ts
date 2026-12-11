/** The repeat fields' state and the rule it stands for; pure, so it is tested without a browser. */
import { isoWeekday, type MonthlyMode, type RepeatFrequency, type RepeatRule } from "../../modules/calendar/recurrence";
import { parseIsoDay } from "../../lib/iso-day";
import { canRepeatOnLast } from "./repeat-text";

type RepeatEnd = "never" | "until" | "count";

export type RepeatState = {
  frequency: RepeatFrequency | "";
  interval: string;
  weekdays: number[];
  monthlyMode: MonthlyMode;
  end: RepeatEnd;
  until: string;
  count: string;
};

/** A real ISO day (the date field may hold anything while typing). */
export function validDay(day: string): boolean {
  try {
    parseIsoDay(day);
    return true;
  } catch {
    return false;
  }
}

/** The fields as a refused save sent them (see `submittedValues`), to fill the form again. */
export function repeatFromValues(values: {
  repeat: string; repeatInterval: string; repeatWeekdays: string[]; repeatMonthly: string; repeatEnd: string;
  repeatUntil: string; repeatCount: string;
}): RepeatState {
  const frequencies: RepeatState["frequency"][] = ["", "daily", "weekly", "monthly", "yearly"];
  const modes: MonthlyMode[] = ["day", "weekday", "last_weekday"];
  const ends: RepeatEnd[] = ["never", "until", "count"];
  return {
    frequency: frequencies.find((value) => value === values.repeat) ?? "",
    interval: values.repeatInterval,
    weekdays: values.repeatWeekdays.map(Number).filter((weekday) => Number.isInteger(weekday) && weekday >= 1 && weekday <= 7),
    monthlyMode: modes.find((value) => value === values.repeatMonthly) ?? "day",
    end: ends.find((value) => value === values.repeatEnd) ?? "never",
    until: values.repeatUntil,
    count: values.repeatCount,
  };
}

/** The form's starting values: the saved rule, or "Nie powtarzaj" with sensible defaults for `day`. */
export function initialRepeat(rule: RepeatRule | null, day: string): RepeatState {
  return {
    frequency: rule?.frequency ?? "",
    interval: String(rule?.interval ?? 1),
    weekdays: rule?.weekdays ?? (validDay(day) ? [isoWeekday(day)] : []),
    monthlyMode: rule?.monthlyMode ?? "day",
    end: rule?.until ? "until" : rule?.count ? "count" : "never",
    until: rule?.until ?? "",
    count: String(rule?.count ?? 10),
  };
}

/** The rule the fields describe right now, for the summary and for comparing with the saved one; `null` = no repeat. */
export function ruleOfState(state: RepeatState): RepeatRule | null {
  if (state.frequency === "") return null;
  const whole = (value: string, fallback: number) => /^\d+$/.test(value.trim()) ? Number(value) : fallback;
  return {
    frequency: state.frequency,
    interval: whole(state.interval, 1),
    weekdays: state.frequency === "weekly" ? [...state.weekdays].sort((left, right) => left - right) : null,
    monthlyMode: state.frequency === "monthly" ? state.monthlyMode : null,
    until: state.end === "until" && validDay(state.until) ? state.until : null,
    count: state.end === "count" ? whole(state.count, 0) || null : null,
  };
}

/** A new day for the event: a weekly rule still on the old day's weekday alone follows it (as in Google Calendar). */
export function followDay(state: RepeatState, previous: string, next: string): RepeatState {
  if (!validDay(previous) || !validDay(next)) return state;
  const weekdays = state.weekdays.length === 1 && state.weekdays[0] === isoWeekday(previous) ? [isoWeekday(next)] : state.weekdays;
  const monthlyMode = state.monthlyMode === "last_weekday" && !canRepeatOnLast(next) ? "weekday" : state.monthlyMode;
  return { ...state, weekdays, monthlyMode };
}


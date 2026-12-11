/**
 * Polish words for repeating events: the rule summary shown in the form and the event panel
 * ("Co 2 tygodnie: pn, śr · do 30 cze 2027"), and the labels of the form's choices.
 */
import { isLastWeekdayOfMonth, isoWeekday, weekdayOrdinal, type RepeatRule } from "../../modules/calendar/recurrence";

/** Polish plural: 1 → one, 2–4 (not 12–14) → few, otherwise many. */
function plural(count: number, one: string, few: string, many: string): string {
  if (count === 1) return one;
  const units = count % 10;
  const tens = count % 100;
  return units >= 2 && units <= 4 && (tens < 12 || tens > 14) ? few : many;
}

/** Short weekday names in ISO order (index 0 = Monday). */
export const shortWeekdays = ["pn", "wt", "śr", "czw", "pt", "sob", "nd"] as const;
/** Full names for screen readers and the monthly choice. */
export const fullWeekdays = ["poniedziałek", "wtorek", "środa", "czwartek", "piątek", "sobota", "niedziela"] as const;
const weekdaysGenitive = ["poniedziałku", "wtorku", "środy", "czwartku", "piątku", "soboty", "niedzieli"] as const;
/** Masculine weekdays take "ostatni", the feminine ones "ostatnia". */
const lastWord = (weekday: number) => [3, 6, 7].includes(weekday) ? "ostatnia" : "ostatni";

const shortDate = new Intl.DateTimeFormat("pl-PL", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const dayMonth = new Intl.DateTimeFormat("pl-PL", { day: "numeric", month: "long", timeZone: "UTC" });
const date = (day: string) => new Date(`${day}T00:00:00Z`);

/** "Co tydzień", "Co 2 tygodnie", "Co 5 tygodni"… for a frequency and interval. */
export function everyLabel(frequency: RepeatRule["frequency"], interval: number): string {
  if (interval === 1) return { daily: "Codziennie", weekly: "Co tydzień", monthly: "Co miesiąc", yearly: "Co roku" }[frequency];
  const unit = {
    daily: "dni",
    weekly: plural(interval, "tydzień", "tygodnie", "tygodni"),
    monthly: plural(interval, "miesiąc", "miesiące", "miesięcy"),
    yearly: plural(interval, "rok", "lata", "lat"),
  }[frequency];
  return `Co ${interval} ${unit}`;
}

/** The unit after the interval field: "dzień"/"dni", "tydzień"/"tygodnie"… */
export function intervalUnit(frequency: RepeatRule["frequency"], interval: number): string {
  return {
    daily: plural(interval, "dzień", "dni", "dni"),
    weekly: plural(interval, "tydzień", "tygodnie", "tygodni"),
    monthly: plural(interval, "miesiąc", "miesiące", "miesięcy"),
    yearly: plural(interval, "rok", "lata", "lat"),
  }[frequency];
}

/** "15. dnia" */
export const monthlyDayLabel = (start: string) => `${date(start).getUTCDate()}. dnia`;
/** "2. wtorek" */
export const monthlyWeekdayLabel = (start: string) => `${weekdayOrdinal(start)}. ${fullWeekdays[isoWeekday(start) - 1]}`;
/** "ostatni piątek", "ostatnia środa" */
export const monthlyLastLabel = (start: string) => `${lastWord(isoWeekday(start))} ${fullWeekdays[isoWeekday(start) - 1]}`;

/** "30 cze 2027" */
export const shortDateLabel = (day: string) => shortDate.format(date(day));

/** "1 raz", "3 razy" */
export const timesLabel = (count: number) => `${count} ${plural(count, "raz", "razy", "razy")}`;

/** When some months or years have no such day, the summary says they are skipped. */
function skippedNote(start: string, rule: RepeatRule): string | null {
  const dayOfMonth = date(start).getUTCDate();
  if (rule.frequency === "monthly" && rule.monthlyMode === "day" && dayOfMonth >= 29) {
    return `pomija miesiące bez ${dayOfMonth}. dnia`;
  }
  if (rule.frequency === "monthly" && rule.monthlyMode === "weekday" && weekdayOrdinal(start) === 5) {
    return `pomija miesiące bez 5. ${weekdaysGenitive[isoWeekday(start) - 1]}`;
  }
  if (rule.frequency === "yearly" && start.slice(5) === "02-29") return "pomija lata nieprzestępne";
  return null;
}

/**
 * The whole rule in one line: "Co 2 tygodnie: pn, śr · do 30 cze 2027", "Co miesiąc: 31. dnia · 10 razy ·
 * pomija miesiące bez 31. dnia", "Co roku: 29 lutego · pomija lata nieprzestępne".
 */
export function repeatSummary(start: string, rule: RepeatRule): string {
  const every = everyLabel(rule.frequency, rule.interval);
  const which = (() => {
    switch (rule.frequency) {
      case "daily": return null;
      case "weekly": return (rule.weekdays ?? [isoWeekday(start)]).map((weekday) => shortWeekdays[weekday - 1]).join(", ");
      case "monthly":
        return rule.monthlyMode === "weekday" ? monthlyWeekdayLabel(start)
          : rule.monthlyMode === "last_weekday" ? monthlyLastLabel(start) : monthlyDayLabel(start);
      case "yearly": return dayMonth.format(date(start));
    }
  })();
  const end = rule.until ? `do ${shortDateLabel(rule.until)}` : rule.count ? timesLabel(rule.count) : null;
  return [which ? `${every}: ${which}` : every, end, skippedNote(start, rule)].filter(Boolean).join(" · ");
}

/** Whether "ostatni wtorek" makes sense for this day (it is in the month's last seven days). */
export const canRepeatOnLast = isLastWeekdayOfMonth;

import { addDays } from "@/lib/iso-day";
import { timeInWarsaw, todayInWarsaw } from "@/lib/warsaw-date";
import type { Reason } from "@/modules/week-review/meals";
import type { ReviewStep } from "@/modules/week-review/vocabulary";
import { dayMonthLabel, dayNumber } from "../_meal-plan/plan-text";
import { prepTimeLabel } from "../_recipes/recipe-text";

export const stepTitles: Record<ReviewStep, string> = {
  miniony: "Miniony tydzień", tydzien: "Nadchodzący tydzień", jadlospis: "Jadłospis", zakupy: "Zakupy", podsumowanie: "Tydzień w skrócie",
};

/** "28 grudnia – 3 stycznia", "4–10 stycznia" */
export function shortWeekLabel(days: readonly string[]): string {
  const last = days[days.length - 1];
  return days[0].slice(0, 7) === last.slice(0, 7) ? `${dayNumber(days[0])}–${dayMonthLabel(last)}` : `${dayMonthLabel(days[0])} – ${dayMonthLabel(last)}`;
}

/** "dziś o 18:12", "wczoraj o 9:05", "27 grudnia" */
export function whenLabel(at: Date, today: string): string {
  const day = todayInWarsaw(at);
  const time = timeInWarsaw(at).replace(/^0/, "");
  return day === today ? `dziś o ${time}` : day === addDays(today, -1) ? `wczoraj o ${time}` : dayMonthLabel(day);
}

const months = ["styczniu", "lutym", "marcu", "kwietniu", "maju", "czerwcu", "lipcu", "sierpniu", "wrześniu", "październiku", "listopadzie", "grudniu"];
/** "w grudniu" */
export const inMonth = (month: string) => `${month.endsWith("-09") ? "we" : "w"} ${months[Number(month.slice(5, 7)) - 1]}`;

const untilDays = ["niedzieli", "poniedziałku", "wtorku", "środy", "czwartku", "piątku", "soboty"];
/** "do środy" within the week being planned, otherwise "do 5 stycznia" */
const until = (day: string, weekEnd: string) => `do ${day <= weekEnd ? untilDays[new Date(`${day}T00:00:00Z`).getUTCDay()] : dayMonthLabel(day)}`;

/** Why a dish is proposed, as said under its name. */
export function reasonText(reason: Reason, weekEnd: string, monday: string): string {
  switch (reason.kind) {
    // Names stay as they are in the pantry: no guessing of their inflection.
    case "expiring": return `zużyje: ${reason.products.map(({ name, until: day }) => `${name.toLocaleLowerCase("pl-PL")} (${until(day, weekEnd)})`).join(", ")}`;
    case "stock": return reason.available === reason.needed ? "wszystko masz w domu" : `masz w domu ${reason.available} z ${reason.needed} składników`;
    case "quick": return `gotowe w ${prepTimeLabel(reason.minutes)}`;
    case "rested": {
      if (reason.lastDay === null) return "jeszcze nie było w jadłospisie";
      const weeks = Math.floor((Date.parse(monday) - Date.parse(reason.lastDay)) / (7 * 86_400_000));
      return `nie było od ${weeks} tygodni`;
    }
  }
}

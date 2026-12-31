import { addDays } from "@/lib/iso-day";
import { nearDayLabel } from "../_calendar/calendar-text";
import { repeatSummary } from "../_calendar/repeat-text";
import { categoryLabels } from "@/modules/budget/plan";
import { packageOfCard, type CaptureCard } from "@/modules/capture/cards";
import type { CaptureField, CaptureKind, CapturePerson } from "@/modules/capture/types";
import { unitAbbreviations } from "@/modules/kitchen/ingredients";
import { pantryLocationLabels } from "../_pantry/pantry-text";

export const kindLabels: Record<CaptureKind, string> = {
  task: "Zadanie", event: "Wydarzenie", shopping: "Zakupy", expense: "Wydatek", pantry: "Zapasy",
};
export const markLabels: Record<CaptureField, string> = {
  kind: "rodzaj", text: "nazwę", day: "dzień", time: "godzinę", repeat: "powtarzanie", person: "osobę", amount: "kwotę", category: "kategorię",
  quantity: "ilość", expiresOn: "datę ważności",
};

const validDay = (day: string) => /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(Date.parse(day));
const dayText = (day: string, today: string) => {
  if (!validDay(day)) return null;
  const label = nearDayLabel(day, today);
  // Another year is worth a word, but not on New Year's Eve: "Jutro" says it all.
  return day.slice(0, 4) === today.slice(0, 4) || day === addDays(today, 1) ? label : `${label} ${day.slice(0, 4)}`;
};

/** The card in one line: when, for whom, how much. What is said here is what will be saved; `shared` is on the card's own switch. */
export function cardSummary(card: CaptureCard, { today, people, shared }: { today: string; people: readonly CapturePerson[]; shared: boolean }): string {
  const day = dayText(card.day, today);
  const when = day && (card.time ? `${day}, ${card.time}${card.kind === "event" && card.endTime ? `–${card.endTime}` : ""}` : day);
  const amount = card.quantity.trim() && `${card.quantity.trim()}${card.unit ? ` ${unitAbbreviations[card.unit]}` : ""}`;
  const size = packageOfCard(card) && [card.packageQuantity?.trim(), card.packageUnit && unitAbbreviations[card.packageUnit]].filter(Boolean).join(" ");
  switch (card.kind) {
    case "task":
      return [when || "Bez dnia", card.repeat && repeatSummary(validDay(card.day) ? card.day : today, card.repeat),
        shared && people.find(({ userId }) => userId === card.personId)?.name].filter(Boolean).join(" · ");
    case "event":
      return [when || "Bez dnia", !card.time && "cały dzień", card.repeat && repeatSummary(validDay(card.day) ? card.day : today, card.repeat)].filter(Boolean).join(" · ");
    case "shopping": return amount;
    case "expense": return [categoryLabels[card.category], day].filter(Boolean).join(" · ");
    case "pantry": return [[amount || "Bez ilości", size && `po ${size}`].filter(Boolean).join(" "), card.location && pantryLocationLabels[card.location], validDay(card.expiresOn) && `ważne do: ${dayText(card.expiresOn, today)}`].filter(Boolean).join(" · ");
  }
}

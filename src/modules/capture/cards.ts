/**
 * The cards of "Dodaj cokolwiek": a proposal as the person edits it, its checks and what is sent to save it. One flat
 * shape for every kind, so changing the kind loses nothing typed. Pure.
 */
import { parseAmount, type CategoryCode } from "../budget/plan";
import { isoWeekday, type RepeatFrequency, type RepeatRule } from "../calendar/recurrence";
import { defaultReminder } from "../notifications/reminder";
import { normalizeQuantityInput, shoppingItemInputSchema } from "../kitchen/validation";
import type { IngredientUnit } from "../kitchen/vocabulary";
import { firstDay } from "../tasks/repeat";
import { newTaskScope } from "../tasks/scope";
import type { AddChange } from "../kitchen/changes/protocol";
import type { PackageUnit, PantryLocation } from "../pantry/vocabulary";
import { countedInPackages } from "../kitchen/amounts";
import { peopleNamed } from "./people";
import { capitalize } from "./polish";
import type { SaveEntry, SaveField } from "./protocol";
import { needsHousehold, type CaptureField, type CaptureKind, type CapturePerson, type Proposal } from "./types";

export type CaptureCard = {
  id: string;
  kind: CaptureKind;
  text: string;
  day: string;
  time: string;
  endTime: string;
  /** Minutes before the hour; `null` until the person chooses: then the module's own default. */
  reminder: number | null;
  repeat: RepeatRule | null;
  /** `null` only in drafts from before new tasks were shared; see `isShared`. */
  shared: boolean | null;
  personId: string;
  amount: string;
  category: CategoryCode;
  /** "" until chosen, "pool" or `private:<user id>`. Never guessed. */
  source: string;
  quantity: string;
  unit: IngredientUnit | "";
  /** What one package at home holds, "" when not known; missing in drafts from before there were sizes. */
  packageQuantity?: string;
  packageUnit?: PackageUnit | "";
  /** "" lets the pantry decide, as its quick add does. */
  location: PantryLocation | "";
  expiresOn: string;
  unsure: CaptureField[];
  problem?: { message: string; field?: SaveField };
};

/** Which mark "sprawdź" an input answers for. */
const markOf: Partial<Record<keyof CaptureCard, CaptureField>> = {
  kind: "kind", text: "text", day: "day", time: "time", endTime: "time", repeat: "repeat", personId: "person", amount: "amount", category: "category",
  quantity: "quantity", unit: "quantity", packageQuantity: "quantity", packageUnit: "quantity", expiresOn: "expiresOn",
};
/** The marks that mean something for each kind; the others are not shown. */
const fieldsOfKind: Record<CaptureKind, readonly CaptureField[]> = {
  task: ["kind", "text", "day", "time", "repeat", "person"],
  event: ["kind", "text", "day", "time", "repeat"],
  shopping: ["kind", "text", "quantity"],
  expense: ["kind", "text", "day", "amount", "category"],
  pantry: ["kind", "text", "quantity", "expiresOn"],
};
export const marksOf = ({ kind, unsure }: Pick<CaptureCard, "kind" | "unsure">) => unsure.filter((field) => fieldsOfKind[kind].includes(field));

/** Whether the household will see it. A card left from an earlier draft keeps what it said then: a task nobody was given is private. */
export const isShared = (card: Pick<CaptureCard, "kind" | "shared" | "personId">, household: boolean) =>
  household && (card.shared ?? (card.kind === "event" || (card.kind === "task" && card.personId !== "")));

const quantityText = (quantity: number | null) => quantity === null ? "" : String(quantity).replace(".", ",");

/** Cards for what was read. `person`: the model's word for who is to do it, matched here and never sent out. */
export function cardsFrom(proposals: readonly (Proposal & { person?: string | null })[], { newId, source, people, privateView = false }: {
  newId: () => string; source: string; people: readonly CapturePerson[]; privateView?: boolean;
}): CaptureCard[] {
  const tasksShared = newTaskScope({ household: true, privateView }) === "household";
  return proposals.map((proposal) => {
    const unsure = new Set(proposal.unsure);
    const named = proposal.person ? peopleNamed(proposal.person, people) : [];
    if (named.length > 1) unsure.add("person");
    // A name nobody in the household has stays in the text.
    const text = proposal.person && named.length === 0 ? `${capitalize(proposal.person)}: ${proposal.text}`.slice(0, 160) : proposal.text;
    const personId = proposal.personId ?? named[0]?.userId ?? "";
    return {
      id: newId(), kind: proposal.kind, text, day: proposal.day ?? "", time: proposal.time ?? "", endTime: proposal.endTime ?? "",
      reminder: null, repeat: proposal.repeat, shared: !proposal.private && (tasksShared || proposal.kind === "event" || personId !== ""), personId, amount: proposal.amount ?? "",
      category: proposal.category ?? "other", source, quantity: quantityText(proposal.quantity), unit: proposal.unit ?? "",
      // An answer from a server older than this page has no sizes.
      packageQuantity: quantityText(proposal.packageQuantity ?? null), packageUnit: proposal.packageUnit ?? "",
      location: proposal.location ?? "", expiresOn: proposal.expiresOn ?? "", unsure: [...unsure],
    };
  });
}

/** A change made on the card: the field counts as checked, and an old refusal goes away. */
export function changeCard(card: CaptureCard, change: Partial<CaptureCard>, today: string): CaptureCard {
  const checked = Object.keys(change).map((name) => markOf[name as keyof CaptureCard]);
  const next: CaptureCard = { ...card, ...change, unsure: card.unsure.filter((field) => !checked.includes(field)), problem: undefined };
  if (change.kind) {
    // An event and an expense always have a day.
    if ((change.kind === "event" || change.kind === "expense") && next.day === "") next.day = today;
    if (change.kind === "expense" && next.day > today) next.day = today;
    if (change.kind === "pantry" && next.quantity === "") next.quantity = "1";
  }
  if (change.day !== undefined && next.repeat?.weekdays?.length === 1 && isRealDay(next.day)) {
    // "co wtorek" moved to a Wednesday is every Wednesday, as in the calendar's form.
    next.repeat = { ...next.repeat, weekdays: [isoWeekday(next.day)] };
  }
  return next;
}

const isRealDay = (day: string) => /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(Date.parse(day));

/** A repeat chosen from the short list, on the weekday or the day of the month of `day`. */
export function simpleRepeat(frequency: RepeatFrequency | "", day: string, today: string): RepeatRule | null {
  if (frequency === "") return null;
  const start = isRealDay(day) ? day : today;
  return {
    frequency, interval: 1, weekdays: frequency === "weekly" ? [isoWeekday(start)] : null, monthlyMode: frequency === "monthly" ? "day" : null, until: null, count: null,
  };
}

/** What can be told without the server; the server checks everything again with the module's own rules. */
export function problemOf(card: CaptureCard, { today, household }: { today: string; household: boolean }): CaptureCard["problem"] {
  if (needsHousehold(card.kind) && !household) return { message: "Do tego potrzebne jest gospodarstwo. Zmień rodzaj na zadanie albo wydarzenie." };
  if (card.text.trim() === "") return { message: card.kind === "expense" ? "Wpisz, za co." : "Wpisz nazwę.", field: "text" };
  switch (card.kind) {
    case "task":
      if (card.time && !card.day) return { message: "Wybierz też dzień. Godzina bez dnia nie działa.", field: "day" };
      return undefined;
    case "event":
      if (!card.day) return { message: "Wybierz dzień wydarzenia.", field: "day" };
      if (card.endTime && !(card.time && card.endTime > card.time)) return { message: "Koniec musi być po początku.", field: "endTime" };
      return undefined;
    case "expense":
      if ((parseAmount(card.amount.replace(/\s/g, "")) ?? 0n) === 0n) return { message: "Podaj kwotę większą od zera, np. 12,50.", field: "amount" };
      if (card.source === "") return { message: "Wybierz, kto płaci.", field: "source" };
      if (!card.day) return { message: "Podaj dzień zakupu.", field: "day" };
      if (card.day > today) return { message: "Dzień zakupu nie może być późniejszy niż dziś.", field: "day" };
      return undefined;
    case "shopping":
      return shoppingItemOf(card) ? undefined : { message: "Sprawdź nazwę i ilość.", field: "quantity" };
    case "pantry": {
      const quantity = normalizeQuantityInput(card.quantity);
      if (typeof quantity !== "number" || quantity <= 0) return { message: "Podaj ilość większą od zera.", field: "quantity" };
      const size = packageOfCard(card);
      if (!size) return undefined;
      if (typeof size.packageQuantity !== "number" || size.packageQuantity <= 0) return { message: "Podaj, ile mieści opakowanie, np. 500, albo wyczyść to pole.", field: "package" };
      return size.packageUnit === null ? { message: "Wybierz jednostkę opakowania.", field: "package" } : undefined;
    }
  }
}

/** The package size as the pantry takes it, not checked yet; `null` when there is none or the amount is not counted in packages. */
export function packageOfCard({ kind, unit, packageQuantity = "", packageUnit = "" }: CaptureCard) {
  if (kind !== "pantry" || !countedInPackages(unit || null) || packageQuantity.trim() === "") return null;
  return { packageQuantity: normalizeQuantityInput(packageQuantity), packageUnit: packageUnit || null };
}

/** The item for the shopping list's own queue, checked with its own rules. */
export function shoppingItemOf(card: CaptureCard): Pick<AddChange, "name" | "quantity" | "unit"> | null {
  const item = shoppingItemInputSchema.safeParse({ name: card.text, quantity: normalizeQuantityInput(card.quantity), unit: card.unit || null });
  return item.success ? { name: item.data.name, quantity: item.data.quantity, unit: item.data.unit } : null;
}

/** The reminder of a task or an event with an hour, as its own form would send it; `undefined` without one. */
export const reminderOf = ({ kind, time, reminder }: Pick<CaptureCard, "kind" | "time" | "reminder">) =>
  time && (kind === "task" || kind === "event") ? reminder ?? defaultReminder[kind] : undefined;

/** A rule whose first day is not one of its own starts on the next one that is. */
const startOf = (card: CaptureCard, today: string) => card.repeat ? firstDay(card.day || today, card.repeat) : card.day;

/** What is sent for a card, in the fields of its module's form; `null` for shopping, which goes through its queue. */
export function saveEntryOf(card: CaptureCard, { today, householdId }: { today: string; householdId?: string }): SaveEntry | null {
  const { id, kind } = card;
  const shared = isShared(card, householdId !== undefined);
  const text = card.text.trim();
  switch (kind) {
    case "shopping": return null;
    case "task": {
      const data = {
        title: text, plannedFor: startOf(card, today), plannedTime: card.day || card.repeat ? card.time : "",
        ...(reminderOf(card) === undefined ? {} : { reminder: reminderOf(card) }),
        repeat: card.repeat ? { mode: "calendar", rule: card.repeat } : null,
      };
      return { id, kind, data: shared ? { ...data, scope: "household", householdId, assignedUserId: card.personId } : { ...data, scope: "personal" } };
    }
    case "event":
      return {
        id, kind,
        data: {
          title: text, day: startOf(card, today), startTime: card.time || null, endTime: card.endTime || null, repeat: card.repeat,
          ...(reminderOf(card) === undefined ? {} : { reminder: reminderOf(card) }),
          visibility: shared ? "shared" : "private", ...(householdId ? { householdId } : {}),
        },
      };
    case "expense": {
      const payerId = card.source.startsWith("private:") ? card.source.slice("private:".length) : undefined;
      return {
        id, kind,
        data: {
          householdId, title: text, amount: card.amount.replace(/\s/g, ""), category: card.category, expenseDate: card.day,
          source: payerId ? "private" : card.source, ...(payerId ? { payerId } : {}),
        },
      };
    }
    case "pantry":
      return {
        id, kind,
        data: {
          householdId, name: text, quantity: normalizeQuantityInput(card.quantity), unit: card.unit || null, expiresOn: card.expiresOn || null,
          ...(card.location ? { location: card.location } : {}), ...packageOfCard(card),
        },
      };
  }
}

/** Where a saved entry can be seen. */
export function savedHref(card: CaptureCard, { today, householdId }: { today: string; householdId?: string }): string {
  const params = new URLSearchParams(householdId ? { dom: householdId } : {});
  switch (card.kind) {
    case "event":
      params.set("panel", startOf(card, today));
      break;
    case "expense":
      params.set("miesiac", card.day.slice(0, 7));
      params.set("widok", "wydatki");
      break;
  }
  const path = { task: "/zadania", event: "/kalendarz", shopping: "/zakupy", expense: "/budzet", pantry: "/zapasy" }[card.kind];
  const query = params.toString();
  return query ? `${path}?${query}` : path;
}


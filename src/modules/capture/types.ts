import type { CategoryCode } from "../budget/plan";
import type { RepeatRule } from "../calendar/recurrence";
import type { IngredientUnit } from "../kitchen/vocabulary";
import type { PackageUnit, PantryLocation } from "../pantry/vocabulary";

/** What a written entry can become. */
export const captureKinds = ["task", "event", "shopping", "expense", "pantry"] as const;
export type CaptureKind = (typeof captureKinds)[number];
export const needsHousehold = (kind: CaptureKind) => kind !== "task" && kind !== "event";

/** Longest text read at once; the field stops there. */
export const captureTextMaxLength = 2000;
/** Most entries of one text; the rest would not fit a screen anyone checks. */
export const captureMaxEntries = 40;

/** Fields the card marks "sprawdź" when the reader is not sure of them. */
export const captureFields = ["kind", "text", "day", "time", "repeat", "person", "amount", "category", "quantity", "expiresOn"] as const;
export type CaptureField = (typeof captureFields)[number];

/**
 * One entry read from the text, by the rules on the device or by the model. Only a proposal: nothing here saves, and the
 * person always sees it first. `null` means the text does not say.
 */
export type Proposal = {
  kind: CaptureKind;
  text: string;
  /** Planned day, the event's day or the day of the purchase. */
  day: string | null;
  /** `HH:MM` */
  time: string | null;
  endTime: string | null;
  repeat: RepeatRule | null;
  /** The household member who is to do it (tasks). */
  personId: string | null;
  /** As the amount field takes it: "45" or "45,50". */
  amount: string | null;
  category: CategoryCode | null;
  quantity: number | null;
  unit: IngredientUnit | null;
  /** What one package at home holds ("2 opak. po 500 g"); both or neither, and only with a counted `unit`. */
  packageQuantity: number | null;
  packageUnit: PackageUnit | null;
  location: PantryLocation | null;
  expiresOn: string | null;
  /** The text says it is only for its author ("prywatnie"); a task or an event then starts private. */
  private: boolean;
  unsure: CaptureField[];
};

export type CapturePerson = { userId: string; name: string };

export type CaptureContext = {
  /** The household's day and wall-clock time (`todayInWarsaw`, `timeInWarsaw`). */
  today: string;
  now: string;
  /** Without a household there are only private tasks and events. */
  household: boolean;
  people: readonly CapturePerson[];
};

/** `ask`: the rules could not tell; the model may read it better. The proposals are still the best guess without it. */
export type CaptureReading = { proposals: Proposal[]; ask: boolean };

export const emptyProposal: Proposal = {
  kind: "task", text: "", day: null, time: null, endTime: null, repeat: null, personId: null, amount: null, category: null,
  quantity: null, unit: null, packageQuantity: null, packageUnit: null, location: null, expiresOn: null, private: false, unsure: [],
};

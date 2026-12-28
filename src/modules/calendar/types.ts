import type { IngredientUnit } from "../kitchen/vocabulary";
import type { MealSlot } from "../meal-plan/vocabulary";
export const calendarKinds = ["event", "task", "bill", "meal", "expiry", "expenses"] as const;
export type CalendarKind = (typeof calendarKinds)[number];
export const calendarEventVisibilities = ["shared", "private"] as const;
/** Events: `occurrence` is the rule date of a repeating event's occurrence (null for a single event). */
type Base = { id: string; date: string; time: string | null; title: string; href: string; private: boolean };
export type CalendarItem =
  | (Base & {
    kind: "task"; done: boolean; shared: boolean; assigneeName: string | null; repeats: boolean;
    /** A coming day of a repeating task, not a task yet; `id` and `href` are the open occurrence's. */
    forecast: boolean;
  })
  /** A term of a recurring bill; `amountMinor` is what was paid or, until then, what is expected. */
  | (Base & { kind: "bill"; amountMinor: string; estimated: boolean; paid: boolean })
  | (Base & { kind: "meal"; slot: MealSlot; recipeId: string | null; servings: number })
  | (Base & { kind: "expiry"; quantity: number; unit: IngredientUnit | null })
  | (Base & { kind: "expenses"; totalMinor: string; count: number })
  | (Base & { kind: "event"; endTime: string | null; location: string | null; occurrence: string | null });

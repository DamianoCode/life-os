import { DrizzleQueryError } from "drizzle-orm";
import { DatabaseError } from "pg";
import { photoLimits } from "../modules/kitchen/photo/limits";

/** SQLSTATE of `enforce_row_limit` (migration 0038). */
const rowLimitCode = "LFL01";

const forgetting = "Usuń niepotrzebne i spróbuj ponownie.";
/** For tables of one-time keys, which nobody sees or can clean up by hand. */
const keys = "Zapisano już tak dużo zmian, że następnych nie da się przyjąć. Skontaktuj się z administratorem aplikacji.";

/**
 * How many rows one household, list or person may have, and what to tell whoever reaches it. The database counts and
 * refuses (triggers `row_limit`), whichever screen or import the rows come from. Apart from recipes these are far above
 * what a home writes in many years: they stop a script, not a person. A new table one person can fill needs a limit too.
 * Photos are limited by their size in bytes instead, whatever their number.
 */
export const rowLimits: Readonly<Record<string, { max: number; message: string }>> = {
  recipes: { max: 3_000, message: `Gospodarstwo może mieć najwyżej 3000 przepisów. ${forgetting}` },
  recipe_photos: { max: photoLimits.householdBytes, message: `Zdjęcia przepisów zajmują już ${photoLimits.householdBytes / 1024 / 1024} MB, najwięcej, ile może mieć gospodarstwo. Usuń niepotrzebne zdjęcia i spróbuj ponownie.` },
  tasks: { max: 50_000, message: `Na liście jest już 50 000 zadań, razem z ukończonymi. ${forgetting}` },
  task_series: { max: 10_000, message: `Na liście jest już 10 000 powtarzanych zadań, razem z zakończonymi. ${forgetting}` },
  calendar_events: { max: 20_000, message: `Masz już 20 000 wydarzeń w kalendarzu. ${forgetting}` },
  calendar_event_exceptions: { max: 20_000, message: "W powtarzanych wydarzeniach jest już 20 000 zmienionych terminów. Usuń stare wydarzenia i spróbuj ponownie." },
  shopping_list_items: { max: 20_000, message: "Na liście zakupów jest już 20 000 pozycji. Wyczyść kupione i spróbuj ponownie." },
  shopping_list_changes: { max: 100_000, message: keys },
  pantry_items: { max: 20_000, message: `W zapasach jest już 20 000 pozycji, razem ze zużytymi. ${forgetting}` },
  pantry_operations: { max: 50_000, message: keys },
  meal_plan_entries: { max: 50_000, message: `W jadłospisie jest już 50 000 dań. ${forgetting}` },
  meal_plan_imports: { max: 50_000, message: keys },
  cooked_meals: { max: 50_000, message: "Zapisano już 50 000 ugotowanych dań. Więcej się nie zmieści. Skontaktuj się z administratorem aplikacji." },
  cooked_meal_items: { max: 500_000, message: "W historii gotowania jest już 500 000 składników. Więcej się nie zmieści. Skontaktuj się z administratorem aplikacji." },
  journal_entries: { max: 100_000, message: "W budżecie jest już 100 000 wydatków, wpłat i korekt. Więcej się nie zmieści. Skontaktuj się z administratorem aplikacji." },
  savings_goals: { max: 300, message: "Gospodarstwo może mieć najwyżej 300 celów oszczędzania. Użyj jednego z istniejących." },
  savings_goal_events: { max: 50_000, message: "W historii celów jest już 50 000 wpisów. Więcej się nie zmieści. Skontaktuj się z administratorem aplikacji." },
  recurring_bills: { max: 300, message: "Gospodarstwo może mieć najwyżej 300 stałych opłat, razem z zakończonymi. Zmień jedną z istniejących." },
  price_entries: { max: 100_000, message: "W historii cen jest już 100 000 wpisów. Usuń niepotrzebne ceny albo zapisz wydatek bez cen." },
  price_products: { max: 20_000, message: "W historii cen jest już 20 000 produktów. Połącz te same produkty i spróbuj ponownie." },
  capture_keys: { max: 50_000, message: keys },
  week_review_rejections: { max: 2_000, message: "W tym przeglądzie odrzucono już 2000 dań. Wybierz danie w Jadłospisie." },
};

/** Nothing was saved, because it would not fit. `message` is ready to show. */
export class RowLimitError extends Error {
  constructor(readonly table: string) {
    super(rowLimits[table]?.message ?? "Zapisano już tyle, że więcej się nie zmieści.");
    this.name = "RowLimitError";
  }
}

/** For a service that answers with a word: `.catch(rowLimitReached)`, then `instanceof RowLimitError` next to the words. */
export function rowLimitReached(error: unknown): RowLimitError {
  if (error instanceof RowLimitError) return error;
  throw error;
}

/** The database's refusal as a `RowLimitError`; any other error as it was. */
export function namedRowLimit(error: unknown): unknown {
  const cause = error instanceof DrizzleQueryError ? error.cause : error;
  return cause instanceof DatabaseError && cause.code === rowLimitCode ? new RowLimitError(cause.table ?? "") : error;
}

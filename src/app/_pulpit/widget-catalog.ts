/**
 * Pulpit widget catalog: what can be shown, in which default order, and how a saved list is read back.
 * Pure data, so it is safe to import from tests and (later) from the settings form and its zod schema.
 */

export const pulpitWidgetIds = [
  "month", "bills", "pool", "goals", "categories-near-limit", "trend", "plan-balance", "upcoming-tasks", "shopping-list",
  "pantry-expiring", "meal-plan-today", "calendar-week",
] as const;
export type PulpitWidgetId = (typeof pulpitWidgetIds)[number];

export type PulpitWidgetInfo = {
  id: PulpitWidgetId;
  label: string;
  description: string;
  /** Budget, shopping, pantry and meal-plan widgets need a household (tasks and the calendar also show private items); without one the Pulpit shows a single "Utwórz gospodarstwo" note instead. */
  requiresHousehold: boolean;
  defaultOn: boolean;
  /** Default position; a saved list keeps its own order. */
  order: number;
};

export const pulpitWidgetCatalog: readonly PulpitWidgetInfo[] = [
  { id: "month", label: "Miesiąc", description: "Pozostały limit miesiąca i środki dostępne we wspólnej puli.", requiresHousehold: true, defaultOn: true, order: 10 },
  { id: "bills", label: "Stałe opłaty", description: "Ile zostało do zapłaty w tym miesiącu, zaległe rachunki i te na najbliższe dwa tygodnie.", requiresHousehold: true, defaultOn: true, order: 15 },
  { id: "pool", label: "Wspólna pula", description: "Środki na zakupy, saldo puli i wpłaty w miesiącu.", requiresHousehold: true, defaultOn: false, order: 20 },
  { id: "categories-near-limit", label: "Wykorzystanie limitów", description: "Do trzech kategorii według wykorzystanej części limitu.", requiresHousehold: true, defaultOn: false, order: 30 },
  { id: "goals", label: "Cele", description: "Postęp celów oszczędzania.", requiresHousehold: true, defaultOn: false, order: 40 },
  { id: "shopping-list", label: "Lista zakupów", description: "Co zostało do kupienia, w kolejności działów, i szybkie dopisanie pozycji.", requiresHousehold: true, defaultOn: true, order: 45 },
  { id: "pantry-expiring", label: "Zapasy: termin się kończy", description: "Produkty w domu po terminie albo z terminem w ciągu tygodnia, najbliższe pierwsze.", requiresHousehold: true, defaultOn: false, order: 47 },
  { id: "meal-plan-today", label: "Dziś w jadłospisie", description: "Dzisiejsze posiłki z planu tygodnia, z linkami do przepisów.", requiresHousehold: true, defaultOn: false, order: 48 },
  { id: "calendar-week", label: "Najbliższe 7 dni", description: "Wydarzenia, zadania i terminy z kalendarza na dziś i sześć kolejnych dni.", requiresHousehold: false, defaultOn: false, order: 49 },
  { id: "upcoming-tasks", label: "Najbliższe zadania", description: "Zadania na jutro i na resztę tygodnia.", requiresHousehold: false, defaultOn: false, order: 50 },
  { id: "trend", label: "Trend wydatków", description: "Wydatki netto z ostatnich sześciu miesięcy.", requiresHousehold: true, defaultOn: false, order: 60 },
  { id: "plan-balance", label: "Saldo planu", description: "Czy wpłaty pokrywają limity i cele miesiąca.", requiresHousehold: true, defaultOn: false, order: 70 },
];

export const defaultWidgetIds: readonly PulpitWidgetId[] = [...pulpitWidgetCatalog]
  .filter(({ defaultOn }) => defaultOn)
  .sort((a, b) => a.order - b.order)
  .map(({ id }) => id);

const known = new Set<string>(pulpitWidgetIds);

export function isPulpitWidgetId(value: unknown): value is PulpitWidgetId {
  return typeof value === "string" && known.has(value);
}

/**
 * The widget list to show for a saved setting of unknown shape.
 * Keeps the saved order, drops unknown ids and duplicates. Anything that is not a list, or a list with
 * entries but none recognised (e.g. after widgets were renamed), falls back to the defaults.
 * An empty list is a deliberate choice ("no widgets") and stays empty.
 */
export function resolveWidgets(savedIds: unknown): PulpitWidgetId[] {
  if (!Array.isArray(savedIds)) return [...defaultWidgetIds];
  const ids = [...new Set(savedIds.filter(isPulpitWidgetId))];
  return ids.length === 0 && savedIds.length > 0 ? [...defaultWidgetIds] : ids;
}

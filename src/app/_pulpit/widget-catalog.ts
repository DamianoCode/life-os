/**
 * Pulpit widget catalog: what can be shown, in which default order and in which sizes.
 * Pure data, so it is safe to import from tests, the editor in the browser and the zod schema.
 */
import type { CardSize } from "../../modules/pulpit/grid";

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
  /** Default position; a saved layout keeps its own order. */
  order: number;
  /** In grid columns (of 12) and rows (3rem with the gap). Every card must allow 4 to 6 columns by 7 rows: see arrange.ts. */
  size: CardSize;
};

const size = (w: number, h: number, [minW, maxW]: [number, number], [minH, maxH]: [number, number], stiff = false): CardSize =>
  ({ w, h, minW, maxW, minH, maxH, stiff });

export const pulpitWidgetCatalog: readonly PulpitWidgetInfo[] = [
  { id: "month", label: "Miesiąc", description: "Pozostały limit miesiąca i środki dostępne we wspólnej puli.", requiresHousehold: true, defaultOn: true, order: 10,
    size: size(4, 4, [4, 8], [4, 7]) },
  { id: "bills", label: "Stałe opłaty", description: "Ile zostało do zapłaty w tym miesiącu, zaległe rachunki i te na najbliższe dwa tygodnie.", requiresHousehold: true, defaultOn: true, order: 15,
    size: size(4, 7, [4, 8], [7, 14]) },
  { id: "pool", label: "Wspólna pula", description: "Środki na zakupy, saldo puli i wpłaty w miesiącu.", requiresHousehold: true, defaultOn: false, order: 20,
    size: size(4, 5, [4, 8], [5, 7], true) },
  { id: "categories-near-limit", label: "Wykorzystanie limitów", description: "Do trzech kategorii według wykorzystanej części limitu.", requiresHousehold: true, defaultOn: false, order: 30,
    size: size(4, 6, [4, 8], [6, 12]) },
  { id: "goals", label: "Cele", description: "Postęp celów oszczędzania.", requiresHousehold: true, defaultOn: false, order: 40,
    size: size(4, 5, [4, 8], [5, 8], true) },
  { id: "shopping-list", label: "Lista zakupów", description: "Co zostało do kupienia, w kolejności działów, i szybkie dopisanie pozycji.", requiresHousehold: true, defaultOn: true, order: 45,
    size: size(4, 8, [4, 8], [6, 14]) },
  { id: "pantry-expiring", label: "Zapasy: termin się kończy", description: "Produkty w domu po terminie albo z terminem w ciągu tygodnia, najbliższe pierwsze.", requiresHousehold: true, defaultOn: false, order: 47,
    size: size(4, 6, [4, 8], [5, 12]) },
  { id: "meal-plan-today", label: "Dziś w jadłospisie", description: "Dzisiejsze posiłki z planu tygodnia, z linkami do przepisów.", requiresHousehold: true, defaultOn: false, order: 48,
    size: size(4, 6, [4, 8], [5, 10]) },
  { id: "calendar-week", label: "Najbliższe 7 dni", description: "Wydarzenia, zadania i terminy z kalendarza na dziś i sześć kolejnych dni.", requiresHousehold: false, defaultOn: false, order: 49,
    size: size(4, 8, [4, 12], [6, 16]) },
  { id: "upcoming-tasks", label: "Najbliższe zadania", description: "Zadania na jutro i na resztę tygodnia.", requiresHousehold: false, defaultOn: false, order: 50,
    size: size(4, 7, [4, 12], [6, 14]) },
  { id: "trend", label: "Trend wydatków", description: "Wydatki netto z ostatnich sześciu miesięcy.", requiresHousehold: true, defaultOn: false, order: 60,
    size: size(4, 4, [4, 12], [4, 8]) },
  { id: "plan-balance", label: "Saldo planu", description: "Czy wpłaty pokrywają limity i cele miesiąca.", requiresHousehold: true, defaultOn: false, order: 70,
    size: size(4, 3, [4, 6], [3, 7], true) },
];

export const defaultWidgetIds: readonly PulpitWidgetId[] = [...pulpitWidgetCatalog]
  .filter(({ defaultOn }) => defaultOn)
  .sort((a, b) => a.order - b.order)
  .map(({ id }) => id);

/** "Na dziś": a card like the others, except that it cannot be hidden. */
export const agendaCardId = "today";
export type PulpitCardId = PulpitWidgetId | typeof agendaCardId;
export const pulpitCardIds = [agendaCardId, ...pulpitWidgetIds] as const;

const cardInfo = new Map<PulpitCardId, { label: string; size: CardSize }>([
  [agendaCardId, { label: "Na dziś", size: size(8, 7, [4, 12], [5, 16], true) }],
  ...pulpitWidgetCatalog.map((info): [PulpitCardId, PulpitWidgetInfo] => [info.id, info]),
]);
export const cardLabel = (id: PulpitCardId) => cardInfo.get(id)!.label;
export const cardSize = (id: PulpitCardId) => cardInfo.get(id)!.size;

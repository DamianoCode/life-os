/**
 * The Pulpit's own rules on top of the grid: which cards there are, how a saved layout is read and how one list of cards
 * serves every screen.
 *
 * The places (`x`, `y`, `w`, `h`) are the wide screen. The order of the list is the order on a phone, and what the two
 * columns of a tablet are made from. As long as nobody changes that order by hand, it follows the places.
 */
import {
  agendaCardId, cardSize, defaultWidgetIds, pulpitCardIds, pulpitWidgetIds, type PulpitCardId, type PulpitWidgetId,
} from "../../app/_pulpit/widget-catalog";
import { arrange } from "./arrange";
import { addCard, clampSize, gridColumns, readingOrder, removeCard, settle, type CardSize, type Placed } from "./grid";

export type PulpitLayout = Placed<PulpitCardId>[];

const isCardId = (value: unknown): value is PulpitCardId => (pulpitCardIds as readonly unknown[]).includes(value);
const isWidgetId = (id: PulpitCardId): id is PulpitWidgetId => id !== agendaCardId;
const idsOf = (layout: PulpitLayout) => layout.map(({ id }) => id);
const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((id, index) => id === b[index]);

/** A full rectangle of these cards in this order. */
export const automaticLayout = (ids: readonly PulpitCardId[]): PulpitLayout => arrange(ids, cardSize, gridColumns);

export const defaultLayout = (): PulpitLayout => automaticLayout([agendaCardId, ...defaultWidgetIds]);

export function sameLayout(a: PulpitLayout, b: PulpitLayout) {
  return sameList(idsOf(a), idsOf(b)) && a.every((card, index) => {
    const other = b[index];
    return card.x === other.x && card.y === other.y && card.w === other.w && card.h === other.h;
  });
}

/** Nobody has moved or resized anything, so the layout may be arranged anew when its cards change. */
export const isAutomatic = (layout: PulpitLayout) => sameLayout(layout, automaticLayout(idsOf(layout)));

/** After a change on the wide screen: the list follows the places, unless it was put in its own order on a phone. */
export function followPlaces(before: PulpitLayout, after: PulpitLayout): PulpitLayout {
  const follows = sameList(idsOf(before), idsOf(readingOrder(before))) || isAutomatic(before);
  return follows ? readingOrder(after) : after;
}

export function showCard(layout: PulpitLayout, id: PulpitCardId): PulpitLayout {
  if (layout.some((card) => card.id === id)) return layout;
  if (isAutomatic(layout)) return automaticLayout([...idsOf(layout), id]);
  return followPlaces(layout, addCard(layout, id, cardSize(id)));
}

export function hideCard(layout: PulpitLayout, id: PulpitCardId): PulpitLayout {
  if (!isWidgetId(id)) return layout;
  if (isAutomatic(layout)) return automaticLayout(idsOf(layout).filter((other) => other !== id));
  return followPlaces(layout, removeCard(layout, id));
}

/** Exactly these widgets, the ones already shown where they are. */
export function chooseCards(layout: PulpitLayout, ids: readonly PulpitWidgetId[]): PulpitLayout {
  const kept = idsOf(layout).filter((id) => isWidgetId(id) && !ids.includes(id)).reduce(hideCard, layout);
  return ids.reduce<PulpitLayout>(showCard, kept);
}

/** Moves a card within the list, for phones and tablets. An arrangement made by hand on a wide screen stays. */
export function reorderCard(layout: PulpitLayout, id: PulpitCardId, to: number): PulpitLayout {
  const card = layout.find((item) => item.id === id);
  if (!card) return layout;
  const next = layout.filter((item) => item !== card);
  next.splice(Math.max(0, to), 0, card);
  return isAutomatic(layout) ? automaticLayout(idsOf(next)) : next;
}

/** Two columns made from the list, as close to the chosen heights as a full rectangle allows. */
export function tabletLayout(layout: PulpitLayout): PulpitLayout {
  const byId = new Map(layout.map((card) => [card.id, card]));
  const sizeOf = (id: PulpitCardId): CardSize => {
    const { w, h } = byId.get(id)!;
    return { ...cardSize(id), w: w >= 8 ? 2 : 1, minW: 1, maxW: 2, h };
  };
  return arrange(idsOf(layout), sizeOf, 2);
}

const isPlace = (value: unknown): value is Placed => typeof value === "object" && value !== null
  && ["x", "y", "w", "h"].every((key) => Number.isInteger((value as Record<string, unknown>)[key]));

/**
 * The layout to show for a saved setting of unknown shape. Never fails: whatever is unknown is dropped, sizes that a card
 * no longer has are corrected, and the rest is settled.
 *
 * Before places could be chosen the setting was a list of names. It becomes the automatic layout in that order, with "Na
 * dziś" first, where it used to stand; an empty list meant "no widgets". Anything unreadable falls back to the defaults.
 */
export function resolveLayout(saved: unknown): PulpitLayout {
  if (!Array.isArray(saved)) return defaultLayout();
  const placed = new Map<PulpitCardId, PulpitLayout[number]>();
  for (const card of saved) {
    if (!isPlace(card) || !isCardId(card.id) || placed.has(card.id)) continue;
    const { w, h } = clampSize(card, cardSize(card.id));
    placed.set(card.id, { id: card.id, x: Math.min(Math.max(0, card.x), gridColumns - w), y: Math.max(0, card.y), w, h });
  }
  if (placed.size > 0) {
    const layout = settle([...placed.values()]);
    return placed.has(agendaCardId) ? layout : showCard(layout, agendaCardId);
  }
  const names = [...new Set(saved.filter((id): id is PulpitWidgetId => (pulpitWidgetIds as readonly unknown[]).includes(id)))];
  return names.length === 0 && saved.length > 0 ? defaultLayout() : automaticLayout([agendaCardId, ...names]);
}

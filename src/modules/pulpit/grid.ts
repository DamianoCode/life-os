/**
 * The Pulpit's grid: where cards stand and what happens when one is moved, resized, added or taken away.
 * Pure geometry, no React and no card names. A layout is always settled: every card rests on the top edge or on another
 * card, so moving one never leaves a gap above anything.
 */

export const gridColumns = 12;

export type Size = { w: number; h: number };
export type Place = Size & { x: number; y: number };
export type Placed<Id extends string = string> = Place & { id: Id };
/** The sizes a card looks good in, and the one it starts with. `stiff`: its content does not grow with it. */
export type CardSize = Size & { minW: number; maxW: number; minH: number; maxH: number; stiff?: boolean };
export type SizeOf<Id extends string> = (id: Id) => CardSize;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const beside = (a: Place, b: Place) => a.x < b.x + b.w && b.x < a.x + a.w;

export const overlaps = (a: Place, b: Place) => beside(a, b) && a.y < b.y + b.h && b.y < a.y + a.h;

export function clampSize({ w, h }: Size, size: CardSize): Size {
  return { w: clamp(w, size.minW, size.maxW), h: clamp(h, size.minH, size.maxH) };
}

/** Rows from the top, left to right within a row. */
export const readingOrder = <T extends Place>(cards: readonly T[]): T[] => [...cards].sort((a, b) => a.y - b.y || a.x - b.x);

/** Drops the cards one after another, each as far up as those before it allow. */
function stack<T extends Place>(cards: readonly T[]): T[] {
  const done: T[] = [];
  for (const card of cards) {
    const y = done.reduce((low, other) => beside(card, other) ? Math.max(low, other.y + other.h) : low, 0);
    done.push({ ...card, y });
  }
  return done;
}

/** The new places in the order the cards came in: the order of the list means something of its own (see cards.ts). */
function inOrderOf<Id extends string>(order: readonly { id: Id }[], placed: readonly Placed<Id>[]): Placed<Id>[] {
  const byId = new Map(placed.map((card) => [card.id, card]));
  return order.map(({ id }) => byId.get(id)!);
}

/** Closes gaps above cards and pulls overlapping ones apart. A settled layout stays as it is. */
export function settle<Id extends string>(cards: readonly Placed<Id>[]): Placed<Id>[] {
  return inOrderOf(cards, stack(readingOrder(cards)));
}

/** Puts `card` among the others, before the first one in its way that `yields` to it. */
function insert<Id extends string>(cards: readonly Placed<Id>[], card: Placed<Id>, yields: (other: Placed<Id>) => boolean) {
  const others = stack(readingOrder(cards.filter(({ id }) => id !== card.id)));
  const at = others.findIndex((other) => beside(card, other) && yields(other));
  const queue = at < 0 ? [...others, card] : [...others.slice(0, at), card, ...others.slice(at)];
  return inOrderOf(cards, stack(queue));
}

/**
 * Moves a card to a cell. A card in the way makes room below once the moved one covers its upper half; otherwise the moved
 * one lands under it. So a card swaps with its neighbour after half of the neighbour's height, in both directions.
 */
export function moveCard<Id extends string>(cards: readonly Placed<Id>[], id: Id, to: { x: number; y: number }): Placed<Id>[] {
  const card = cards.find((item) => item.id === id);
  if (!card) return [...cards];
  const y = Math.max(0, to.y);
  return insert(cards, { ...card, x: clamp(to.x, 0, gridColumns - card.w), y }, (other) => y < other.y + other.h / 2);
}

/** Resizes a card from its lower right corner. Its place stays; whatever it now covers moves below it. */
export function resizeCard<Id extends string>(cards: readonly Placed<Id>[], id: Id, to: Size, size: CardSize): Placed<Id>[] {
  const card = cards.find((item) => item.id === id);
  if (!card) return [...cards];
  const { w, h } = clampSize({ w: Math.min(to.w, gridColumns - card.x), h: to.h }, size);
  const resized = { ...card, w, h };
  const queue = readingOrder(cards.filter((item) => item.id !== id));
  const at = queue.findIndex((other) => beside(resized, other) && other.y + other.h > card.y);
  return inOrderOf(cards, stack(at < 0 ? [...queue, resized] : [...queue.slice(0, at), resized, ...queue.slice(at)]));
}

export type Direction = "up" | "down" | "left" | "right";

/**
 * One step with the keyboard: to the next arrangement in that direction. Up and down skip the rows from which the card would
 * only fall back to where it stands. The same layout means there is nowhere further to go.
 */
export function stepCard<Id extends string>(cards: readonly Placed<Id>[], id: Id, direction: Direction): Placed<Id>[] {
  const card = cards.find((item) => item.id === id);
  if (!card) return [...cards];
  if (direction === "left" || direction === "right") {
    return moveCard(cards, id, { x: card.x + (direction === "left" ? -1 : 1), y: card.y });
  }
  const step = direction === "up" ? -1 : 1;
  const bottom = Math.max(...cards.map(({ y, h }) => y + h));
  for (let y = card.y + step; y >= 0 && y <= bottom; y += step) {
    const next = moveCard(cards, id, { x: card.x, y });
    if (next.find((item) => item.id === id)!.y !== card.y) return next;
  }
  return [...cards];
}

/** Adds a card at the first place, from the top and then from the left, where it fits without moving anything. */
export function addCard<Id extends string>(cards: readonly Placed<Id>[], id: Id, { w, h }: Size): Placed<Id>[] {
  if (cards.some((item) => item.id === id)) return [...cards];
  for (let y = 0; ; y++) {
    for (let x = 0; x + w <= gridColumns; x++) {
      const card = { id, x, y, w, h };
      if (!cards.some((other) => overlaps(card, other))) return settle([...cards, card]);
    }
  }
}

export function removeCard<Id extends string>(cards: readonly Placed<Id>[], id: Id): Placed<Id>[] {
  return settle(cards.filter((item) => item.id !== id));
}

import { gridColumns, type CardSize, type Placed, type SizeOf } from "./grid";

/**
 * The automatic layout. Cards keep their order and go into bands across the whole width. A band has up to four columns of
 * equal height, each a stack of one to three consecutive cards, so whatever the set is, the result is a full rectangle.
 * Of all such layouts the one closest to the cards' own sizes wins (dynamic programming over the order).
 *
 * It always exists when any card can stand alone in a row, or when all cards share a height and may take a third and a half
 * of the width: two or three neighbours then make a band. The catalog's test keeps the sizes that way.
 */

const maxStack = 3;
const maxColumns = 4;

/** How much a card minds being `w` × `h`. With few columns each is a large part of the width. */
function strain(size: CardSize, w: number, h: number, columns: number) {
  const wide = Math.abs(w - size.w);
  const tall = Math.abs(h - size.h);
  // Squares: two cards a little off look better than one far off. Too small costs more than too big, as content gets hidden.
  return (size.stiff ? 2 : 1) * (wide * wide * (gridColumns / columns) + tall * tall * (h < size.h ? 3 : 1));
}

type Column = { cost: number; heights: number[] };

export function arrange<Id extends string>(ids: readonly Id[], sizeOf: SizeOf<Id>, columns: number): Placed<Id>[] {
  const sizes = ids.map(sizeOf);

  /** The cheapest heights for the cards `from`…`to` (exclusive) in one column of `w` × `h`. */
  const known = new Map<number, Column | null>();
  function column(from: number, to: number, w: number, h: number): Column | null {
    // Plain numbers as keys: this is asked thousands of times. Widths are below 16, heights below 64, stacks below 4.
    const key = ((from * 4 + to - from) * 16 + w) * 64 + h;
    const seen = known.get(key);
    if (seen !== undefined) return seen;
    const size = sizes[from];
    let best: Column | null = null;
    if (w >= size.minW && w <= size.maxW) {
      if (to - from === 1) {
        if (h >= size.minH && h <= size.maxH) best = { cost: strain(size, w, h, columns), heights: [h] };
      } else {
        for (let own = size.minH; own <= Math.min(size.maxH, h - 1); own++) {
          const rest = column(from + 1, to, w, h - own);
          const cost = rest && rest.cost + strain(size, w, own, columns);
          if (rest && cost !== null && (!best || cost < best.cost)) best = { cost, heights: [own, ...rest.heights] };
        }
      }
    }
    known.set(key, best);
    return best;
  }

  const tallest = Math.max(0, ...sizes.map(({ maxH }) => maxH));
  type Band = { cost: number; end: number; h: number; columns: { from: number; w: number; heights: number[] }[] };
  /** The cheapest way to fill `width` columns of height `h` with the cards from `from` on, for each end. */
  const knownBands = new Map<number, Band[]>();
  function bands(from: number, h: number, width: number, left: number): Band[] {
    if (width === 0) return [{ cost: 0, end: from, h, columns: [] }];
    if (left === 0) return [];
    const key = ((from * 8 + left) * 16 + width) * 64 + h;
    const seen = knownBands.get(key);
    if (seen) return seen;
    const byEnd = new Map<number, Band>();
    for (let to = from + 1; to <= Math.min(ids.length, from + maxStack); to++) {
      for (let w = sizes[from].minW; w <= Math.min(width, sizes[from].maxW); w++) {
        const own = column(from, to, w, h);
        if (!own) continue;
        for (const rest of bands(to, h, width - w, left - 1)) {
          const cost = own.cost + rest.cost;
          if (cost < (byEnd.get(rest.end)?.cost ?? Infinity)) {
            byEnd.set(rest.end, { cost, end: rest.end, h, columns: [{ from, w, heights: own.heights }, ...rest.columns] });
          }
        }
      }
    }
    const found = [...byEnd.values()];
    knownBands.set(key, found);
    return found;
  }

  const best: ({ cost: number; band: Band | null } | null)[] = ids.map(() => null);
  best.push({ cost: 0, band: null });
  for (let from = ids.length - 1; from >= 0; from--) {
    for (let h = 1; h <= tallest; h++) {
      for (const band of bands(from, h, columns, maxColumns)) {
        const rest = best[band.end];
        if (rest && band.cost + rest.cost < (best[from]?.cost ?? Infinity)) best[from] = { cost: band.cost + rest.cost, band };
      }
    }
  }
  if (!best[0]) throw new RangeError("These cards do not fill a rectangle");

  const placed: Placed<Id>[] = [];
  let top = 0;
  for (let band = best[0].band; band; band = best[band.end]!.band) {
    let x = 0;
    for (const { from, w, heights } of band.columns) {
      let y = top;
      heights.forEach((h, index) => {
        placed.push({ id: ids[from + index], x, y, w, h });
        y += h;
      });
      x += w;
    }
    top += band.h;
  }
  return placed;
}

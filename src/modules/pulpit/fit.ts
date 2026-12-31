/**
 * How many rows of a list a card of a given size has room for. Counted from the sizes in the styles, so the server can say
 * it before any browser sees the page. An estimate on purpose a little careful: a card that is still too small scrolls.
 */
import type { Size } from "./grid";

/**
 * The narrowest board of each screen, in rem; the same numbers as in the container queries of globals.css. The wide screen
 * has three steps, because the wider a card, the fewer texts wrap. A phone is not here: cards there are as tall as their
 * content.
 */
const board = {
  tablet: { width: 40, columns: 2 }, wide: { width: 54, columns: 12 }, wider: { width: 62, columns: 12 }, widest: { width: 74, columns: 12 },
};
export type SizedScreen = keyof typeof board;
export type Screen = "phone" | SizedScreen;
export const sizedScreens = Object.keys(board) as SizedScreen[];
export const screens: readonly Screen[] = ["phone", ...sizedScreens];
const gap = 1;
const rowHeight = 2;
const padding = { block: 2.13, inline: 2.45 };

export function innerSize(screen: SizedScreen, { w, h }: Size) {
  const { width, columns } = board[screen];
  const column = (width - gap * (columns - 1)) / columns;
  return { width: w * column + (w - 1) * gap - padding.inline, height: h * rowHeight + (h - 1) * gap - padding.block };
}

export type FitRow = {
  /** Height with every text in one line. */
  rem: number;
  /** Height it has anyway, e.g. because of a button beside the texts. */
  min?: number;
  /** Texts that may wrap: how many characters, their size, and what stands beside them. */
  wraps?: { chars: number; font: number; beside: number }[];
};

/** Width of an average character, with some allowance for lines that break early. */
const charWidth = 0.52;
const lineHeight = 1.5;

export function rowHeightIn(width: number, { rem, min = 0, wraps = [] }: FitRow) {
  return Math.max(min, wraps.reduce((height, { chars, font, beside }) => {
    const lines = Math.ceil(chars * font * charWidth / Math.max(width - beside, font));
    return height + Math.max(0, lines - 1) * font * lineHeight;
  }, rem));
}

/** A card's heading with its link, which goes to a second line when both do not fit in one, and `more` rem under it. */
export const cardHeading = (title: string, link: string, more = 0): FitRow =>
  ({ rem: 2 + more, wraps: [{ chars: title.length + link.length * .875, font: 1, beside: .75 }] });

/** Height of "i jeszcze 4". */
const moreHeight = 1.47;

/**
 * How many of the first `rows` fit in `height`. `total` may be larger than the rows given; whenever something stays out,
 * the line saying so has to fit as well. At least one row is always shown.
 */
export function fitCount(rows: readonly number[], height: number, total = rows.length) {
  const all = rows.reduce((sum, row) => sum + row, 0);
  if (rows.length === total && all <= height) return total;
  let used = moreHeight;
  const count = rows.findIndex((row) => (used += row) > height);
  return Math.min(rows.length, Math.max(1, count < 0 ? rows.length : count));
}

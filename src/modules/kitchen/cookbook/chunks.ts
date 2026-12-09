/**
 * Splitting a book's pages into fragments for the model, and the text one fragment is sent as.
 * Pure and client-safe: the browser chunks (PR D), the server renders the fragment text.
 */
import { cookbookChunkMaxChars, cookbookChunkMaxPages, cookbookOverlapMaxChars } from "./limits";
import { pageHasText, type PdfPageText } from "./pdf-text";

export type CookbookPage = { page: number; text: string };
export type CookbookChunk = {
  /** The first entry of every fragment but the first is the end of the page before (the overlap). */
  pages: CookbookPage[];
  /** Pages whose text was longer than a chunk and was cut. */
  cutPages: number[];
};

/** Cuts to `max` UTF-16 units (the unit the server counts in) without splitting a surrogate pair. */
export function cutText(text: string, max: number): string {
  if (text.length <= max) return text;
  const end = /[\uD800-\uDBFF]/.test(text[max - 1]) ? max - 1 : max;
  return text.slice(0, end);
}

/** The end of a page, up to `max` characters, from the start of a line (or a word, in one long line). */
export function pageTail(text: string, max = cookbookOverlapMaxChars): string {
  if (text.length <= max) return text;
  const from = text.length - max;
  const line = text.indexOf("\n", from);
  if (line !== -1 && line < text.length - 1) return text.slice(line + 1);
  const word = text.indexOf(" ", from);
  const start = word !== -1 && word < text.length - 1 ? word + 1 : from;
  return text.slice(/[\uDC00-\uDFFF]/.test(text[start]) ? start + 1 : start);
}

const overlapOf = (page: CookbookPage, max: number): CookbookPage => ({ page: page.page, text: pageTail(page.text, max) });

/**
 * Fragments of up to `maxChars` characters and `maxPages` new pages, in page order. Pages without
 * text are left out. Each fragment after the first starts with the end of the page before (up to
 * `overlapChars`, from a line start), so a recipe that starts near the bottom of a page and goes
 * on over the page break is read whole from the next fragment; the overlap does not count towards
 * `maxChars`. A page longer than `maxChars` is cut and goes alone. A recipe that starts higher up
 * than the overlap, or spans three or more pages across a boundary, is read in parts: the model
 * marks the cut copy as incomplete, and `dedupeCookbookRecipes` keeps the complete one when both
 * are read.
 */
export function chunkCookbookPages(
  pages: readonly CookbookPage[],
  { maxChars = cookbookChunkMaxChars, maxPages = cookbookChunkMaxPages, overlapChars = cookbookOverlapMaxChars }:
    { maxChars?: number; maxPages?: number; overlapChars?: number } = {},
): CookbookChunk[] {
  const cut = new Set<number>();
  const usable = pages.filter(({ text }) => pageHasText(text)).map(({ page, text }) => {
    if (text.length > maxChars) cut.add(page);
    return { page, text: cutText(text, maxChars) };
  });
  const chunks: CookbookChunk[] = [];
  let overlap: CookbookPage | null = null;
  let index = 0;
  while (index < usable.length) {
    const fresh: CookbookPage[] = [];
    let chars = 0;
    while (index < usable.length && fresh.length < maxPages && (fresh.length === 0 || chars + usable[index].text.length <= maxChars)) {
      chars += usable[index].text.length;
      fresh.push(usable[index]);
      index += 1;
    }
    const chunkPages = overlap ? [overlap, ...fresh] : fresh;
    chunks.push({ pages: chunkPages, cutPages: fresh.filter(({ page }) => cut.has(page)).map(({ page }) => page) });
    overlap = overlapOf(fresh[fresh.length - 1], overlapChars);
  }
  return chunks;
}

/** A fragment of a single page is split only when each half keeps at least this many characters. */
export const cookbookMinSplitChars = 1_000;

/**
 * Two strictly smaller fragments in place of one, for when the model answers `input_too_long` or
 * `output_too_long`: the pages are split in half (the second half starts with the end of the first,
 * like every fragment), and a single page is split at a line break near its middle. `null` when
 * the fragment is too small to split; the import screen then skips it and tells the person which
 * pages to copy by hand.
 */
export function splitCookbookChunk(chunk: CookbookChunk, overlapChars = cookbookOverlapMaxChars): [CookbookChunk, CookbookChunk] | null {
  const cutOf = (pages: CookbookPage[]) => chunk.cutPages.filter((page) => pages.some((item) => item.page === page));
  const part = (pages: CookbookPage[]): CookbookChunk => ({ pages, cutPages: cutOf(pages) });
  const size = (pages: readonly CookbookPage[]) => pages.reduce((sum, { text }) => sum + text.length, 0);
  if (chunk.pages.length >= 2) {
    const middle = Math.ceil(chunk.pages.length / 2);
    const first = chunk.pages.slice(0, middle);
    const rest = chunk.pages.slice(middle);
    const withOverlap = [overlapOf(first[first.length - 1], overlapChars), ...rest];
    // A short first half is its own overlap: the second half would be the whole fragment again (and be split
    // forever). Each half must be strictly smaller than the fragment, so the second goes without the overlap.
    return [part(first), part(size(withOverlap) < size(chunk.pages) ? withOverlap : rest)];
  }
  const [only] = chunk.pages;
  if (!only || only.text.length < 2 * cookbookMinSplitChars) return null;
  const half = Math.floor(only.text.length / 2);
  const breaks = [only.text.lastIndexOf("\n", half), only.text.indexOf("\n", half)]
    .filter((at) => at >= cookbookMinSplitChars && at <= only.text.length - cookbookMinSplitChars);
  const at = breaks.sort((a, b) => Math.abs(a - half) - Math.abs(b - half))[0]
    ?? (/[\uD800-\uDBFF]/.test(only.text[half - 1]) ? half - 1 : half);
  const page = (text: string) => ({ page: only.page, text: text.trim() });
  return [part([page(only.text.slice(0, at))]), part([page(only.text.slice(at))])];
}

/** The marker line before each page's text; the prompt tells the model to read page numbers from it. */
export const pageMarker = (page: number) => `[[strona ${page}]]`;

/** The text of one fragment as the model gets it: every page after its marker. */
export function fragmentText(pages: readonly CookbookPage[]): string {
  return pages.map(({ page, text }) => `${pageMarker(page)}\n${text}`).join("\n\n");
}

/**
 * The page to save with a recipe: the book's printed number when the PDF labels the page with one
 * (`printed: true`), otherwise the page of the file (`printed: false`: show it as "s. N pliku").
 */
export function sourcePageInfo(page: number, pages: readonly Pick<PdfPageText, "page" | "printedPage">[]): { page: number; printed: boolean } {
  const printed = pages.find((item) => item.page === page)?.printedPage ?? null;
  return printed === null ? { page, printed: false } : { page: printed, printed: true };
}

/** `sourcePageInfo(...).page`. */
export const sourcePageFor = (page: number, pages: readonly Pick<PdfPageText, "page" | "printedPage">[]) => sourcePageInfo(page, pages).page;

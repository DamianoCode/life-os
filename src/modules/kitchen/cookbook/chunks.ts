/**
 * Splitting a book's pages into fragments for the model, and the text one fragment is sent as.
 * Pure and client-safe: the browser chunks (PR D), the server renders the fragment text.
 */
import { cookbookChunkMaxChars, cookbookChunkMaxPages } from "./limits";
import { pdfTextMinCharsPerPage, type PdfPageText } from "./pdf-text";

export type CookbookPage = { page: number; text: string };
export type CookbookChunk = {
  pages: CookbookPage[];
  /** Pages whose text was longer than a chunk and was cut. */
  cutPages: number[];
};

const hasText = (text: string) => text.replace(/\s/g, "").length >= pdfTextMinCharsPerPage;

/** Cuts to `max` UTF-16 units (the unit the server counts in) without splitting a surrogate pair. */
export function cutText(text: string, max: number): string {
  if (text.length <= max) return text;
  const end = /[\uD800-\uDBFF]/.test(text[max - 1]) ? max - 1 : max;
  return text.slice(0, end);
}

/**
 * Fragments of about `maxChars` characters or `maxPages` pages, in page order. Pages without text
 * are left out. Each fragment after the first starts with the last page of the one before (one
 * page of overlap), so a recipe that starts on the last page of a fragment is read whole from the
 * next one; the overlap page does not count towards `maxChars`. A page longer than `maxChars` is
 * cut and goes alone (plus its overlap page). A recipe that spans three or more pages across a
 * boundary is still read only in parts: the overlap is one page.
 */
export function chunkCookbookPages(
  pages: readonly CookbookPage[],
  { maxChars = cookbookChunkMaxChars, maxPages = cookbookChunkMaxPages }: { maxChars?: number; maxPages?: number } = {},
): CookbookChunk[] {
  const cut = new Set<number>();
  const usable = pages.filter(({ text }) => hasText(text)).map(({ page, text }) => {
    if (text.length > maxChars) cut.add(page);
    return { page, text: cutText(text, maxChars) };
  });
  const chunks: CookbookChunk[] = [];
  let overlap: CookbookPage | null = null;
  let index = 0;
  while (index < usable.length) {
    const fresh: CookbookPage[] = [];
    let chars = 0;
    const room = Math.max(1, maxPages - (overlap ? 1 : 0));
    while (index < usable.length && fresh.length < room && (fresh.length === 0 || chars + usable[index].text.length <= maxChars)) {
      chars += usable[index].text.length;
      fresh.push(usable[index]);
      index += 1;
    }
    const chunkPages = overlap ? [overlap, ...fresh] : fresh;
    chunks.push({ pages: chunkPages, cutPages: chunkPages.filter(({ page }) => cut.has(page)).map(({ page }) => page) });
    overlap = fresh[fresh.length - 1];
  }
  return chunks;
}

/** The marker line before each page's text; the prompt tells the model to read page numbers from it. */
export const pageMarker = (page: number) => `[[strona ${page}]]`;

/** The text of one fragment as the model gets it: every page after its marker. */
export function fragmentText(pages: readonly CookbookPage[]): string {
  return pages.map(({ page, text }) => `${pageMarker(page)}\n${text}`).join("\n\n");
}

/** The page to save with a recipe: the book's printed number when the PDF has it, otherwise the PDF page. */
export function sourcePageFor(page: number, pages: readonly Pick<PdfPageText, "page" | "printedPage">[]): number {
  return pages.find((item) => item.page === page)?.printedPage ?? page;
}

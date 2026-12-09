/**
 * Text of a PDF cookbook, page by page, with PDF.js (`pdfjs-dist`). The same code runs in the browser
 * (PR D: the file never leaves the device, only its text) and in Node (tests, `cookbook:try`); each
 * side loads PDF.js its own way (`pdf-browser.ts`, `pdf-node.ts`) and passes it in. PDF.js itself is
 * imported here only as a type, so a page that uses these helpers does not carry the library.
 */
import type { getDocument as GetDocument } from "pdfjs-dist";
import { recipeSourceBookMaxLength } from "../validation";
import { cookbookMaxPage } from "./limits";

export type PdfjsModule = { getDocument: typeof GetDocument };

export type PdfPageText = {
  /** Page of the PDF file, from 1 (what a PDF viewer calls "page N of M"). */
  page: number;
  /** The book's own page number when the PDF labels this page with a plain number, otherwise `null`. */
  printedPage: number | null;
  text: string;
};

export type PdfText = {
  pages: PdfPageText[];
  /** From the document's metadata, when it looks like a title. */
  title?: string;
  /** Practically no text layer (`isTextless`): a scan, which the import does not read (no OCR). */
  textless: boolean;
  /** Pages without text (photos, blank pages); the import skips them. */
  pagesWithoutText: number;
  /**
   * Whether `printedPage` is known for the pages: `false` when the PDF has no numeric page labels,
   * and the page to save is then the page of the file ("s. 12 pliku"), not the book's own number.
   */
  printedPageNumbers: boolean;
};

export type PdfTextErrorCode = "invalid" | "encrypted";

export const pdfTextErrorMessages: Record<PdfTextErrorCode, string> = {
  invalid: "Nie udało się otworzyć tego pliku PDF.",
  encrypted: "Ten PDF jest chroniony hasłem. Zapisz go bez hasła i spróbuj ponownie.",
};

/** Shown when `textless`: the import reads only PDFs with text, not scans. */
export const pdfTextlessMessage = "Ten PDF to skan bez warstwy tekstu. Import czyta tylko pliki PDF z tekstem (np. e-booki).";

export class PdfTextError extends Error {
  constructor(readonly code: PdfTextErrorCode) {
    super(pdfTextErrorMessages[code]);
    this.name = "PdfTextError";
  }
}

/** A page with fewer letters than this has no text (a photo with a page number, a blank page). */
export const pdfTextMinLettersPerPage = 3;
/** A file with fewer letters than this in all its pages is a scan. */
export const pdfTextMinLetters = 40;

/** Control and format characters except line breaks, and lone surrogates; Postgres and JSON reject some of them. */
export function cleanPdfText(text: string): string {
  return text.normalize("NFC")
    .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "")
    .replace(/[\p{Cc}\p{Cf}]/gu, (character) => (character === "\n" ? "\n" : character === "\t" ? " " : ""))
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

type TextPiece = { str: string; hasEOL: boolean; transform: number[]; height: number; width?: number };
type Placed = { text: string; x: number; end: number; y: number; height: number };
type Segment = { text: string; x: number; end: number };
type Line = { y: number; height: number; segments: Segment[] };

const isTextPiece = (item: unknown): item is TextPiece =>
  typeof item === "object" && item !== null && "str" in item && typeof item.str === "string";

/** Text in content-stream order, for items without a position. */
function streamOrder(items: readonly TextPiece[]): string {
  let text = "";
  let lastY: number | null = null;
  for (const item of items) {
    const y = item.transform?.[5];
    const height = Math.max(Math.abs(item.height) || 0, 1);
    if (lastY !== null && typeof y === "number" && Math.abs(y - lastY) > height / 2 && item.str && !text.endsWith("\n")) text += "\n";
    text += item.str;
    if (item.hasEOL) text += "\n";
    if (typeof y === "number" && item.str) lastY = y;
  }
  return text;
}

function place(item: TextPiece): Placed | null {
  const [x, y] = [item.transform?.[4], item.transform?.[5]];
  if (typeof x !== "number" || typeof y !== "number" || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  const height = Math.max(Math.abs(item.height) || 0, 1);
  const width = typeof item.width === "number" && item.width > 0 ? item.width : item.str.length * height * 0.5;
  return { text: item.str, x, end: x + width, y, height };
}

/** Items on one baseline, left to right, cut into segments at gaps wider than two letter heights. */
function toLines(placed: Placed[]): Line[] {
  const sorted = [...placed].sort((a, b) => b.y - a.y || a.x - b.x);
  const rows: Placed[][] = [];
  for (const item of sorted) {
    const row = rows[rows.length - 1];
    if (row && Math.abs(row[0].y - item.y) <= Math.max(row[0].height, item.height) / 2) row.push(item);
    else rows.push([item]);
  }
  return rows.map((row) => {
    row.sort((a, b) => a.x - b.x);
    const height = Math.max(...row.map((item) => item.height));
    const segments: Segment[] = [];
    for (const item of row) {
      const last = segments[segments.length - 1];
      const gap = last ? item.x - last.end : Infinity;
      if (!last || gap > 2 * height) {
        segments.push({ text: item.text, x: item.x, end: item.end });
        continue;
      }
      const space = gap > 0.15 * height && !/\s$/.test(last.text) && !/^\s/.test(item.text);
      last.text += (space ? " " : "") + item.text;
      last.end = Math.max(last.end, item.end);
    }
    return { y: row[0].y, height, segments: segments.filter(({ text }) => text.trim()) };
  }).filter(({ segments }) => segments.length > 0);
}

/**
 * The gutter between two columns: an x that falls into the gap between segments on at least three
 * lines and is crossed by no more lines (full-width headings) than it separates. `null` for one column.
 */
function findGutter(lines: readonly Line[]): number | null {
  let best: { x: number; support: number } | null = null;
  const gaps = lines.flatMap(({ segments }) => segments.slice(1).map((segment, index) => (segments[index].end + segment.x) / 2));
  for (const x of gaps) {
    let support = 0;
    let crossing = 0;
    for (const { segments } of lines) {
      if (segments.some((segment) => segment.x < x && segment.end > x)) crossing += 1;
      else if (segments.some((segment) => segment.end <= x) && segments.some((segment) => segment.x >= x)) support += 1;
    }
    if (support >= 3 && crossing <= support && (!best || support > best.support)) best = { x, support };
  }
  return best?.x ?? null;
}

const lineText = (segments: readonly Segment[]) => segments.map(({ text }) => text.trim()).join(" ");

/** Lines with an empty line before a paragraph (a gap of more than ~1.8 line heights). */
function joinLines(lines: readonly Line[]): string {
  return lines.map((line, index) => {
    const previous = lines[index - 1];
    const paragraph = previous && previous.y - line.y > 1.8 * Math.max(previous.height, line.height);
    return `${paragraph ? "\n" : ""}${lineText(line.segments)}`;
  }).join("\n");
}

/**
 * Joins PDF.js text items into lines by position, not by the order of the content stream: items on
 * one baseline make a line, read left to right. A page in two columns (a gap that runs down the
 * page) is read column by column, the left one first; a line across the gutter (a heading) ends
 * the columns above it. Items without a position fall back to stream order.
 */
export function joinTextItems(items: readonly unknown[]): string {
  const pieces = items.filter(isTextPiece);
  const placed = pieces.filter(({ str }) => str.trim()).map(place);
  if (placed.some((item) => item === null)) return cleanPdfText(streamOrder(pieces));
  const lines = toLines(placed as Placed[]);
  const gutter = findGutter(lines);
  if (gutter === null) return cleanPdfText(joinLines(lines));

  const blocks: string[] = [];
  let left: Line[] = [];
  let right: Line[] = [];
  const flush = () => {
    for (const column of [left, right]) if (column.length > 0) blocks.push(joinLines(column));
    left = [];
    right = [];
  };
  for (const line of lines) {
    if (line.segments.some(({ x, end }) => x < gutter && end > gutter)) {
      flush();
      blocks.push(lineText(line.segments));
      continue;
    }
    const leftSide = line.segments.filter(({ end }) => end <= gutter);
    const rightSide = line.segments.filter(({ x }) => x >= gutter);
    if (leftSide.length > 0) left.push({ ...line, segments: leftSide });
    if (rightSide.length > 0) right.push({ ...line, segments: rightSide });
  }
  flush();
  return cleanPdfText(blocks.join("\n\n"));
}

/** Letters on a page; a page with fewer than `pdfTextMinLettersPerPage` (a photo, a lone page number) has no text. */
const letterCount = (text: string) => text.match(/\p{L}/gu)?.length ?? 0;
export const pageHasText = (text: string) => letterCount(text) >= pdfTextMinLettersPerPage;

/**
 * A scan: there is practically no text, i.e. more than 90% of the pages have none, or the whole
 * file has fewer than `pdfTextMinLetters` letters. An illustrated book with many photo pages is
 * not a scan: its pages with text are read and the rest are counted in `pagesWithoutText`.
 */
export function isTextless(pages: readonly Pick<PdfPageText, "text">[]): boolean {
  if (pages.length === 0) return true;
  const empty = pages.filter(({ text }) => !pageHasText(text)).length;
  const letters = pages.reduce((sum, { text }) => sum + letterCount(text), 0);
  return empty > 0.9 * pages.length || letters < pdfTextMinLetters;
}

/** The metadata title, unless it is empty or the name of a file the PDF was made from. */
export function bookTitleFromMetadata(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const title = cleanPdfText(raw).replace(/\s+/g, " ").replace(/^Microsoft (?:Word|PowerPoint) - /i, "").trim();
  if (!title || /^(?:untitled|bez tytułu|dokument\d*)$/i.test(title) || /\.(?:docx?|odt|indd|pdf|rtf|txt)$/i.test(title)) return undefined;
  return [...title].slice(0, recipeSourceBookMaxLength).join("").trim();
}

function printedPageOf(label: string | undefined): number | null {
  if (!label || !/^\d{1,5}$/.test(label.trim())) return null;
  const page = Number(label.trim());
  return page >= 1 && page <= cookbookMaxPage ? page : null;
}

export type PdfTextOptions = {
  /** First and last PDF page to read (inclusive); pages past `cookbookMaxPage` are never read. */
  from?: number;
  to?: number;
  /** Called after each page, e.g. for a progress bar. */
  onPage?: (done: number, total: number) => void;
  signal?: AbortSignal;
  /**
   * The caller hands the bytes over and does not use them again: PDF.js takes them as they are (and
   * moves them to its worker) instead of a copy, so a large file is not in memory twice.
   */
  transfer?: boolean;
};

/**
 * Reads the text of every page. The bytes are copied first (PDF.js hands its copy to the worker),
 * unless `transfer`.
 * Throws `PdfTextError` for a file that is not a PDF or needs a password.
 */
export async function extractPdfTextWith(pdfjs: PdfjsModule, bytes: Uint8Array, options: PdfTextOptions = {}): Promise<PdfText> {
  options.signal?.throwIfAborted();
  const task = pdfjs.getDocument({
    data: options.transfer ? bytes : new Uint8Array(bytes),
    // Text only: no font loading, no console noise. (PDF.js 6 no longer evaluates code from fonts.)
    disableFontFace: true,
    verbosity: 0,
  });
  const abort = () => void task.destroy();
  options.signal?.addEventListener("abort", abort, { once: true });
  try {
    let document;
    try {
      document = await task.promise;
    } catch (error) {
      if (options.signal?.aborted) throw error;
      throw new PdfTextError(error instanceof Error && error.name === "PasswordException" ? "encrypted" : "invalid");
    }
    const [metadata, labels] = await Promise.all([
      document.getMetadata().catch(() => null),
      document.getPageLabels().catch(() => null),
    ]);
    const last = Math.min(document.numPages, cookbookMaxPage, options.to ?? Infinity);
    const first = Math.max(1, options.from ?? 1);
    const pages: PdfPageText[] = [];
    for (let page = first; page <= last; page += 1) {
      options.signal?.throwIfAborted();
      const pdfPage = await document.getPage(page);
      const content = await pdfPage.getTextContent();
      pages.push({ page, printedPage: printedPageOf(labels?.[page - 1]), text: joinTextItems(content.items) });
      pdfPage.cleanup();
      options.onPage?.(page - first + 1, last - first + 1);
    }
    // Cancelled during the last page: the caller asked for no result.
    options.signal?.throwIfAborted();
    const info = metadata?.info as Record<string, unknown> | undefined;
    const title = bookTitleFromMetadata(info?.Title) ?? bookTitleFromMetadata(metadata?.metadata?.get("dc:title"));
    return {
      pages,
      ...(title ? { title } : {}),
      textless: isTextless(pages),
      pagesWithoutText: pages.filter(({ text }) => !pageHasText(text)).length,
      printedPageNumbers: pages.some(({ printedPage }) => printedPage !== null),
    };
  } finally {
    options.signal?.removeEventListener("abort", abort);
    await task.destroy();
  }
}

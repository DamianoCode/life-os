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
  /** Most pages have no text layer: a scan, which the import does not read (no OCR). */
  textless: boolean;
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

/** A page with fewer visible characters than this is treated as having no text (a photo, a blank page, a lone page number). */
export const pdfTextMinCharsPerPage = 20;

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

type TextPiece = { str: string; hasEOL: boolean; transform: number[]; height: number };

const isTextPiece = (item: unknown): item is TextPiece =>
  typeof item === "object" && item !== null && "str" in item && typeof item.str === "string";

/**
 * Joins PDF.js text items into lines. PDF.js marks most line ends (`hasEOL`); a jump in the
 * baseline without the mark also starts a new line.
 */
export function joinTextItems(items: readonly unknown[]): string {
  let text = "";
  let lastY: number | null = null;
  for (const item of items) {
    if (!isTextPiece(item)) continue;
    const y = item.transform?.[5];
    const height = Math.max(Math.abs(item.height) || 0, 1);
    if (lastY !== null && typeof y === "number" && Math.abs(y - lastY) > height / 2 && item.str && !text.endsWith("\n")) {
      text += "\n";
    }
    text += item.str;
    if (item.hasEOL) text += "\n";
    if (typeof y === "number" && item.str) lastY = y;
  }
  return cleanPdfText(text);
}

const visibleLength = (text: string) => text.replace(/\s/g, "").length;

/** Whether most pages have no text: a scan. A PDF without pages counts as one too (nothing to read). */
export function isTextless(pages: readonly Pick<PdfPageText, "text">[]): boolean {
  const empty = pages.filter(({ text }) => visibleLength(text) < pdfTextMinCharsPerPage).length;
  return pages.length === 0 || empty * 2 > pages.length;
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
};

/**
 * Reads the text of every page. The bytes are copied first (PDF.js hands its copy to the worker).
 * Throws `PdfTextError` for a file that is not a PDF or needs a password.
 */
export async function extractPdfTextWith(pdfjs: PdfjsModule, bytes: Uint8Array, options: PdfTextOptions = {}): Promise<PdfText> {
  const task = pdfjs.getDocument({
    data: new Uint8Array(bytes),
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
    const info = metadata?.info as Record<string, unknown> | undefined;
    const title = bookTitleFromMetadata(info?.Title) ?? bookTitleFromMetadata(metadata?.metadata?.get("dc:title"));
    return { pages, ...(title ? { title } : {}), textless: isTextless(pages) };
  } finally {
    options.signal?.removeEventListener("abort", abort);
    await task.destroy();
  }
}

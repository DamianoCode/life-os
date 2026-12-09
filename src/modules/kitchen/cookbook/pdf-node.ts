/**
 * PDF text in Node (tests and `pnpm run cookbook:try`), with the legacy build of PDF.js, which runs
 * without a DOM. The app's server never reads PDFs: the browser sends text only (`pdf-browser.ts`).
 *
 * The optional native `@napi-rs/canvas` is not installed (`ignoredOptionalDependencies` in
 * `pnpm-workspace.yaml`): text needs no rendering. Without it PDF.js warns on load that it cannot
 * polyfill `DOMMatrix`/`Path2D`; only those lines are kept out of the output.
 */
import { extractPdfTextWith, type PdfjsModule, type PdfText, type PdfTextOptions } from "./pdf-text";

let pdfjs: Promise<PdfjsModule> | null = null;

async function loadPdfjs(): Promise<PdfjsModule> {
  const warn = console.warn;
  console.warn = (...args: unknown[]) => {
    if (typeof args[0] === "string" && /^Warning: Cannot (?:load "@napi-rs\/canvas"|polyfill)/.test(args[0])) return;
    warn(...args);
  };
  try {
    return await import("pdfjs-dist/legacy/build/pdf.mjs");
  } finally {
    console.warn = warn;
  }
}

export async function extractPdfText(bytes: Uint8Array, options?: PdfTextOptions): Promise<PdfText> {
  pdfjs ??= loadPdfjs();
  return extractPdfTextWith(await pdfjs, bytes, options);
}

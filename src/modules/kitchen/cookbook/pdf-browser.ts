/**
 * PDF text in the browser. PDF.js and its worker load only when this function is first called
 * (`import()`), so no page bundle carries them until the import screen (PR D) asks for a file.
 * The worker is a separate file the bundler emits from `new Worker(new URL(...))`; parsing runs
 * there, off the main thread. The legacy build is for older browsers (PDF.js's own advice; checked
 * here only in desktop Chromium).
 */
import { extractPdfTextWith, type PdfjsModule, type PdfText, type PdfTextOptions } from "./pdf-text";

let pdfjs: Promise<PdfjsModule> | null = null;

function loadPdfjs(): Promise<PdfjsModule> {
  pdfjs ??= import("pdfjs-dist/legacy/build/pdf.mjs").then((module) => {
    module.GlobalWorkerOptions.workerPort ??= new Worker(
      new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url),
      { type: "module" },
    );
    return module;
  }).catch((error: unknown) => {
    // A failed chunk download (offline) may succeed on the next try.
    pdfjs = null;
    throw error;
  });
  return pdfjs;
}

export async function extractPdfText(bytes: Uint8Array, options?: PdfTextOptions): Promise<PdfText> {
  return extractPdfTextWith(await loadPdfjs(), bytes, options);
}

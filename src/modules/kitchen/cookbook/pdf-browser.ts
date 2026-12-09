/**
 * PDF text in the browser. PDF.js and its worker load only when this function is first called
 * (`import()`), so no page bundle carries them; only the cookbook import screen calls it.
 * The worker is a separate file the bundler emits from `new Worker(new URL(...))`; parsing runs
 * there, off the main thread. The legacy build is for older browsers (PDF.js's own advice; checked
 * here only in desktop Chromium).
 *
 * PDF.js keeps a worker given as `workerPort` alive after a document is closed (`destroy()` ends
 * only the document), so `releasePdfWorker` ends it. Call it only after `extractPdfText` settled
 * (it awaits the document's `destroy()`): PDF.js refuses a new document on a worker that is being
 * destroyed. The next `extractPdfText` starts a new worker.
 */
import { extractPdfTextWith, type PdfText, type PdfTextOptions } from "./pdf-text";

type Pdfjs = typeof import("pdfjs-dist/legacy/build/pdf.mjs");

let pdfjs: Promise<Pdfjs> | null = null;

function loadPdfjs(): Promise<Pdfjs> {
  pdfjs ??= import("pdfjs-dist/legacy/build/pdf.mjs").catch((error: unknown) => {
    // A failed chunk download (offline) may succeed on the next try.
    pdfjs = null;
    throw error;
  });
  return pdfjs;
}

export async function extractPdfText(bytes: Uint8Array, options?: PdfTextOptions): Promise<PdfText> {
  const module = await loadPdfjs();
  module.GlobalWorkerOptions.workerPort ??= new Worker(
    new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url),
    { type: "module" },
  );
  return extractPdfTextWith(module, bytes, options);
}

/** Ends the PDF.js worker, if one runs. */
export async function releasePdfWorker(): Promise<void> {
  const module = await pdfjs?.catch(() => null);
  const port = module?.GlobalWorkerOptions.workerPort;
  if (!module || !port) return;
  module.GlobalWorkerOptions.workerPort = null;
  port.terminate();
}

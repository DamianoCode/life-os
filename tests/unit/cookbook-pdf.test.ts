import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { extractPdfText } from "../../src/modules/kitchen/cookbook/pdf-node";
import {
  bookTitleFromMetadata, cleanPdfText, isTextless, joinTextItems, PdfTextError,
} from "../../src/modules/kitchen/cookbook/pdf-text";

// Made-up books printed by Chromium: tests/fixtures/make-cookbook-pdf.mjs.
const fixture = async (name: string) => new Uint8Array(await readFile(new URL(`../fixtures/${name}`, import.meta.url)));

describe("PDF text (PDF.js in Node)", () => {
  it("reads every page's text in lines, with the title from the metadata", async () => {
    const pdf = await extractPdfText(await fixture("cookbook-sample.pdf"));
    expect(pdf.title).toBe("Kuchnia próbna");
    expect(pdf.textless).toBe(false);
    expect(pdf.pages.map(({ page }) => page)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(pdf.pages.every(({ printedPage }) => printedPage === null)).toBe(true);
    expect(pdf.pages[2].text.split("\n")).toEqual([
      "Zupa z rzepy próbnej", "Porcje: 4. Czas: 40 min.", "10 dag masła", "1 pęczek koperku", "2 ząbki czosnku",
      "pół szklanki mleka", "sól i pieprz do smaku", "1. Rzepę obierz i pokrój w kostkę.",
      "2. Gotuj z masłem i czosnkiem 30 minut.", "3. Dodaj mleko i koperek.",
    ]);
    expect(pdf.pages[5].text).toBe("");
  });

  it("reads only the asked pages and keeps the caller's bytes", async () => {
    const bytes = await fixture("cookbook-sample.pdf");
    const pdf = await extractPdfText(bytes, { from: 4, to: 5 });
    expect(pdf.pages.map(({ page }) => page)).toEqual([4, 5]);
    expect(pdf.pages[0].text.startsWith("Placki testowe")).toBe(true);
    // PDF.js gets a copy: the caller can read the file again.
    expect(bytes.byteLength).toBeGreaterThan(0);
    expect((await extractPdfText(bytes, { from: 1, to: 1 })).pages).toHaveLength(1);
  });

  it("reports progress page by page", async () => {
    const progress: [number, number][] = [];
    await extractPdfText(await fixture("cookbook-sample.pdf"), { from: 2, to: 4, onPage: (done, total) => progress.push([done, total]) });
    expect(progress).toEqual([[1, 3], [2, 3], [3, 3]]);
  });

  it("recognises a scan: pages are pictures without a text layer", async () => {
    const pdf = await extractPdfText(await fixture("cookbook-scan.pdf"));
    expect(pdf.pages).toHaveLength(3);
    expect(pdf.textless).toBe(true);
  });

  it("refuses a file that is not a PDF", async () => {
    const error = await extractPdfText(new TextEncoder().encode("to nie jest PDF")).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(PdfTextError);
    expect(error).toMatchObject({ code: "invalid", message: "Nie udało się otworzyć tego pliku PDF." });
  });

  it("stops when the caller aborts", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(extractPdfText(await fixture("cookbook-sample.pdf"), { signal: controller.signal })).rejects.toThrow();
  });
});

describe("text cleaning", () => {
  it("joins items into lines by end-of-line marks and baseline jumps", () => {
    const item = (str: string, y: number, hasEOL = false) => ({ str, hasEOL, transform: [1, 0, 0, 1, 0, y], height: 10 });
    expect(joinTextItems([
      item("Zupa", 100), item(" ", 100), item("próbna", 100, true),
      item("10 dag", 80), item(" masła", 80),
      item("1 cebula", 60),
      { type: "beginMarkedContent" },
    ])).toBe("Zupa próbna\n10 dag masła\n1 cebula");
  });

  it("drops NUL, control characters and lone surrogates, keeps emoji and Polish letters", () => {
    expect(cleanPdfText("Zu\u0000pa\u0007  z\trzepy \uD800\n\n\n\nżółć 🍲\uDC00​")).toBe("Zupa z rzepy\n\nżółć 🍲");
  });

  it("treats a PDF as a scan when most pages have no text", () => {
    const page = (text: string) => ({ text });
    const text = "Zupa z rzepy próbnej i masłem";
    expect(isTextless([])).toBe(true);
    expect(isTextless([page(text), page(""), page("12")])).toBe(true);
    expect(isTextless([page(text), page(text), page("")])).toBe(false);
    expect(isTextless([page(text), page("")])).toBe(false);
  });

  it.each([
    ["Kuchnia próbna", "Kuchnia próbna"],
    ["  Kuchnia\u0000  próbna ", "Kuchnia próbna"],
    ["Microsoft Word - Kuchnia próbna", "Kuchnia próbna"],
    ["kuchnia.docx", undefined],
    ["Untitled", undefined],
    ["", undefined],
    [42, undefined],
    ["k".repeat(250), "k".repeat(200)],
  ])("takes the metadata title %j as %j", (raw, title) => {
    expect(bookTitleFromMetadata(raw)).toBe(title);
  });
});

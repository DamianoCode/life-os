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
    expect(pdf.pages[2].text.split("\n").filter(Boolean)).toEqual([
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
    expect(pdf).toMatchObject({ textless: true, pagesWithoutText: 3 });
  });

  it("reads an illustrated book with half of its pages photos, and counts the photo pages", async () => {
    const pdf = await extractPdfText(await fixture("cookbook-illustrated.pdf"));
    expect(pdf).toMatchObject({ textless: false, pagesWithoutText: 2 });
    // A short ending is still text.
    expect(pdf.pages[3].text).toBe("Podawaj gorące.");
  });

  it("reads two columns one after the other, left first, under a full-width heading", async () => {
    const [page] = (await extractPdfText(await fixture("cookbook-columns.pdf"))).pages;
    expect(page.text.split("\n").filter(Boolean)).toEqual([
      "Rozdział próbny: zupy i ciasta",
      "Zupa lewa", "2 ząbki czosnku", "1 l bulionu", "pół szklanki śmietany", "Gotuj bulion z czosnkiem i", "zabiel.",
      "Ciasto prawe", "200 g mąki", "3 jajka", "100 g cukru", "Utrzyj jajka z cukrem i dodaj", "mąkę.",
      "Stopka rozdziału pod obiema kolumnami.",
    ]);
  });

  it("gives the book's page numbers when the PDF labels its pages, and says when it does not", async () => {
    const labelled = await extractPdfText(await fixture("cookbook-labels.pdf"));
    expect(labelled.pages.map(({ page, printedPage }) => [page, printedPage])).toEqual([[1, 42], [2, 43]]);
    expect(labelled.printedPageNumbers).toBe(true);
    expect((await extractPdfText(await fixture("cookbook-sample.pdf"))).printedPageNumbers).toBe(false);
  });

  it("returns a cancellation, not the pages, when cancelled while reading the last page", async () => {
    const controller = new AbortController();
    const reading = extractPdfText(await fixture("cookbook-sample.pdf"), {
      from: 6, to: 6, signal: controller.signal, onPage: () => controller.abort(),
    });
    await expect(reading).rejects.toThrow();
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
  const item = (str: string, x: number, y: number, width = str.length * 5) => ({ str, hasEOL: false, transform: [1, 0, 0, 1, x, y], width, height: 10 });

  it("joins items into lines by position, left to right, whatever the stream order", () => {
    expect(joinTextItems([
      item("próbna", 30, 100), item("Zupa", 0, 100), item(" ", 22, 100),
      item("1 cebula", 0, 88),
      item("10 dag", 0, 76), item("masła", 33, 76),
      { type: "beginMarkedContent" },
      item("Krok 1.", 0, 40),
    ])).toBe("Zupa próbna\n1 cebula\n10 dag masła\n\nKrok 1.");
  });

  it("reads two columns in turn, the left first, and a heading across them before both", () => {
    const left = (str: string, y: number) => item(str, 0, y, 90);
    const right = (str: string, y: number) => item(str, 150, y, 90);
    expect(joinTextItems([
      item("Rozdział wspólny dla obu kolumn", 0, 200, 240),
      left("Zupa lewa", 180), right("Ciasto prawe", 180),
      left("2 ząbki czosnku", 168), right("200 g mąki", 168),
      left("1 l bulionu", 156), right("3 jajka", 156),
      right("100 g cukru", 144),
    ])).toBe("Rozdział wspólny dla obu kolumn\n\nZupa lewa\n2 ząbki czosnku\n1 l bulionu\n\nCiasto prawe\n200 g mąki\n3 jajka\n100 g cukru");
  });

  it("keeps a wide gap in one line when it is not a column (a dotted price list, a single row)", () => {
    expect(joinTextItems([item("Mąka", 0, 100), item("200 g", 150, 100), item("Cukier", 0, 88)])).toBe("Mąka 200 g\nCukier");
  });

  it("falls back to stream order for items without a position", () => {
    expect(joinTextItems([{ str: "Zupa", hasEOL: true, height: 10 }, { str: "próbna", hasEOL: false, height: 10 }])).toBe("Zupa\npróbna");
  });

  it("drops NUL, control characters and lone surrogates, keeps emoji and Polish letters", () => {
    expect(cleanPdfText("Zu\u0000pa\u0007  z\trzepy \uD800\n\n\n\nżółć 🍲\uDC00​")).toBe("Zupa z rzepy\n\nżółć 🍲");
  });

  it("treats a PDF as a scan only when there is practically no text", () => {
    const page = (text: string) => ({ text });
    const text = "Zupa z rzepy próbnej z masłem i koperkiem, podawana na gorąco";
    expect(isTextless([])).toBe(true);
    expect(isTextless([page("12"), page(""), page("Rozdział 1")])).toBe(true);
    // Most pages are photos, but there is a recipe to read.
    expect(isTextless([page(text), page(""), page("12"), page("")])).toBe(false);
    expect(isTextless([page(text), ...Array.from({ length: 9 }, () => page(""))])).toBe(false);
    expect(isTextless([page(text), ...Array.from({ length: 10 }, () => page(""))])).toBe(true);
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

// Próba odczytu książki kucharskiej: pnpm run cookbook:try <plik.pdf> [--strony 10-20]
// Wyciąga tekst PDF i dzieli go na porcje jak import. Gdy w .env jest dostawca AI (AI_*), wysyła
// porcje (płatne zapytania) i drukuje przepisy oraz zużycie tokenów; bez dostawcy tylko statystyki.
// Plik i tekst zostają na komputerze, poza tekstem wysłanym do dostawcy. Nie działa w CI.
import "dotenv/config";
import { readFile } from "node:fs/promises";
import { readAiConfig } from "../src/modules/ai/config";
import { formatQuantity } from "../src/modules/kitchen/ingredients";
import { chunkCookbookPages, fragmentText } from "../src/modules/kitchen/cookbook/chunks";
import { createCookbookExtractor } from "../src/modules/kitchen/cookbook/config";
import { mergeCookbookRecipes } from "../src/modules/kitchen/cookbook/dedupe";
import type { CookbookRecipeDraft } from "../src/modules/kitchen/cookbook/normalize";
import { extractPdfText } from "../src/modules/kitchen/cookbook/pdf-node";
import { PdfTextError, pdfTextlessMessage, pageHasText } from "../src/modules/kitchen/cookbook/pdf-text";
import { readCookbookFragment } from "../src/modules/kitchen/cookbook/service";

const usage = "Użycie: pnpm run cookbook:try <plik.pdf> [--strony 10-20]";

function parseArgs(argv: string[]) {
  let path: string | undefined;
  let from: number | undefined;
  let to: number | undefined;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--strony") {
      const range = argv[index + 1]?.match(/^(\d+)(?:-(\d+))?$/);
      if (!range) return null;
      from = Number(range[1]);
      to = Number(range[2] ?? range[1]);
      if (from < 1 || to < from) return null;
      index += 1;
    } else if (!path) {
      path = arg;
    } else {
      return null;
    }
  }
  return path ? { path, from, to } : null;
}

function printRecipe(recipe: CookbookRecipeDraft) {
  console.log(`\n■ ${recipe.title} (s. ${recipe.page ?? "?"}, porcje: ${recipe.servings}${recipe.prepMinutes ? `, ${recipe.prepMinutes} min` : ""})`);
  for (const item of recipe.ingredients) {
    const amount = formatQuantity(item.quantity, item.unit);
    const shopping = item.shoppingName ? ` → zakupy: ${item.shoppingName}` : "";
    console.log(`  - ${item.line}  ⇒  ${[amount, item.name].filter(Boolean).join(" ")}${item.note ? ` (${item.note})` : ""}${shopping}`);
  }
  const steps = recipe.instructions.split("\n").filter(Boolean);
  console.log(`  Kroki: ${steps.length}, ${recipe.instructions.length} znaków`);
  for (const warning of recipe.warnings) console.log(`  ! ${warning}`);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args) {
    console.error(usage);
    process.exitCode = 1;
    return;
  }
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await readFile(args.path));
  } catch {
    console.error(`Nie można odczytać pliku ${args.path}.`);
    process.exitCode = 1;
    return;
  }

  const started = Date.now();
  let pdf;
  try {
    pdf = await extractPdfText(bytes, { from: args.from, to: args.to });
  } catch (error) {
    console.error(error instanceof PdfTextError ? error.message : "Nie udało się odczytać PDF.");
    process.exitCode = 1;
    return;
  }
  const withText = pdf.pages.filter(({ text }) => pageHasText(text));
  const chars = withText.reduce((sum, { text }) => sum + text.length, 0);
  console.log(`Tytuł z metadanych: ${pdf.title ?? "brak"}`);
  console.log(`Strony: ${pdf.pages.length} (z tekstem: ${withText.length}), znaki: ${chars}, czas: ${((Date.now() - started) / 1000).toFixed(1)} s`);
  console.log(`Strony bez tekstu (zdjęcia, puste): ${pdf.pagesWithoutText}`);
  const printed = pdf.pages.filter(({ printedPage }) => printedPage !== null).length;
  console.log(`Numery stron z książki (etykiety PDF): ${pdf.printedPageNumbers ? `${printed} stron` : "brak, zapis użyje numeru strony pliku"}`);
  if (pdf.textless) {
    console.error(pdfTextlessMessage);
    process.exitCode = 1;
    return;
  }

  const chunks = chunkCookbookPages(pdf.pages);
  const fragmentChars = chunks.map(({ pages }) => fragmentText(pages).length);
  const total = fragmentChars.reduce((sum, length) => sum + length, 0);
  console.log(`Porcje: ${chunks.length}, znaki razem z zakładką: ${total} (ok. ${Math.round(total / 3)} tokenów wejścia), największa: ${Math.max(0, ...fragmentChars)} znaków`);
  const cut = chunks.flatMap(({ cutPages }) => cutPages);
  if (cut.length > 0) console.log(`Strony skrócone do limitu porcji: ${[...new Set(cut)].join(", ")}`);

  const config = readAiConfig();
  if (!config.enabled) {
    console.log(`\nBez dostawcy AI: tylko statystyki. ${config.reason ?? "Ustaw AI_PROVIDER w .env (docs/rozwoj.md), żeby odczytać przepisy."}`);
    return;
  }
  console.log(`\nDostawca: ${config.provider}, model: ${config.model}. Każda porcja to płatne zapytanie (poza Ollamą).`);
  const extractor = createCookbookExtractor();
  let recipes: CookbookRecipeDraft[] = [];
  let input = 0;
  let output = 0;
  for (const [index, chunk] of chunks.entries()) {
    const pages = chunk.pages.map(({ page }) => page);
    const at = Date.now();
    const result = await readCookbookFragment(chunk.pages, { extractor });
    const seconds = ((Date.now() - at) / 1000).toFixed(1);
    if (!result.ok) {
      console.log(`Porcja ${index + 1}/${chunks.length} (s. ${pages[0]}–${pages.at(-1)}): błąd: ${result.error} [${result.code}], ${seconds} s`);
      continue;
    }
    input += result.usage?.inputTokens ?? 0;
    output += result.usage?.outputTokens ?? 0;
    console.log(`Porcja ${index + 1}/${chunks.length} (s. ${pages[0]}–${pages.at(-1)}): przepisy ${result.recipes.length}, ${seconds} s, tokeny ${result.usage?.inputTokens ?? "?"}/${result.usage?.outputTokens ?? "?"}${result.warnings.length ? `, ${result.warnings.join(" ")}` : ""}`);
    recipes = mergeCookbookRecipes(recipes, result.recipes);
  }
  console.log(`\nPrzepisy po usunięciu powtórzeń: ${recipes.length}`);
  for (const recipe of recipes) printRecipe(recipe);
  console.log(`\nTokeny razem: wejście ${input}, wyjście ${output}`);
}

main().catch((error: unknown) => {
  console.error(`Nieoczekiwany błąd: ${error instanceof Error ? error.name : "nieznany"}`);
  process.exitCode = 1;
});

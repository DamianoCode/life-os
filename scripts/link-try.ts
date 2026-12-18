// Próba odczytu przepisu z linku: pnpm run link:try <adres> [--bez-ai]
// Pobiera stronę jak aplikacja (fetchPublicPage) i czyta dane schema.org/Recipe. Gdy w .env jest dostawca AI
// (AI_*), wysyła jedno zapytanie (płatne poza Ollamą): odczyt strony przez AI, gdy strona nie ma danych
// JSON-LD, albo nazwy zakupowe dla przepisu z JSON-LD. Drukuje przepis, ostrzeżenia, czas i tokeny.
// Bez dostawcy (albo z --bez-ai) tylko pokazuje, co by wysłał. Limity aplikacji nie obowiązują. Nie działa w CI.
import "dotenv/config";
import { readAiConfig, createAiProvider } from "../src/modules/ai/config";
import { AiError } from "../src/modules/ai/errors";
import type { AiUsage } from "../src/modules/ai/provider";
import { fetchPublicPage, SafeFetchError, safeFetchMessages } from "../src/lib/safe-fetch";
import { formatQuantity } from "../src/modules/kitchen/ingredients";
import { linkNamesInput, linkNamesUserPrompt } from "../src/modules/kitchen/link/ai";
import { createLinkAi, linkPageRequestText } from "../src/modules/kitchen/link/ai-reader";
import { readJsonLdRecipe } from "../src/modules/kitchen/link/json-ld";
import { linkAiErrorMessages } from "../src/modules/kitchen/link/request";
import type { LinkRecipeRead } from "../src/modules/kitchen/link/types";

const usageText = "Użycie: pnpm run link:try <adres strony z przepisem> [--bez-ai]";
const noLimits = { take: () => ({ allowed: true as const }) };

function printRead({ recipe, warnings }: LinkRecipeRead) {
  console.log(`\n■ ${recipe.title} (porcje: ${recipe.servings}${recipe.prepMinutes ? `, ${recipe.prepMinutes} min` : ""})`);
  for (const item of recipe.ingredients) {
    const amount = formatQuantity(item.quantity, item.unit);
    const shopping = item.shoppingName ? `  → zakupy: ${item.shoppingName}` : "";
    console.log(`  - ${[amount, item.name].filter(Boolean).join(" ")}${item.note ? ` (${item.note})` : ""}${shopping}`);
  }
  const steps = recipe.instructions.split("\n").filter(Boolean);
  console.log(`  Kroki: ${steps.length}, ${recipe.instructions.length} znaków`);
  for (const step of steps) console.log(`    ${step.length > 160 ? `${step.slice(0, 160)}…` : step}`);
  for (const warning of warnings) console.log(`  ! ${warning}`);
}

const tokens = (usage: AiUsage | null) => `tokeny wejścia ${usage?.inputTokens ?? "?"}, wyjścia ${usage?.outputTokens ?? "?"}`;
const aiFailed = (error: unknown) => {
  const code = error instanceof AiError ? error.code : "provider";
  return `${linkAiErrorMessages[code]} [${code}${error instanceof AiError && error.detail ? `: ${error.detail}` : ""}]`;
};

async function main() {
  const args = process.argv.slice(2);
  const offline = args.includes("--bez-ai");
  const [url, ...rest] = args.filter((arg) => arg !== "--bez-ai");
  if (!url || rest.length > 0) {
    console.error(usageText);
    process.exitCode = 1;
    return;
  }

  let page;
  const started = Date.now();
  try {
    page = await fetchPublicPage(url);
  } catch (error) {
    const code = error instanceof SafeFetchError ? error.code : "network";
    console.error(`${safeFetchMessages[code]} [${code}]`);
    process.exitCode = 1;
    return;
  }
  console.log(`Strona: ${page.url}, ${page.html.length} znaków HTML, ${((Date.now() - started) / 1000).toFixed(1)} s`);

  const fromJsonLd = readJsonLdRecipe(page.html);
  const config = readAiConfig();
  const ai = !offline && config.enabled ? createAiProvider() : null;
  if (ai) console.log(`Dostawca: ${ai.provider}, model: ${ai.model}. Jedno płatne zapytanie (poza Ollamą).`);
  else console.log(offline ? "Bez AI (--bez-ai): nic nie jest wysyłane." : `Bez dostawcy AI: nic nie jest wysyłane. ${config.enabled ? "" : config.reason ?? "Ustaw AI_PROVIDER w .env (docs/rozwoj.md)."}`);

  if (fromJsonLd) {
    console.log("\nDane schema.org/Recipe (JSON-LD): są.");
    const names = linkNamesInput(fromJsonLd.recipe);
    if (!ai) {
      printRead(fromJsonLd);
      if (names.length > 0) console.log(`\nZapytanie o nazwy zakupowe wysłałoby tylko to:\n${linkNamesUserPrompt(names)}`);
      return;
    }
    const at = Date.now();
    try {
      const { recipe, usage } = await createLinkAi(ai, noLimits).shoppingNames(fromJsonLd.recipe);
      console.log(`Nazwy zakupowe: ${recipe ? "są" : "odpowiedź nie pasuje do składników, pominięte"}, ${((Date.now() - at) / 1000).toFixed(1)} s, ${tokens(usage)}`);
      printRead(recipe ? { ...fromJsonLd, recipe } : fromJsonLd);
    } catch (error) {
      console.log(`Nazwy zakupowe: błąd: ${aiFailed(error)}`);
      printRead(fromJsonLd);
    }
    return;
  }

  console.log("\nDane schema.org/Recipe (JSON-LD): brak. Aplikacja bez AI odpowie 422, z AI odczyta stronę.");
  const input = linkPageRequestText(page.html);
  const { text, titleHint, prompt } = input;
  console.log(`Tytuł strony (podpowiedź): ${titleHint ?? "brak"}`);
  console.log(`Tekst dla AI: ${text.length} znaków (ok. ${Math.round(prompt.length / 3)} tokenów wejścia poza promptem systemowym)`);
  if (!ai) {
    console.log(`\nZapytanie wysłałoby tylko to:\n${"-".repeat(60)}\n${prompt}\n${"-".repeat(60)}`);
    return;
  }
  const at = Date.now();
  try {
    const { read, usage } = await createLinkAi(ai, noLimits).readPage(input);
    console.log(`Odczyt przez AI: ${((Date.now() - at) / 1000).toFixed(1)} s, ${tokens(usage)}`);
    if (read) printRead(read);
    else console.log("Model nie znalazł przepisu na tej stronie (aplikacja odpowie 422).");
  } catch (error) {
    console.log(`Odczyt przez AI: błąd: ${aiFailed(error)}`);
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  console.error(`Nieoczekiwany błąd: ${error instanceof Error ? error.name : "nieznany"}`);
  process.exitCode = 1;
});

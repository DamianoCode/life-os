/**
 * Recipe out of a page's schema.org data (`<script type="application/ld+json">`, the format recipe
 * sites publish for search engines). No HTML library: only the script blocks are cut out of the page,
 * and their JSON is parsed as data; nothing of the page is run or rendered. Pure and client-safe.
 */
import { parseIngredientList } from "../ingredients";
import { itemNameKey } from "../merge";
import { recipeInputSchema } from "../validation";
import { oneLine, truncateText } from "../cookbook/normalize";
import { htmlToText } from "./html-text";
import {
  linkDefaultServings, linkIngredientNameMaxLength, linkInstructionsMaxLength, linkMaxIngredients, linkMaxJsonLdBlocks, linkNoteMaxLength,
  linkTitleMaxLength,
} from "./limits";
import type { LinkIngredientDraft, LinkRecipeDraft, LinkRecipeRead } from "./types";

const maxServings = 50;
const maxPrepMinutes = 1440;
const maxQuantity = 9_999_999.999;
/** How deep the walk looks for a recipe inside other nodes (`WebPage.mainEntity`, `@graph`…). */
const maxDepth = 8;
/** Nodes visited at most, so a huge or odd block cannot keep the server busy. */
const maxNodes = 20_000;
/** Recipe nodes read at most from one page; real pages have one, a few with related recipes. */
export const linkMaxRecipeNodes = 20;
/** Longest text read from one value; longer is not a recipe's title, line or steps (as in the cookbook import). */
const rawTextMaxLength = 50_000;
/** Longest ingredient line handed to the parser; the name and note are cut to the database's limits anyway. */
const rawLineMaxLength = 1_000;
const capped = (value: string) => value.slice(0, rawTextMaxLength);

export const linkWarnings = {
  noServings: `Strona nie podaje liczby porcji — przyjęto ${linkDefaultServings}. Sprawdź.`,
  servingsOutOfRange: `Liczba porcji spoza zakresu 1–${maxServings} — sprawdź.`,
  prepOutOfRange: "Czas przygotowania spoza zakresu 1–1440 minut — pominięto go.",
  noIngredients: "Nie odczytano składników. Dopisz je.",
  noQuantities: "Strona nie podaje ilości składników — uzupełnij je.",
  noInstructions: "Nie odczytano przygotowania. Dopisz kroki.",
  tooManyIngredients: `Przepis ma więcej niż ${linkMaxIngredients} składników — pominięto resztę.`,
  titleCut: `Nazwę skrócono do ${linkTitleMaxLength} znaków.`,
  instructionsCut: "Przygotowanie skrócono do 20 000 znaków.",
  linesCut: "Część składników była za długa i została skrócona.",
  severalRecipes: (title: string) => `Na stronie jest kilka przepisów — wczytano „${title}”. Sprawdź, czy to ten.`,
} as const;

type Json = unknown;
export type JsonObject = Record<string, Json>;
const isObject = (value: Json): value is JsonObject => typeof value === "object" && value !== null && !Array.isArray(value);

const jsonLdType = /\btype\s*=\s*(["']?)\s*application\/ld\+json\b[^"'>]{0,100}\1/i;
/** Longer attributes than this are not a real `<script>` tag. */
const maxScriptAttributes = 1000;

/**
 * The text of every JSON-LD script block, in page order (at most `linkMaxJsonLdBlocks`). A linear scan
 * with `indexOf` (no backtracking patterns over the page), so a hostile page cannot stall the server;
 * an unclosed `<script>` ends the scan.
 */
export function jsonLdBlocks(html: string): string[] {
  const blocks: string[] = [];
  // ASCII only, so the indexes match `html`.
  const lower = html.replace(/[A-Z]+/g, (letters) => letters.toLowerCase());
  let index = 0;
  while (blocks.length < linkMaxJsonLdBlocks) {
    const open = lower.indexOf("<script", index);
    if (open < 0) break;
    const tagEnd = lower.indexOf(">", open);
    if (tagEnd < 0) break;
    const close = lower.indexOf("</script", tagEnd);
    if (close < 0) break;
    const attributes = html.slice(open + 7, tagEnd);
    // "<scripts>" or "<script-x>" is another tag.
    if ((attributes === "" || /^[\s/]/.test(attributes)) && attributes.length <= maxScriptAttributes && jsonLdType.test(attributes)) {
      blocks.push(html.slice(tagEnd + 1, close));
    }
    index = close + 8;
  }
  return blocks;
}

/** One block's JSON; `undefined` when it does not parse (the other blocks still count). */
export function parseJsonLd(block: string): Json | undefined {
  // Some pages wrap the JSON in an HTML comment or CDATA.
  const text = block.trim().replace(/^<!--|-->$/g, "").replace(/^\s*\/\/\s*<!\[CDATA\[|\/\/\s*\]\]>\s*$/g, "").trim();
  try {
    return JSON.parse(text) as Json;
  } catch {
    return undefined;
  }
}

/** `Recipe`, `schema:Recipe`, `https://schema.org/Recipe`; `@type` may be a list (`["Recipe", "NewsArticle"]`). */
export function isRecipeNode(node: JsonObject) {
  const types = Array.isArray(node["@type"]) ? node["@type"] : [node["@type"]];
  return types.some((type) => typeof type === "string" && /^(?:(?:https?:\/\/)?(?:www\.)?schema\.org\/|schema:)?Recipe$/i.test(type.trim()));
}

/** Every Recipe node of the parsed blocks, in page order, each once. */
export function findRecipeNodes(values: readonly Json[]): JsonObject[] {
  const found: JsonObject[] = [];
  const seen = new Set<Json>();
  let visited = 0;
  const walk = (value: Json, depth: number) => {
    if (depth > maxDepth || visited >= maxNodes || typeof value !== "object" || value === null || seen.has(value)) return;
    seen.add(value);
    visited += 1;
    if (Array.isArray(value)) {
      for (const item of value) walk(item, depth + 1);
      return;
    }
    const node = value as JsonObject;
    if (isRecipeNode(node)) {
      if (found.length < linkMaxRecipeNodes) found.push(node);
      return;
    }
    for (const child of Object.values(node)) walk(child, depth + 1);
  };
  for (const value of values) walk(value, 0);
  return found;
}

/** A string property, or the first string of a list (nested at most `maxDepth` deep); HTML removed, on one line. */
function textOf(value: Json, depth = 0): string {
  if (typeof value === "string") return oneLine(htmlToText(capped(value)));
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (Array.isArray(value) && depth < maxDepth) {
    for (const item of value) {
      const text = textOf(item, depth + 1);
      if (text) return text;
    }
  }
  return "";
}

const durationNumber = "(\\d+(?:[.,]\\d+)?)";
const isoDuration = new RegExp(
  `^\\s*P(?:${durationNumber}Y)?(?:${durationNumber}M)?(?:${durationNumber}W)?(?:${durationNumber}D)?` +
  `(?:T(?:${durationNumber}H)?(?:${durationNumber}M)?(?:${durationNumber}S)?)?\\s*$`, "i");

/**
 * ISO 8601 duration (`PT1H30M`, `P1DT2H`, `PT90M`, `PT0.5H`, `P1W`, PHP's `P0Y0M0DT0H35M0S`) → whole minutes,
 * rounded; `null` when unreadable. A year or month counts as 365 or 30 days, far above any recipe's limit.
 */
export function isoDurationMinutes(value: Json): number | null {
  if (typeof value !== "string" || value.length > 100) return null;
  const match = isoDuration.exec(value);
  if (!match || !match.slice(1).some(Boolean)) return null;
  const [years, months, weeks, days, hours, minutes, seconds] = match.slice(1).map((part) => part ? Number(part.replace(",", ".")) : 0);
  return Math.round((years * 365 + months * 30 + weeks * 7 + days) * 1440 + hours * 60 + minutes + seconds / 60);
}

/**
 * `recipeYield` → servings: a number, "4", "4 porcje", "4-6 osób" (the smaller number), "Serves 4", or a
 * list of these (the first that has a number). `null` when nothing has a number.
 */
export function yieldServings(value: Json, depth = 0): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? Math.floor(value) : null;
  if (typeof value === "string") {
    const numbers = [...value.matchAll(/\d+/g)].map(([number]) => Number(number));
    if (numbers.length === 0) return null;
    // "4-6" or "4 do 6" is a range: take the smaller end.
    return /\d\s*(?:-|–|—|do|to)\s*\d/i.test(value) ? Math.min(numbers[0], numbers[1]) : numbers[0];
  }
  if (Array.isArray(value) && depth < maxDepth) {
    for (const item of value) {
      const servings = yieldServings(item, depth + 1);
      if (servings !== null) return servings;
    }
  }
  return null;
}

/**
 * `recipeInstructions` → one step per line: a string (with HTML or line breaks), a list of strings,
 * `HowToStep` (`text`, else `name`), `HowToSection` (its `name` as a "Name:" line, then its `itemListElement`),
 * or an `ItemList` of those.
 */
export function instructionLines(value: Json, depth = 0): string[] {
  if (depth > maxDepth) return [];
  if (typeof value === "string") return htmlToText(capped(value)).split(/\r?\n/).map(oneLine).filter(Boolean);
  if (Array.isArray(value)) return value.flatMap((item) => instructionLines(item, depth + 1));
  if (!isObject(value)) return [];
  const types = (Array.isArray(value["@type"]) ? value["@type"] : [value["@type"]]).map(String);
  const children = value.itemListElement;
  if (children !== undefined && (types.some((type) => /HowToSection|ItemList/i.test(type)) || value.text === undefined)) {
    const heading = textOf(value.name);
    const steps = instructionLines(children, depth + 1);
    return heading && types.some((type) => /HowToSection/i.test(type)) ? [`${heading.replace(/:$/, "")}:`, ...steps] : steps;
  }
  return instructionLines(value.text ?? value.name ?? "", depth + 1);
}

/** Ingredient strings of `recipeIngredient` (or the older `ingredients`): a list or a single string. */
function ingredientStrings(node: JsonObject): string[] {
  const raw = node.recipeIngredient ?? node.ingredients;
  const items = Array.isArray(raw) ? raw : raw === undefined ? [] : [raw];
  return items.slice(0, linkMaxIngredients * 4)
    .flatMap((item) => typeof item === "string" ? htmlToText(capped(item)).split(/\r?\n/) : textOf(item) ? [textOf(item)] : [])
    .map((line) => oneLine(line.slice(0, rawLineMaxLength)))
    // Sub-headings ("Ciasto:") are not ingredients.
    .filter((line) => line && !/:$/.test(line));
}

function readIngredients(node: JsonObject, warnings: string[]): LinkIngredientDraft[] {
  const ingredients: LinkIngredientDraft[] = [];
  let cut = false;
  for (const parsed of parseIngredientList(ingredientStrings(node).join("\n"), { recipeLine: true })) {
    const name = truncateText(parsed.name.trim(), linkIngredientNameMaxLength);
    if (!itemNameKey(name)) continue;
    if (ingredients.length === linkMaxIngredients) {
      warnings.push(linkWarnings.tooManyIngredients);
      break;
    }
    const note = parsed.note ? truncateText(parsed.note.trim(), linkNoteMaxLength) : "";
    cut ||= name.length < parsed.name.trim().length || note.length < (parsed.note?.trim().length ?? 0);
    const quantity = parsed.quantity !== null && parsed.quantity > 0 && parsed.quantity <= maxQuantity ? parsed.quantity : null;
    ingredients.push({
      quantity, unit: quantity === null && parsed.quantity !== null ? null : parsed.unit, name, note: note || null, usuallyAtHome: false, shoppingName: null,
    });
  }
  if (cut) warnings.push(linkWarnings.linesCut);
  if (ingredients.length === 0) warnings.push(linkWarnings.noIngredients);
  // Some sites list only names ("mąka", "mleko").
  else if (ingredients.every(({ quantity }) => quantity === null)) warnings.push(linkWarnings.noQuantities);
  return ingredients;
}

function readServings(node: JsonObject, warnings: string[]) {
  const servings = yieldServings(node.recipeYield ?? node.yield);
  if (servings === null) {
    warnings.push(linkWarnings.noServings);
    return linkDefaultServings;
  }
  if (servings < 1 || servings > maxServings) {
    warnings.push(linkWarnings.servingsOutOfRange);
    return servings < 1 ? linkDefaultServings : maxServings;
  }
  return servings;
}

function readPrepMinutes(node: JsonObject, warnings: string[]) {
  const total = isoDurationMinutes(node.totalTime);
  const parts = [isoDurationMinutes(node.prepTime), isoDurationMinutes(node.cookTime)].filter((part) => part !== null);
  // A total of 0 ("PT0M" next to real parts) means the page left it empty.
  const minutes = total || (parts.length > 0 ? parts.reduce((sum, part) => sum + part, 0) : null);
  if (minutes === null || minutes === 0) return null;
  if (minutes > maxPrepMinutes) {
    warnings.push(linkWarnings.prepOutOfRange);
    return null;
  }
  return minutes;
}

/** One Recipe node → a draft for the form, every value within the database's limits; `null` without a title. */
export function recipeFromNode(node: JsonObject): LinkRecipeRead | null {
  const fullTitle = textOf(node.name) || textOf(node.headline);
  const title = truncateText(fullTitle, linkTitleMaxLength);
  if (!itemNameKey(title)) return null;
  const warnings: string[] = [];
  if (title.length < fullTitle.length) warnings.push(linkWarnings.titleCut);
  const servings = readServings(node, warnings);
  const prepMinutes = readPrepMinutes(node, warnings);
  const ingredients = readIngredients(node, warnings);
  const steps = instructionLines(node.recipeInstructions).join("\n");
  const instructions = truncateText(steps, linkInstructionsMaxLength);
  if (instructions.length < steps.length) warnings.push(linkWarnings.instructionsCut);
  if (!instructions) warnings.push(linkWarnings.noInstructions);
  const recipe: LinkRecipeDraft = {
    title, servings, prepMinutes, instructions, sourceUrl: null, sourceBook: null, sourcePage: null, ingredients,
  };
  // The same schema the save uses: what the form gets can be saved as it is.
  return recipeInputSchema.safeParse(recipe).success ? { recipe, warnings } : null;
}

/**
 * The page's recipe from its JSON-LD, or `null` when it has none that reads. With several recipes the
 * fullest one is taken (the first of equals) and a warning names it.
 */
export function readJsonLdRecipe(html: string): LinkRecipeRead | null {
  const values = jsonLdBlocks(html).map(parseJsonLd).filter((value) => value !== undefined);
  return readRecipeNodes(findRecipeNodes(values));
}

/** How much of a recipe a draft has: ingredients plus steps. */
const richness = ({ recipe }: LinkRecipeRead) => recipe.ingredients.length + (recipe.instructions ? recipe.instructions.split("\n").length : 0);

/**
 * The fullest of the Recipe nodes (schema.org shape), the first of equals, with a
 * warning naming it when the page has several. Each node is read once (at most `linkMaxRecipeNodes`).
 */
export function readRecipeNodes(nodes: readonly JsonObject[]): LinkRecipeRead | null {
  const reads = nodes.slice(0, linkMaxRecipeNodes).map(recipeFromNode).filter((read) => read !== null)
    .map((read) => ({ read, richness: richness(read) }));
  if (reads.length === 0) return null;
  let best = reads[0];
  for (const entry of reads.slice(1)) if (entry.richness > best.richness) best = entry;
  const distinct = new Set(reads.map(({ read }) => itemNameKey(read.recipe.title)));
  return distinct.size > 1
    ? { recipe: best.read.recipe, warnings: [...best.read.warnings, linkWarnings.severalRecipes(best.read.recipe.title)] }
    : best.read;
}

/**
 * Ingredient lines as Polish recipes write them: "200 g mąki", "1 1/2 łyżki cukru", "sól do smaku",
 * and as a shopping quick add types them: "mleko 2 l". Pure: no database, no UI.
 */
import { itemNameKey } from "./merge";
import type { IngredientUnit } from "./vocabulary";

export type ParsedIngredient = {
  /** `null` when the line gives no amount ("sól do smaku"). */
  quantity: number | null;
  unit: IngredientUnit | null;
  name: string;
  note: string | null;
};

type IngredientParseOptions = {
  /** Keep an invalid amount or empty name for the caller's validation. */
  preserveInvalidValues?: boolean;
  /**
   * Lines of a recipe (the recipe editor, a cookbook): also amounts in words ("pół szklanki"), "ok. 200 g",
   * size words before a unit ("1 płaska łyżeczka") and uses as notes ("do smażenia"). Off for quick adds to the
   * shopping list and the pantry, where "olej do smażenia" is the product's name.
   */
  recipeLine?: boolean;
};

/** Unit words in the forms recipes use, compared without diacritics and a trailing dot. `factor` converts dag to g. */
const unitWords: readonly [IngredientUnit, number, readonly string[]][] = [
  ["szt", 1, ["szt", "sztuka", "sztuki", "sztuk", "sztukę"]],
  ["g", 1, ["g", "gr", "gram", "gramy", "gramów", "grama"]],
  ["g", 10, ["dag", "dkg", "deko", "dekagram", "dekagramy", "dekagramów"]],
  ["kg", 1, ["kg", "kilogram", "kilogramy", "kilogramów", "kilograma", "kilo"]],
  ["ml", 1, ["ml", "mililitr", "mililitry", "mililitrów", "mililitra"]],
  ["l", 1, ["l", "litr", "litra", "litry", "litrów"]],
  ["lyzka", 1, ["łyżka", "łyżki", "łyżek", "łyżkę", "łyż"]],
  ["lyzeczka", 1, ["łyżeczka", "łyżeczki", "łyżeczek", "łyżeczkę", "łyżecz", "łyżeczk"]],
  ["szklanka", 1, ["szklanka", "szklanki", "szklanek", "szklankę", "szkl"]],
  ["opak", 1, ["opak", "op", "opakowanie", "opakowania", "opakowań"]],
  ["szczypta", 1, ["szczypta", "szczypty", "szczypt", "szczyptę", "szczyptą"]],
];
const unitByWord = new Map<string, { unit: IngredientUnit; factor: number }>(
  unitWords.flatMap(([unit, factor, words]) => words.map((word) => [itemNameKey(word), { unit, factor }] as const)),
);

/** The unit a word names ("litry", "dag"), and what to multiply the amount by. */
export function unitOf(word: string) {
  return unitByWord.get(itemNameKey(word.replace(/\.$/, "")));
}

const fractions: Record<string, number> = {
  "½": 1 / 2, "⅓": 1 / 3, "⅔": 2 / 3, "¼": 1 / 4, "¾": 3 / 4, "⅕": 1 / 5, "⅛": 1 / 8, "⅜": 3 / 8, "⅝": 5 / 8, "⅞": 7 / 8,
};
const fractionChars = Object.keys(fractions).join("");

/**
 * One amount: "1 1/2", "2 i 1/2", "1½", "2 i ½", "½", "1/2", "0,5", "0.5", "2", or a range "2-3" (the upper end, so the
 * list buys enough). The "i" form takes only a whole number and a fraction, so "2 imbiry" and "1/2 i 1/2" stay as they
 * were. The calling patterns capture the whole amount.
 */
const amount = String.raw`(?:\d+\s*[iI]\s*(?:\d+\s*/\s*\d+|[${fractionChars}])|\d+\s+\d+\s*/\s*\d+|\d+\s*[${fractionChars}]|[${fractionChars}]|\d+\s*/\s*\d+|\d+(?:[.,]\d+)?(?:\s*[-–]\s*\d+(?:[.,]\d+)?)?)`;
const leadingAmount = (sign: string) => new RegExp(String.raw`^(${sign}${amount})(?![\d/])\s*`);
/** "mleko 2 l", "jajka 10", "jajka x10": amount and an optional unit at the very end. */
const trailingAmount = (sign: string) => new RegExp(String.raw`\s+(?:x\s*)?(${sign}${amount})\s*(\p{L}+\.?)?$`, "u");
const lenientPatterns = {
  bullet: /^(?:[-–—•*·▪◦]|\d+[.)](?=\s))\s*/,
  leading: leadingAmount(""),
  trailing: trailingAmount(""),
};
const strictPatterns = {
  bullet: new RegExp(String.raw`^(?:-(?![\d${fractionChars}])|[–—•*·▪◦]|\d+[.)](?=\s))\s*`),
  leading: leadingAmount("[-−]?"),
  trailing: trailingAmount("[-−]?"),
};

function amountValue(text: string): number {
  const value = text.replace(/\s+/g, " ").trim();
  if (value.startsWith("-") || value.startsWith("−")) return -amountValue(value.slice(1));
  // "2 i 1/2", "2i½": the whole number plus the fraction.
  const joined = value.match(/^(\d+) ?i ?(.+)$/i);
  if (joined) return Number(joined[1]) + amountValue(joined[2]);
  const range = value.match(/^(\d+(?:[.,]\d+)?)\s*[-–]\s*(\d+(?:[.,]\d+)?)$/);
  if (range) return Math.max(decimal(range[1]), decimal(range[2]));
  const mixed = value.match(/^(\d+) (\d+) ?\/ ?(\d+)$/);
  if (mixed) return ratio(Number(mixed[1]), Number(mixed[2]), Number(mixed[3]));
  const glyph = value.match(new RegExp(`^(\\d*) ?([${fractionChars}])$`));
  if (glyph) return Number(glyph[1] || 0) + fractions[glyph[2]];
  const simple = value.match(/^(\d+) ?\/ ?(\d+)$/);
  if (simple) return ratio(0, Number(simple[1]), Number(simple[2]));
  return decimal(value);
}

const decimal = (text: string) => Number(text.replace(",", "."));
const ratio = (whole: number, numerator: number, denominator: number) => denominator === 0 ? NaN : whole + numerator / denominator;

/** Phrases that say "as much as you like"; at the end of a line they become the note. */
const vagueAmount = /\s+(do smaku|wg uznania|według uznania|opcjonalnie|do podania|do dekoracji)$/i;
/** Only in recipe lines: what the ingredient is for ("olej do smażenia"). */
const recipeUse = /\s+(do smażenia|do posypania|do posmarowania|do skropienia|do obtoczenia|do wysmarowania formy)$/i;
/** Amounts written as words in cookbooks: "pół szklanki mleka", "półtorej szklanki wody", "ćwierć kostki masła". */
const wordAmounts: Record<string, number> = { "pół": 0.5, "ćwierć": 0.25, "półtora": 1.5, "półtorej": 1.5 };
/**
 * "2 i pół szklanki", "1 i ćwierć kostki": a whole number joined with a word fraction, read after the number.
 * Not "2 i pół na pół".
 */
const andWordFraction = /^i\s+(pół|ćwierć)\s+(?!na\s)(?=\p{L})/iu;
// Not "pół na pół" (a product, not half of something).
const wordAmount = new RegExp(String.raw`^(${Object.keys(wordAmounts).join("|")})\s+(?!na\s)(?=\p{L})`, "iu");
/** "ok. 200 g sera": an approximate amount is still the amount; "około" goes to the note. */
const approximate = new RegExp(String.raw`^(?:ok\.|około)\s*(?=[\d${fractionChars}]|(?:${Object.keys(wordAmounts).join("|")})\s)`, "iu");
/** Size words between an amount and a unit: "1 płaska łyżeczka", "2 czubate łyżki"; they become the note. */
const unitModifiers = new Set([
  "płaska", "płaskie", "płaskiej", "płaskich", "czubata", "czubate", "czubatej", "czubatych", "kopiasta", "kopiaste", "kopiastych",
  "pełna", "pełne", "pełnej", "pełnych", "niepełna", "niepełne", "niepełnej", "niepełnych", "duża", "duże", "dużej", "dużych",
  "mała", "małe", "małej", "małych",
].map(itemNameKey));
/** Words after which a trailing number is part of the name: "mąka typ 650", "ser nr 5". */
const numberedName = /\s(typ|typu|nr|numer|rozmiar|klasa|klasy)$/i;

function firstNoteComma(text: string): number {
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] !== ",") continue;
    // "0,5 kg" is a number, not a note.
    if (/\d/.test(text[index - 1] ?? "") && /\d/.test(text[index + 1] ?? "")) continue;
    return index;
  }
  return -1;
}

/**
 * Reads one ingredient line. Returns `null` for a blank line (or one that is only a bullet).
 * Leading bullets and numbering ("- ", "• ", "1. ") are dropped. Notes come from brackets ("masło (miękkie)")
 * and from the text after the first comma ("cebula, posiekana"). A unit word without an amount means one of it
 * ("szczypta pieprzu" → 1 szczypta). A word that is not a unit stays in the name ("2 ząbki czosnku").
 */
export function parseIngredientLine(line: string, options?: IngredientParseOptions): ParsedIngredient | null {
  const patterns = options?.preserveInvalidValues ? strictPatterns : lenientPatterns;
  let text = line.normalize("NFC").replace(/\s+/g, " ").trim()
    .replace(patterns.bullet, "")
    .trim();
  if (!text) return null;

  const notes: string[] = [];
  // Brackets side by side leave runs of spaces; on those the patterns below would take quadratic time.
  text = text.replace(/\s*\(([^()]*)\)\s*/g, (_, inner: string) => {
    if (inner.trim()) notes.push(inner.trim());
    return " ";
  }).replace(/\s+/g, " ").trim();
  const comma = firstNoteComma(text);
  if (comma >= 0) {
    const rest = text.slice(comma + 1).trim();
    if (rest) notes.push(rest);
    text = text.slice(0, comma).trim();
  }
  const recipeLine = options?.recipeLine ?? false;
  const vague = text.match(vagueAmount) ?? (recipeLine ? text.match(recipeUse) : null);
  if (vague && vague.index! > 0) {
    notes.unshift(vague[1]);
    text = text.slice(0, vague.index).trim();
  }

  let quantity: number | null = null;
  let unit: IngredientUnit | null = null;
  let name = text;
  // A line without a product ("ok. 5", "1 mała łyżka") falls back to itself, without the recipe-line notes.
  const fallback = { text, notes: [...notes] };

  const approx = recipeLine ? text.match(approximate) : null;
  if (approx) {
    notes.unshift("około");
    text = text.slice(approx[0].length);
  }

  const leading = text.match(patterns.leading);
  const spelled = leading || !recipeLine ? null : text.match(wordAmount);
  if (leading || spelled) {
    quantity = leading ? amountValue(leading[1]) : wordAmounts[spelled![1].toLocaleLowerCase("pl-PL")];
    name = text.slice((leading ?? spelled)![0].length);
    const andWord = recipeLine && leading && /^\d+$/.test(leading[1]) ? name.match(andWordFraction) : null;
    if (andWord) {
      quantity = quantity! + wordAmounts[andWord[1].toLocaleLowerCase("pl-PL")];
      name = name.slice(andWord[0].length);
    }
    // "200g mąki", "2 łyżki oliwy", "1 opak. makaronu", "1 płaska łyżeczka cynamonu"
    const modifier = name.match(/^(\p{L}+)\s+(?=\p{L})/u);
    const afterModifier = recipeLine && modifier && unitModifiers.has(itemNameKey(modifier[1])) ? name.slice(modifier[0].length) : null;
    const word = (afterModifier ?? name).match(/^(\p{L}+\.?)(?:\s+|$)/u);
    const found = word && unitOf(word[1]);
    if (word && found) {
      unit = found.unit;
      quantity = quantity === null ? null : quantity * found.factor;
      if (afterModifier !== null) notes.push(modifier![1]);
      name = (afterModifier ?? name).slice(word[0].length);
    }
  } else {
    const word = text.match(/^(\p{L}+\.?)\s+/u);
    const found = word && unitOf(word[1]);
    const trailing = text.match(patterns.trailing);
    if (word && found) {
      // "szczypta pieprzu", "łyżka masła"
      unit = found.unit;
      quantity = found.factor;
      name = text.slice(word[0].length);
    } else if (trailing && !numberedName.test(text.slice(0, trailing.index))) {
      const trailingUnit = trailing[2] ? unitOf(trailing[2]) : undefined;
      // A trailing word that is not a unit ("2 sztuki"-like words aside) means the number belongs to the name.
      if (!trailing[2] || trailingUnit) {
        quantity = amountValue(trailing[1]);
        if (trailingUnit && quantity !== null) {
          unit = trailingUnit.unit;
          quantity *= trailingUnit.factor;
        }
        name = text.slice(0, trailing.index);
      }
    }
  }

  if (!options?.preserveInvalidValues && quantity !== null && !(Number.isFinite(quantity) && quantity > 0)) quantity = null;
  if (quantity !== null) quantity = Math.round(quantity * 1000) / 1000;
  name = name.trim();
  if (!name && !options?.preserveInvalidValues) {
    return { quantity: null, unit: null, name: fallback.text, note: fallback.notes.join(", ") || null };
  }
  return { quantity, unit, name, note: notes.join(", ") || null };
}

/** Every non-blank line of a pasted ingredient list. */
export function parseIngredientList(text: string, options?: IngredientParseOptions): ParsedIngredient[] {
  return text.split(/\r?\n/).map((line) => parseIngredientLine(line, options)).filter((item) => item !== null);
}

/** Units weighed or measured finely enough that a fraction of one is noise. */
const wholeUnits = new Set<IngredientUnit>(["g", "ml"]);

/** Rounds a scaled amount: grams and millilitres to whole numbers, everything else to two decimals, never to zero. */
export function roundQuantity(quantity: number, unit: IngredientUnit | null): number {
  const step = unit && wholeUnits.has(unit) ? 1 : 0.01;
  const rounded = Math.round(quantity / step) * step;
  return quantity > 0 ? Math.max(Number(rounded.toFixed(2)), step) : Number(rounded.toFixed(2));
}

/**
 * Ingredients for `toServings` instead of `fromServings`. Unspecified amounts stay unspecified.
 * Throws for a non-positive or non-finite serving count.
 */
export function scaleIngredients<T extends { quantity: number | null; unit: IngredientUnit | null }>(
  items: readonly T[], fromServings: number, toServings: number,
): T[] {
  for (const servings of [fromServings, toServings]) {
    if (!Number.isFinite(servings) || servings <= 0) throw new RangeError("Liczba porcji musi być dodatnia.");
  }
  const factor = toServings / fromServings;
  return items.map((item) => item.quantity === null ? { ...item } : { ...item, quantity: roundQuantity(item.quantity * factor, item.unit) });
}

/** Short forms that read right after any number, so no inflection is needed: "2 łyż.", "½ szkl.". */
export const unitAbbreviations: Record<IngredientUnit, string> = {
  szt: "szt.", g: "g", kg: "kg", ml: "ml", l: "l", lyzka: "łyż.", lyzeczka: "łyżecz.", szklanka: "szkl.", opak: "opak.", szczypta: "szczypta",
};

/** Spoons, glasses and pieces are counted in halves and quarters, so those read as fractions. */
const fractionUnits = new Set<IngredientUnit | null>([null, "szt", "lyzka", "lyzeczka", "szklanka", "opak", "szczypta"]);
const fractionGlyphs: [number, string][] = [[1 / 4, "¼"], [1 / 3, "⅓"], [1 / 2, "½"], [2 / 3, "⅔"], [3 / 4, "¾"]];
const decimalFormat = new Intl.NumberFormat("pl-PL", { maximumFractionDigits: 2, useGrouping: false });
/** Metric units to the gram or millilitre, as stored (`numeric(10,3)`): a weighed 0,535 kg is not 0,54, 0,001 kg not 0. */
const metricFormat = new Intl.NumberFormat("pl-PL", { maximumFractionDigits: 3, useGrouping: false });

/**
 * A quantity for display: "1,5 kg", "0,535 kg", "200 g", "1½ łyż.", "3". Metric units (g, kg, ml, l) show up to three
 * decimals, the rest up to two with fractions ("⅓ szkl."). Without a quantity only the unit is shown ("szczypta"),
 * or nothing.
 */
export function formatQuantity(quantity: number | null, unit: IngredientUnit | null): string {
  const unitText = unit ? unitAbbreviations[unit] : "";
  if (quantity === null) return unitText;
  let number = (fractionUnits.has(unit) ? decimalFormat : metricFormat).format(quantity);
  if (fractionUnits.has(unit)) {
    const whole = Math.floor(quantity);
    const glyph = fractionGlyphs.find(([value]) => Math.abs(quantity - whole - value) < 0.005);
    if (glyph) number = `${whole > 0 ? whole : ""}${glyph[1]}`;
  }
  return unitText ? `${number} ${unitText}` : number;
}

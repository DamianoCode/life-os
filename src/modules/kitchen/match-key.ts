/**
 * A key for "is this ingredient the product in the pantry?" that tolerates Polish inflection: recipes say
 * "200 g mąki", "2 łyżki masła", "3 jajek", the pantry says "mąka", "masło", "jajka". Used ONLY for matching;
 * names shown on screen and written to the shopping list never change.
 *
 * Each word is folded like `itemNameKey` (case, spaces, diacritics), looked up in a short list of irregular forms,
 * then loses one common ending if at least 4 letters remain. Short stems ("ser", "sól", "ryż") rely on the list, so
 * "ser" and "serek", "mak" and "mąka", "mąka" and "makaron" stay apart. Leading measure words ("pół kilo",
 * "ząbki", "pęczek") are dropped. No grammar beyond that: rare forms may still miss, and the recipe's remembered
 * shopping name is the stronger source when it exists.
 */
import { itemNameKey } from "./merge";

/** Irregular or too-short forms of common products → the base form (written naturally, folded on load). */
const irregular: Record<string, string> = {
  cukru: "cukier",
  fety: "feta", fetą: "feta", fetę: "feta",
  jaj: "jajko", jajek: "jajko",
  sera: "ser", serem: "ser", sery: "ser", serów: "ser",
  serka: "serek", serkiem: "serek", serki: "serek", serków: "serek",
  soli: "sól", solą: "sól",
  ryżu: "ryż", ryżem: "ryż",
  mąki: "mąka", mąką: "mąka", mąkę: "mąka",
  czosnku: "czosnek", czosnkiem: "czosnek",
  koperku: "koperek", koperkiem: "koperek",
  bułek: "bułka",
  jabłek: "jabłko",
  marchew: "marchewka", marchwi: "marchewka", marchewek: "marchewka",
};

/** Words that only measure ("pół kilo ziemniaków", "2 ząbki czosnku"); dropped while a product word follows. */
const measureWords = new Set([
  "pół", "ćwierć", "kilo", "kilograma", "ząbek", "ząbki", "ząbków", "pęczek", "pęczki", "pęczka", "garść", "garści",
  "główka", "główki", "kostka", "kostki", "puszka", "puszki", "opakowanie", "opakowania", "plaster", "plastry",
  "plasterki", "plasterków", "listek", "listki", "gałązka", "gałązki", "kawałek", "kawałka", "porcja", "trochę",
].map(itemNameKey));

/** Endings removed from one word, longest first (folded: "ą"/"ę"/"ów" become "a"/"e"/"ow"). "-ek" stays: serek ≠ ser. */
const endings = ["iego", "ego", "emu", "ych", "ami", "ach", "iem", "em", "ow", "om", "ym", "ej", "a", "e", "i", "o", "u", "y"];
const minStem = 4;

const folded = new Map(Object.entries(irregular).map(([form, base]) => [itemNameKey(form), itemNameKey(base)]));

function wordKey(word: string): string {
  const base = folded.get(word) ?? word;
  for (const ending of endings) {
    if (base.endsWith(ending) && base.length - ending.length >= minStem) return base.slice(0, -ending.length);
  }
  return base;
}

/** As `matchKey`, but a measure word stays: where amounts are compared, "2 ząbki czosnku" must not take two whole "czosnek". */
export const inflectionKey = (name: string): string => itemNameKey(name).split(" ").filter(Boolean).map(wordKey).join(" ");

/** The inflection-tolerant comparison key of a product name: "200 g sera żółtego" and "ser żółty" share it. */
export function matchKey(name: string): string {
  const words = itemNameKey(name).split(" ").filter(Boolean);
  while (words.length > 1 && measureWords.has(words[0])) words.shift();
  return words.map(wordKey).join(" ");
}

export { endings as inflectionEndings };

/**
 * The other forms one folded word may have in a text, for searching: the listed irregular ones ("maka" → "maki") and the
 * stem that takes `inflectionEndings` ("mleko" → "mlek"). No stem when the word is too short to lose anything.
 */
export function wordForms(word: string): { listed: string[]; stem: string | null } {
  const base = folded.get(word) ?? word;
  const listed = [base, ...[...folded].filter(([, other]) => other === base).map(([form]) => form)].filter((form) => form !== word);
  const stem = wordKey(word);
  return { listed: [...new Set(listed)], stem: stem.length >= minStem ? stem : null };
}

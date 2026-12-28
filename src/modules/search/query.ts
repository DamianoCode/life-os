/**
 * What was typed, turned into patterns, and everything done with them outside the database: matching, ranking, marking.
 * The database gets the same patterns (`sql.ts`), so both sides agree. Pure; runs on the server.
 *
 * A text is compared folded: lower case, no diacritics. Each word must be somewhere in the thing, as written (also inside
 * a word) or in another Polish form of it, which counts only as a whole word: "mąki" finds "mąka", not "makaron".
 */
import { inflectionEndings, wordForms } from "../kitchen/match-key";
import { searchTextMaxLength, type Marked } from "./types";

export type AmountRange = { from: bigint; to: bigint };
export type SearchWord = {
  text: string;
  /** Regular expression sources for PostgreSQL: anywhere, and at the start of a word. */
  sql: string;
  sqlStart: string;
  pattern: RegExp;
  start: RegExp;
  /** The word read as money, in grosze: "120" is any amount of 120 zł and some grosze. */
  amount: AmountRange | null;
};
export type SearchQuery = {
  /** As typed, with single spaces. */
  text: string;
  folded: string;
  /** `folded` at the start of a title, for PostgreSQL. */
  sqlPrefix: string;
  words: SearchWord[];
  /** The whole text is one amount ("1 200,50 zł"). */
  amount: AmountRange | null;
};

type Folded = { text: string; /** Where each folded character stands in the original. */ at: number[] };

export function fold(text: string): Folded {
  let folded = "";
  const at: number[] = [];
  for (let index = 0; index < text.length; index += 1) {
    const plain = text[index].toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/ł/g, "l");
    for (const character of plain) {
      folded += character;
      for (let unit = 0; unit < character.length; unit += 1) at.push(index);
    }
  }
  return { text: folded, at };
}

/** Letters that fold to a plain one, and the accents some keyboards and files write as separate characters. */
const accented: Record<string, string> = { a: "ąáàâäãå", c: "ćčç", e: "ęéèêëě", i: "íîï", l: "ł", n: "ńñň", o: "óöôòõő", s: "śšş", u: "úüùûůű", y: "ýÿ", z: "żźž" };
/** The Polish ones alone: a pattern with one letter wrong has dozens of variants, and rarer accents would make it slow. */
const polish: Record<string, string> = { a: "ą", c: "ć", e: "ę", l: "ł", n: "ń", o: "ó", s: "ś", z: "żź" };
const combining = "[\u0301\u0307\u0328]?";
const anyLetter = "?";

/**
 * The two dialects of a pattern. In memory the text is folded first. In PostgreSQL folding thousands of notes costs ten
 * times more than matching them, so there the pattern itself allows every case and accent: "l" is `[lLłŁ]`.
 */
const dialects = {
  js: { start: "(?<![a-z0-9])", end: "(?![a-z0-9])", any: "[a-z0-9]", letter: (letter: string, _wild: boolean) => letter },
  sql: {
    start: "\\m", end: "\\M", any: "\\w",
    letter: (letter: string, wild: boolean) => {
      const others = (wild ? polish : accented)[letter] ?? "";
      const both = letter + others;
      return `[${both}${both.toUpperCase()}]${others && !wild ? combining : ""}`;
    },
  },
} as const;
type Dialect = keyof typeof dialects;

/** A folded word as a pattern; `anyLetter` in `wild` words stands for any letter or digit. */
function literal(word: string, dialect: Dialect, wild = false): string {
  const { any, letter } = dialects[dialect];
  return [...word].map((character) => wild && character === anyLetter ? any
    : /\p{L}/u.test(character) ? letter(character, wild) : /\p{N}/u.test(character) ? character : `\\${character}`).join("");
}

/** The word with one letter wrong, missing, extra or swapped with the next; the first letter must be right. */
function oneLetterOff(word: string): string[] {
  const forms = new Set<string>();
  for (let index = 1; index < word.length; index += 1) {
    forms.add(word.slice(0, index) + anyLetter + word.slice(index + 1));
    forms.add(word.slice(0, index) + word.slice(index + 1));
    forms.add(word.slice(0, index) + anyLetter + word.slice(index));
    if (index + 1 < word.length) forms.add(word.slice(0, index) + word[index + 1] + word[index] + word.slice(index + 2));
  }
  return [...forms];
}

const minSimilarLength = 5;
const maxSimilarLength = 12;
const canBeSimilar = (word: string) => word.length >= minSimilarLength && word.length <= maxSimilarLength && /^[a-z]+$/.test(word);

function sources(word: string, similar: boolean, dialect: Dialect) {
  const { start, end } = dialects[dialect];
  if (similar && canBeSimilar(word)) {
    const source = `${start}(?:${oneLetterOff(word).map((form) => literal(form, dialect, true)).join("|")})`;
    return { anywhere: source, atStart: source };
  }
  const written = literal(word, dialect);
  const { listed, stem } = /^[a-z]+$/.test(word) ? wordForms(word) : { listed: [], stem: null };
  const forms = listed.map((form) => literal(form, dialect));
  if (stem) forms.push(`${literal(stem, dialect)}(?:${inflectionEndings.map((ending) => literal(ending, dialect)).join("|")})?`);
  const inflected = forms.length > 0 ? `|${start}(?:${forms.join("|")})${end}` : "";
  return { anywhere: `${written}${inflected}`, atStart: `${start}${written}${inflected}` };
}

function readAmount(text: string): AmountRange | null {
  const match = /^(\d{1,9})(?:[.,](\d{1,2}))?$/.exec(text);
  if (!match) return null;
  const [, whole, fraction = ""] = match;
  const from = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
  return { from, to: from + [99n, 9n, 0n][fraction.length] };
}

const currency = /\s*(?:zł|zl|pln)\.?$/i;
const edges = /^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu;
const maxWords = 8;

/** `null`: too little to search for (under two letters or digits). `similar` allows one wrong letter in longer words. */
export function parseQuery(input: string, { similar = false } = {}): SearchQuery | null {
  const text = input.normalize("NFC").trim().replace(/\s+/g, " ").slice(0, searchTextMaxLength).trim();
  const amount = readAmount(text.replace(currency, "").replace(/(?<=\d) (?=\d{3}(?!\d))/g, ""));
  const all = fold(text).text.split(" ").map((word) => word.replace(edges, "")).filter(Boolean);
  const words = all.filter((word, index) => !(index > 0 && /^(?:zl|pln)$/.test(word) && readAmount(all[index - 1])));
  // "mleko i chleb": single letters say nothing beside real words.
  const telling = words.filter((word) => word.length > 1 || /\d/.test(word));
  const unique = [...new Set(telling)].slice(0, maxWords);
  if (unique.join("").length < 2) return null;
  return {
    text, folded: unique.join(" "), sqlPrefix: `^${literal(unique.join(" "), "sql")}`, amount,
    words: unique.map((word) => {
      const forSql = sources(word, similar, "sql");
      const forJs = sources(word, similar, "js");
      return {
        text: word, sql: forSql.anywhere, sqlStart: forSql.atStart,
        pattern: new RegExp(forJs.anywhere, "g"), start: new RegExp(forJs.atStart), amount: readAmount(word),
      };
    }),
  };
}

/** Whether another try with `similar` could find more. */
export const hasSimilar = (query: SearchQuery) => query.words.some(({ text }) => canBeSimilar(text));

const inRange = (value: bigint | undefined, range: AmountRange | null) => value !== undefined && range !== null && value >= range.from && value <= range.to;
const has = (pattern: RegExp, folded: string) => folded.search(pattern) >= 0;

/**
 * How well something matches, the lowest being best: 0 the title starts with the text (or the exact amount), 1 every word
 * starts a word of the title, 2 every word is in the title, 3 some are only elsewhere. `null`: no match. As in `rankOf` (`sql.ts`).
 */
export function score(query: SearchQuery, title: string, others: readonly (string | null | undefined)[] = [], amount?: bigint): number | null {
  if (inRange(amount, query.amount)) return amount === query.amount!.from ? 0 : 1;
  const foldedTitle = fold(title).text;
  const everything = [foldedTitle, ...others.map((other) => fold(other ?? "").text)].join("\n");
  if (!query.words.every((word) => has(word.pattern, everything) || inRange(amount, word.amount))) return null;
  if (foldedTitle.startsWith(query.folded)) return 0;
  if (query.words.every((word) => has(word.start, foldedTitle))) return 1;
  return query.words.every((word) => has(word.pattern, foldedTitle)) ? 2 : 3;
}

export function mark(query: SearchQuery, text: string): Marked {
  const folded = fold(text);
  const found = query.words.flatMap(({ pattern }) => [...folded.text.matchAll(pattern)].filter(([hit]) => hit.length > 0)
    .map((match): [number, number] => {
      const end = match.index + match[0].length;
      return [folded.at[match.index], end < folded.at.length ? folded.at[end] : text.length];
    })).sort(([left], [right]) => left - right);
  const marks: [number, number][] = [];
  for (const [from, to] of found) {
    const last = marks.at(-1);
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else marks.push([from, to]);
  }
  return { text, marks };
}

/** The amount as shown, marked whole when it is what was searched for. */
export function markAmount(query: SearchQuery, value: bigint, text: string): Marked {
  const found = inRange(value, query.amount) || query.words.some((word) => inRange(value, word.amount));
  return { text, marks: found ? [[0, text.length]] : [] };
}

const snippetLength = 96;
const before = 28;

/** The first line of `fields` with a word that the title does not have, cut around it. */
export function snippet(query: SearchQuery, title: string, fields: readonly (string | null | undefined)[]): Marked | undefined {
  const foldedTitle = fold(title).text;
  const missing = query.words.filter(({ pattern }) => !has(pattern, foldedTitle));
  if (missing.length === 0) return undefined;
  for (const line of fields.flatMap((field) => field?.split(/\r?\n/) ?? [])) {
    const { text, at } = fold(line);
    const found = missing.map(({ pattern }) => text.search(pattern)).filter((index) => index >= 0);
    if (found.length === 0) continue;
    const hit = at[Math.min(...found)];
    let from = hit <= before || line.length <= snippetLength ? 0 : line.lastIndexOf(" ", hit - before) + 1;
    // One word longer than the space before the match.
    if (hit - from > snippetLength / 2) from = hit;
    const cut = line.slice(from, from + snippetLength).trim();
    return mark(query, `${from > 0 ? "…" : ""}${cut}${from + snippetLength < line.length ? "…" : ""}`);
  }
  return undefined;
}

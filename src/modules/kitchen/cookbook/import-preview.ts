/**
 * The preview of a cookbook import: rows to choose from and the body of the save. Pure and client-safe.
 */
import { itemNameKey } from "../merge";
import { cookbookRecipeKeys, type CookbookImportedRecipe, type CookbookSourcePage } from "./import-queue";
import { cookbookRecipeInput } from "./normalize";
import type { CookbookSaveBody } from "./save-input";

export type CookbookPreviewRow = {
  key: string;
  recipe: CookbookImportedRecipe;
  /** "s. 42" (the book's number) or "s. 42 pliku" (the page of the file); `null` without a page. */
  pageLabel: string | null;
};

/** "s. 42" for the book's printed number, "s. 42 pliku" for the page of the file. */
export function cookbookPageLabel(source: CookbookSourcePage | null): string | null {
  if (!source) return null;
  return source.printed ? `s. ${source.page}` : `s. ${source.page} pliku`;
}

export function cookbookPreviewRows(recipes: readonly CookbookImportedRecipe[]): CookbookPreviewRow[] {
  const keys = cookbookRecipeKeys(recipes);
  return recipes.map((recipe, index) => ({ key: keys[index], recipe, pageLabel: cookbookPageLabel(recipe.source) }));
}

/** New recipes start chosen; those the household already has (same title) start unchosen. */
export function defaultCookbookSelection(rows: readonly CookbookPreviewRow[]): Set<string> {
  return new Set(rows.filter(({ recipe }) => recipe.existing === null).map(({ key }) => key));
}

/** Rows whose title (as edited) contains the query, compared without case and Polish diacritics. */
export function filterCookbookRows(
  rows: readonly CookbookPreviewRow[],
  query: string,
  titles: ReadonlyMap<string, string> = new Map(),
): CookbookPreviewRow[] {
  const wanted = itemNameKey(query);
  if (!wanted) return [...rows];
  return rows.filter(({ key, recipe }) => itemNameKey(titles.get(key) ?? recipe.title).includes(wanted));
}

/** The save request for the chosen rows, in book order, with the edited titles. */
export function cookbookSaveBody({ rows, selected, titles, book, householdId, requestKey, allowDuplicates = new Set() }: {
  rows: readonly CookbookPreviewRow[];
  selected: ReadonlySet<string>;
  titles: ReadonlyMap<string, string>;
  book: string;
  householdId: string;
  requestKey: string;
  /** Rows the person chose to save although the household has a recipe of the same title. */
  allowDuplicates?: ReadonlySet<string>;
}): CookbookSaveBody {
  return {
    householdId,
    requestKey,
    book,
    allowDuplicates: rows.filter(({ key }) => selected.has(key) && allowDuplicates.has(key)).map(({ key, recipe }) => titles.get(key) ?? recipe.title),
    recipes: rows.filter(({ key }) => selected.has(key)).map(({ key, recipe }) => {
      const { sourceUrl: _url, sourceBook: _book, sourcePage: _page, ingredients, ...input } = cookbookRecipeInput(recipe);
      return {
        ...input,
        title: titles.get(key) ?? recipe.title,
        sourcePage: recipe.source?.page ?? null,
        sourcePageInFile: recipe.source ? !recipe.source.printed : false,
        ingredients: ingredients.map(({ usuallyAtHome: _home, ...ingredient }) => ingredient),
      };
    }),
  };
}

/** A version-4 UUID without `crypto.randomUUID`, which plain-http addresses on a home network lack. */
export function randomRequestKey(random: (bytes: Uint8Array) => Uint8Array = (bytes) => crypto.getRandomValues(bytes)): string {
  const bytes = random(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

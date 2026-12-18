/**
 * Which fields of "Nowy przepis" a recipe read from a link may fill. Like "Ze zdjęcia" in the budget:
 * a field is filled when it is empty or still holds what the previous read put there; a field the
 * person changed stays as they left it. Values are compared as the form shows them (strings). Pure.
 */
import type { LinkRecipeDraft } from "../../modules/kitchen/link/types";
import { quantityText } from "./recipe-text";

export const linkFields = ["title", "servings", "prepMinutes", "sourceUrl", "instructions", "ingredients"] as const;
export type LinkField = (typeof linkFields)[number];
/** The form's fields as text; `ingredients` is `ingredientRowsKey` of the rows. */
export type LinkSnapshot = Record<LinkField, string>;

export const linkFieldLabels: Record<LinkField, string> = {
  title: "nazwa", servings: "porcje", prepMinutes: "czas", sourceUrl: "źródło", instructions: "przygotowanie", ingredients: "składniki",
};

/** What the empty "Nowy przepis" form shows (4 servings by default). */
export const blankSnapshot: LinkSnapshot = { title: "", servings: "4", prepMinutes: "", sourceUrl: "", instructions: "", ingredients: "[]" };

export type IngredientRowText = { quantity: string; unit: string; name: string; note: string; usuallyAtHome: boolean };

/** The rows that say something, as one comparable string; blank rows do not count. */
export function ingredientRowsKey(rows: readonly IngredientRowText[]): string {
  return JSON.stringify(rows
    .filter((row) => row.name.trim() || row.quantity.trim() || row.note.trim())
    .map((row) => [row.quantity.trim(), row.unit, row.name.trim(), row.note.trim(), row.usuallyAtHome]));
}

/** A row of the read with its shopping name, which the form keeps only while the name stays as read. */
export type DraftRowText = IngredientRowText & { shoppingName: string | null };

export function draftRows(recipe: LinkRecipeDraft): DraftRowText[] {
  return recipe.ingredients.map(({ quantity, unit, name, note, usuallyAtHome, shoppingName }) => ({
    quantity: quantityText(quantity), unit: unit ?? "", name, note: note ?? "", usuallyAtHome, shoppingName,
  }));
}

export function draftSnapshot(recipe: LinkRecipeDraft): LinkSnapshot {
  return {
    title: recipe.title,
    servings: String(recipe.servings),
    prepMinutes: recipe.prepMinutes === null ? "" : String(recipe.prepMinutes),
    sourceUrl: recipe.sourceUrl ?? "",
    instructions: recipe.instructions,
    ingredients: ingredientRowsKey(draftRows(recipe)),
  };
}

const isBlank = (field: LinkField, value: string) => (field === "ingredients" ? value === "[]" : value.trim() === "");

/**
 * `fill`: fields to overwrite with the new read; `kept`: fields the person changed (left alone, named in
 * the message); `filled`: what to remember as "put there by a read" for the next one.
 */
export function planLinkFill(current: LinkSnapshot, previous: LinkSnapshot | null, next: LinkSnapshot) {
  const baseline = previous ?? blankSnapshot;
  const fill: LinkField[] = [];
  const kept: LinkField[] = [];
  for (const field of linkFields) {
    const untouched = current[field] === baseline[field] || isBlank(field, current[field]);
    if (untouched) fill.push(field);
    // Nothing to say when the person already has exactly the read's value.
    else if (current[field] !== next[field]) kept.push(field);
  }
  const filled = { ...baseline };
  for (const field of fill) filled[field] = next[field];
  return { fill, kept, filled };
}

export function linkFillMessage(kept: readonly LinkField[], warnings: number) {
  const check = warnings > 0 ? "Sprawdź je i uwagi przed zapisem." : "Sprawdź je przed zapisem.";
  const keptText = kept.length > 0 ? ` Pola zmienione przez Ciebie zostały bez zmian: ${kept.map((field) => linkFieldLabels[field]).join(", ")}.` : "";
  return `Wypełniono pola z linku. ${check}${keptText}`;
}

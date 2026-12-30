"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { ZodError } from "zod";
import { RowLimitError } from "@/db/row-limit";
import { auth } from "@/lib/auth";
import {
  addRecipeToList, addShoppingItems, clearCheckedItems, deleteShoppingItem, KitchenAccessError, RecipeChangedError,
  setShoppingItemChecked, updateShoppingItem,
} from "./shopping";
import { itemsAccusative, parseShownBought } from "./settlement";
import {
  addTextError, parseRecipeToListForm, parseShoppingCheckForm, parseShoppingEditForm, parseShoppingHouseholdId,
  parseShoppingItemId, parseShoppingTextForm,
} from "./shopping-form";

/** `stale`: "Wyczyść kupione" found other bought items than its confirmation showed and removed nothing. */
export type FormState = { error?: string; notice?: string; clearedCount?: number; stale?: boolean };

const householdUnavailable = "Utracono dostęp do tego gospodarstwa.";
const itemUnavailable = "Ta pozycja jest już niedostępna.";
const plurals = new Intl.PluralRules("pl");

async function currentUserId() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/logowanie");
  return session.user.id;
}

async function applyShoppingChange(operation: () => Promise<FormState>, accessError: string): Promise<FormState> {
  try {
    const state = await operation();
    revalidatePath("/zakupy");
    revalidatePath("/");
    return state;
  } catch (error) {
    if (error instanceof KitchenAccessError) return { error: accessError };
    if (error instanceof RowLimitError) return { error: error.message };
    if (error instanceof ZodError) return { error: "Sprawdź ilości. Łączna ilość pozycji może być zbyt duża." };
    throw error;
  }
}

export async function addShoppingTextAction(_: FormState, form: FormData): Promise<FormState> {
  const userId = await currentUserId();
  const input = parseShoppingTextForm(form);
  if (!input.success) return { error: addTextError };

  const { householdId, items } = input.data;
  return applyShoppingChange(async () => {
    await addShoppingItems(userId, householdId, items);
    return { notice: "Dodano do listy." };
  }, householdUnavailable);
}

export async function addRecipeToListAction(_: FormState, form: FormData): Promise<FormState> {
  const userId = await currentUserId();
  const input = parseRecipeToListForm(form);
  if (!input.success) return { error: "Wybierz składniki i sprawdź liczbę porcji oraz ilości." };

  const { householdId, recipeId, servings, items } = input.data;
  return applyShoppingChange(async () => {
    const added = await addRecipeToList(userId, householdId, recipeId, servings, items).catch((error: unknown) => {
      if (error instanceof RecipeChangedError) return null;
      throw error;
    });
    // Also when nothing was added: the sheet then gets the recipe's new ingredients and trying again works.
    revalidatePath(`/przepisy/${recipeId}`);
    if (!added) return { error: "Ktoś zmienił ten przepis. Nic nie dodano. Sprawdź składniki i ilości, a potem dodaj jeszcze raz." };
    const { recipeTitle, addedCount } = added;
    const plural = plurals.select(addedCount);
    const label = plural === "one" ? "pozycję" : plural === "few" ? "pozycje" : "pozycji";
    return { notice: `Dodano ${addedCount} ${label} z przepisu „${recipeTitle}”.` };
  }, householdUnavailable);
}

export async function setShoppingItemCheckedAction(_: FormState, form: FormData): Promise<FormState> {
  const userId = await currentUserId();
  const input = parseShoppingCheckForm(form);
  if (!input.success) return { error: "Nieprawidłowa zmiana pozycji." };

  return applyShoppingChange(async () => {
    await setShoppingItemChecked(userId, input.data.id, input.data.checked);
    return { notice: "Zapisano zmianę." };
  }, itemUnavailable);
}

export async function updateShoppingItemAction(_: FormState, form: FormData): Promise<FormState> {
  const userId = await currentUserId();
  const input = parseShoppingEditForm(form);
  if (!input.success) return { error: "Sprawdź nazwę, ilość, jednostkę i dział." };

  const { id, ...item } = input.data;
  return applyShoppingChange(async () => {
    await updateShoppingItem(userId, id, item);
    return { notice: "Zapisano zmiany." };
  }, itemUnavailable);
}

export async function deleteShoppingItemAction(_: FormState, form: FormData): Promise<FormState> {
  const userId = await currentUserId();
  const input = parseShoppingItemId(form);
  if (!input.success) return { error: itemUnavailable };

  return applyShoppingChange(async () => {
    await deleteShoppingItem(userId, input.data);
    return { notice: "Usunięto pozycję." };
  }, itemUnavailable);
}

export async function clearCheckedItemsAction(_: FormState, form: FormData): Promise<FormState> {
  const userId = await currentUserId();
  const input = parseShoppingHouseholdId(form);
  if (!input.success) return { error: householdUnavailable };
  const shown = parseShownBought(form);
  if (!shown.success) return { error: "Otwórz ponownie listę zakupów i potwierdź czyszczenie." };

  return applyShoppingChange(async () => {
    const clearedCount = await clearCheckedItems(userId, input.data, shown.data);
    if (clearedCount === "stale") {
      return { error: "Kupione zmieniły się w międzyczasie, więc nic nie usunięto. Sprawdź listę i potwierdź jeszcze raz.", stale: true };
    }
    return { notice: clearedCount > 0 ? `Usunięto z listy ${itemsAccusative(clearedCount)}.` : "Nie było kupionych pozycji do usunięcia.", clearedCount };
  }, householdUnavailable);
}

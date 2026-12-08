"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { ZodError } from "zod";
import { auth } from "../../lib/auth";
import { addShoppingItems, KitchenAccessError } from "../kitchen/shopping";
import {
  parsePantryAdjustForm, parsePantryItemId, parsePantryTextForm, parsePantryToShoppingForm, parsePantryUpdateForm,
} from "./pantry-form";
import {
  addPantryItems, adjustPantryProduct, deletePantryItem,
  PantryAccessError, PantryConflictError, PantryNotFoundError, updatePantryItem,
} from "./service";
import type { PantryLocation } from "./vocabulary";

export type PantryFormState = {
  error?: string;
  notice?: string;
  conflict?: { id: string; quantity: number; location: PantryLocation; expiresOn: string | null; revision: number };
};

const householdUnavailable = "Utracono dostęp do tego gospodarstwa.";
const itemUnavailable = "Ta pozycja jest już niedostępna.";
const invalidAdd = "Wpisz produkt i ilość, np. „jajka 10”.";

async function currentUserId() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/logowanie");
  return session.user.id;
}

async function applyPantryChange(
  operation: () => Promise<PantryFormState>,
  accessError: string,
): Promise<PantryFormState> {
  try {
    const state = await operation();
    revalidatePath("/zapasy");
    revalidatePath("/");
    return state;
  } catch (error) {
    if (error instanceof PantryAccessError || error instanceof KitchenAccessError) return { error: accessError };
    if (error instanceof PantryNotFoundError) return { error: "Tego produktu nie ma już w zapasach." };
    if (error instanceof PantryConflictError) {
      const { id, quantity, location, expiresOn, revision } = error.current;
      return {
        error: "Ktoś zmienił tę partię w międzyczasie. Sprawdź nowe wartości i zapisz ponownie.",
        conflict: { id, quantity, location, expiresOn, revision },
      };
    }
    if (error instanceof ZodError) return { error: "Łączna ilość produktu jest za duża." };
    throw error;
  }
}

export async function addPantryTextAction(_: PantryFormState, form: FormData): Promise<PantryFormState> {
  const userId = await currentUserId();
  const input = parsePantryTextForm(form);
  if (!input.success) return { error: invalidAdd };

  const { householdId, items } = input.data;
  return applyPantryChange(async () => {
    await addPantryItems(userId, householdId, items);
    return { notice: "Dodano do zapasów." };
  }, householdUnavailable);
}

export async function adjustPantryAction(_: PantryFormState, form: FormData): Promise<PantryFormState> {
  const userId = await currentUserId();
  const input = parsePantryAdjustForm(form);
  if (!input.success) return { error: "Sprawdź produkt i wybierz, czy dodać, czy odjąć ilość." };

  const { householdId, ...product } = input.data;
  return applyPantryChange(async () => {
    await adjustPantryProduct(userId, householdId, product);
    return {};
  }, householdUnavailable);
}

export async function updatePantryItemAction(_: PantryFormState, form: FormData): Promise<PantryFormState> {
  const userId = await currentUserId();
  const input = parsePantryUpdateForm(form);
  if (!input.success) return { error: "Sprawdź ilość, miejsce i datę ważności albo otwórz partię ponownie." };

  const { id, ...batch } = input.data;
  return applyPantryChange(async () => {
    await updatePantryItem(userId, id, batch);
    return { notice: "Zapisano zmiany." };
  }, itemUnavailable);
}

export async function deletePantryItemAction(_: PantryFormState, form: FormData): Promise<PantryFormState> {
  const userId = await currentUserId();
  const input = parsePantryItemId(form);
  if (!input.success) return { error: itemUnavailable };

  return applyPantryChange(async () => {
    await deletePantryItem(userId, input.data);
    return { notice: "Usunięto z zapasów." };
  }, itemUnavailable);
}

export async function addPantryToShoppingAction(_: PantryFormState, form: FormData): Promise<PantryFormState> {
  const userId = await currentUserId();
  const input = parsePantryToShoppingForm(form);
  if (!input.success) return { error: "Sprawdź nazwę i jednostkę produktu." };

  const { householdId, ...product } = input.data;
  return applyPantryChange(async () => {
    await addShoppingItems(userId, householdId, [{ ...product, quantity: null }]);
    revalidatePath("/zakupy");
    return { notice: `Dodano „${product.name}” do listy zakupów.` };
  }, householdUnavailable);
}

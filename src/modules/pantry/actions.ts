"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { ZodError } from "zod";
import { RowLimitError } from "../../db/row-limit";
import { auth } from "../../lib/auth";
import { addShoppingItems, KitchenAccessError } from "../kitchen/shopping";
import type { PackageColumns } from "../kitchen/amounts";
import type { IngredientUnit } from "../kitchen/vocabulary";
import {
  parsePantryAdjustForm, parsePantryItemId, parsePantryReviewForm, parsePantryTextForm, parsePantryToShoppingForm,
  parsePantryTransferForm, parsePantryUpdateForm,
} from "./pantry-form";
import {
  addPantryItems, adjustPantryProduct, deletePantryItem,
  PantryAccessError, PantryConflictError, PantryNotFoundError, savePantryReview, updatePantryItem,
} from "./service";
import { PantryTransferStaleError, transferShoppingToPantry } from "./transfer";
import { transferShoppingToPantrySchema } from "./validation";
import type { PantryLocation } from "./vocabulary";

export type PantryFormState = {
  error?: string;
  notice?: string;
  conflict?: PackageColumns & { id: string; quantity: number; location: PantryLocation; expiresOn: string | null; revision: number };
};

export type PantryReviewState = {
  error?: string;
  notice?: string;
  conflicts?: {
    id: string;
    name: string;
    unit: IngredientUnit | null;
    mine: number;
    current: { quantity: number; location: PantryLocation; expiresOn: string | null; revision: number } | null;
  }[];
  requestKey: string;
};

export type PantryTransferState = {
  error?: string;
  notice?: string;
  requestKey: string;
  /** Rows that changed since the sheet showed them: it starts them again from what the list says now. */
  stale?: string[];
};

const householdUnavailable = "Utracono dostęp do tego gospodarstwa.";
const itemUnavailable = "Ta pozycja jest już niedostępna.";
const invalidAdd = "Wpisz produkt i ilość, np. „jajka 10” albo „ryż 2 opak. po 500 g”.";
const plurals = new Intl.PluralRules("pl");

async function currentUserId() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/logowanie");
  return session.user.id;
}

function revalidatePantry() {
  revalidatePath("/zapasy");
  revalidatePath("/zapasy/przeglad");
  revalidatePath("/kalendarz");
  revalidatePath("/");
}

async function applyPantryChange(
  operation: () => Promise<PantryFormState>,
  accessError: string,
): Promise<PantryFormState> {
  try {
    const state = await operation();
    revalidatePantry();
    return state;
  } catch (error) {
    if (error instanceof PantryAccessError || error instanceof KitchenAccessError) return { error: accessError };
    if (error instanceof PantryNotFoundError) return { error: "Tego produktu nie ma już w zapasach." };
    if (error instanceof PantryConflictError) {
      const { id, quantity, packageQuantity, packageUnit, location, expiresOn, revision } = error.current;
      return {
        error: "Ktoś zmienił tę partię w międzyczasie. Sprawdź nowe wartości i zapisz ponownie.",
        conflict: { id, quantity, packageQuantity, packageUnit, location, expiresOn, revision },
      };
    }
    if (error instanceof RowLimitError) return { error: error.message };
    if (error instanceof ZodError) return { error: "Łączna ilość produktu jest za duża." };
    throw error;
  }
}

export async function savePantryReviewAction(prev: PantryReviewState, form: FormData): Promise<PantryReviewState> {
  const userId = await currentUserId();
  const input = parsePantryReviewForm(form);
  if (!input.success) {
    const requestKey = form.get("requestKey");
    return {
      error: "Sprawdź ilości i produkty do dodania albo otwórz przegląd ponownie.",
      requestKey: typeof requestKey === "string" ? requestKey : prev.requestKey,
    };
  }

  const { householdId, ...review } = input.data;
  try {
    const { saved, conflicts, replayed } = await savePantryReview(userId, householdId, review);
    revalidatePantry();
    const requestKey = randomUUID();
    if (replayed) return { notice: "Ten przegląd był już zapisany.", requestKey };
    if (conflicts.length > 0) {
      const byId = new Map(conflicts.map((conflict) => [conflict.id, conflict]));
      return {
        error: "Część pozycji zmienił ktoś inny. Sprawdź je i zapisz ponownie.",
        conflicts: review.changes.flatMap(({ id, quantity: mine }) => {
          const conflict = byId.get(id);
          if (!conflict) return [];
          const { current } = conflict;
          return [{
            id, mine,
            name: current?.name ?? "Usunięta partia",
            unit: current?.unit ?? null,
            current: current && {
              quantity: current.quantity, location: current.location, expiresOn: current.expiresOn, revision: current.revision,
            },
          }];
        }),
        requestKey,
      };
    }

    const plural = plurals.select(saved);
    const changes = plural === "one" ? "zmianę" : plural === "few" ? "zmiany" : "zmian";
    return { notice: `Zapisano przegląd: ${saved} ${changes}.`, requestKey };
  } catch (error) {
    if (error instanceof PantryAccessError) return { error: householdUnavailable, requestKey: review.requestKey };
    if (error instanceof RowLimitError) return { error: error.message, requestKey: review.requestKey };
    if (error instanceof ZodError) return { error: "Łączna ilość produktu jest za duża.", requestKey: review.requestKey };
    throw error;
  }
}

export async function transferToPantryAction(prev: PantryTransferState, form: FormData): Promise<PantryTransferState> {
  const userId = await currentUserId();
  const input = parsePantryTransferForm(form);
  if (!input.success) {
    const key = transferShoppingToPantrySchema.shape.requestKey.safeParse(form.get("requestKey"));
    return {
      error: "Wybierz kupione pozycje i sprawdź ich ilości, jednostki, wielkość opakowań, daty ważności i miejsca.",
      requestKey: key.data ?? prev.requestKey,
    };
  }

  const { householdId, ...transfer } = input.data;
  try {
    const { added, replayed } = await transferShoppingToPantry(userId, householdId, transfer);
    revalidatePath("/zakupy");
    revalidatePantry();
    const requestKey = randomUUID();
    if (replayed) return { notice: "To przeniesienie było już zapisane.", requestKey };

    const plural = plurals.select(added);
    const label = plural === "one" ? "pozycję" : plural === "few" ? "pozycje" : "pozycji";
    return { notice: `Przeniesiono ${added} ${label} do zapasów.`, requestKey };
  } catch (error) {
    if (error instanceof PantryAccessError) {
      return { error: "Wybrane pozycje są już niedostępne. Odśwież listę zakupów.", requestKey: transfer.requestKey };
    }
    if (error instanceof PantryTransferStaleError) {
      // The list as it is now comes with this answer; the sheet takes these rows' new suggestions.
      revalidatePath("/zakupy");
      const names = error.items.map(({ name }) => `„${name}”`).join(", ");
      return {
        error: `Ktoś zmienił w międzyczasie: ${names}. Nic nie przeniesiono. Sprawdź podpowiedzi i przenieś jeszcze raz.`,
        requestKey: transfer.requestKey,
        stale: error.items.map(({ id }) => id),
      };
    }
    if (error instanceof RowLimitError) return { error: error.message, requestKey: transfer.requestKey };
    if (error instanceof ZodError) return { error: "Łączna ilość produktu jest za duża.", requestKey: transfer.requestKey };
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
  if (!input.success) return { error: "Sprawdź ilość, wielkość opakowania z jednostką, miejsce i datę ważności albo otwórz partię ponownie." };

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

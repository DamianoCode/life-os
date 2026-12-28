"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { RowLimitError } from "@/db/row-limit";
import { auth } from "@/lib/auth";
import { KitchenAccessError } from "../access";
import { shopNameMax } from "./shops";
import { correctShop, deletePrice, joinProducts, renameProduct, splitName } from "./service";
import { pricesHref } from "./href";

export type PriceFormState = { error?: string; notice?: string };

const unavailable = "Tego wpisu już nie ma. Odśwież stronę.";
const id = z.uuid();
const text = (max: number) => z.string().trim().min(1).max(max);

/** Runs a change of the product in the form's `productId` and says what happened. */
async function change(form: FormData, operation: (userId: string, productId: string) => Promise<PriceFormState>): Promise<PriceFormState> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/logowanie");
  const productId = id.safeParse(form.get("productId"));
  if (!productId.success) return { error: unavailable };
  try {
    const state = await operation(session.user.id, productId.data);
    if (!state.error) {
      revalidatePath("/zakupy/ceny");
      revalidatePath(`/zakupy/ceny/${productId.data}`);
      revalidatePath("/zakupy");
    }
    return state;
  } catch (error) {
    if (error instanceof KitchenAccessError) return { error: unavailable };
    if (error instanceof RowLimitError) return { error: error.message };
    throw error;
  }
}

export async function renameProductAction(_: PriceFormState, form: FormData): Promise<PriceFormState> {
  return change(form, async (userId, productId) => {
    const name = text(120).regex(/\p{L}/u).safeParse(form.get("name"));
    if (!name.success) return { error: "Wpisz nazwę, najwyżej 120 znaków." };
    const result = await renameProduct(userId, productId, name.data);
    return result.status === "taken"
      ? { error: `Produkt „${result.name}” już jest. Jeśli to to samo, użyj „Połącz”.` }
      : { notice: "Zapisano nazwę." };
  });
}

export async function joinProductsAction(_: PriceFormState, form: FormData): Promise<PriceFormState> {
  return change(form, async (userId, productId) => {
    const other = id.safeParse(form.get("otherId"));
    if (!other.success) return { error: "Wybierz produkt z listy." };
    const { name, otherName } = await joinProducts(userId, productId, other.data);
    return { notice: `„${otherName}” to teraz „${name}”, także na następnych paragonach.` };
  });
}

export async function splitNameAction(_: PriceFormState, form: FormData): Promise<PriceFormState> {
  return change(form, async (userId, productId) => {
    const nameKey = text(240).safeParse(form.get("nameKey"));
    if (!nameKey.success) return { error: unavailable };
    const { name } = await splitName(userId, productId, nameKey.data);
    return { notice: `„${name}” jest znowu osobnym produktem.` };
  });
}

export async function deletePriceAction(_: PriceFormState, form: FormData): Promise<PriceFormState> {
  let last = false;
  const state = await change(form, async (userId, productId) => {
    const entry = id.safeParse(form.get("entryId"));
    if (!entry.success) return { error: unavailable };
    ({ last } = await deletePrice(userId, productId, entry.data));
    return { notice: "Usunięto cenę. Wydatek został bez zmian." };
  });
  // The product's page goes with its last price.
  const household = form.get("householdId");
  if (last) redirect(pricesHref(typeof household === "string" ? household : undefined));
  return state;
}

export async function correctShopAction(_: PriceFormState, form: FormData): Promise<PriceFormState> {
  return change(form, async (userId, productId) => {
    const expenseId = id.safeParse(form.get("expenseId"));
    const shop = text(shopNameMax).regex(/[\p{L}\p{N}]/u).safeParse(form.get("shop"));
    if (!expenseId.success) return { error: unavailable };
    if (!shop.success) return { error: `Wpisz nazwę sklepu, najwyżej ${shopNameMax} znaków.` };
    await correctShop(userId, productId, expenseId.data, shop.data, form.get("always") !== null);
    return { notice: "Zapisano sklep." };
  });
}

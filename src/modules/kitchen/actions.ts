"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { RowLimitError } from "@/db/row-limit";
import { auth } from "@/lib/auth";
import { parseRecipeForm, type RecipeFieldErrors } from "./recipe-form";
import { createRecipe, deleteRecipe, getRecipe, KitchenAccessError, updateRecipe } from "./recipes";
import { householdIdSchema } from "./validation";

export type FormState = { error?: string; notice?: string; fieldErrors?: RecipeFieldErrors };

const targetSchema = z.object({ id: z.uuid(), householdId: householdIdSchema });
const recipeUnavailable = "Ten przepis jest już niedostępny.";
const householdUnavailable = "Utracono dostęp do tego gospodarstwa.";
const fixFields = "Popraw zaznaczone pola.";

async function currentUserId() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/logowanie");
  return session.user.id;
}

async function requireRecipeHousehold(userId: string, id: string, householdId: string) {
  const recipe = await getRecipe(userId, id);
  if (recipe.householdId !== householdId) throw new KitchenAccessError();
}

function revalidateRecipes(id: string) {
  revalidatePath("/przepisy");
  revalidatePath(`/przepisy/${id}`);
  revalidatePath("/kalendarz");
  revalidatePath("/");
}

export async function createRecipeAction(_: FormState, form: FormData): Promise<FormState> {
  const userId = await currentUserId();
  const household = householdIdSchema.safeParse(form.get("householdId"));
  if (!household.success) return { error: householdUnavailable };
  const input = parseRecipeForm(form);
  if (!input.success) return { error: fixFields, fieldErrors: input.fieldErrors };

  let id: string;
  try {
    id = await createRecipe(userId, household.data, input.data);
  } catch (error) {
    if (error instanceof KitchenAccessError) return { error: householdUnavailable };
    if (error instanceof RowLimitError) return { error: error.message };
    throw error;
  }
  revalidateRecipes(id);
  redirect(`/przepisy/${id}?dom=${encodeURIComponent(household.data)}`);
}

export async function updateRecipeAction(_: FormState, form: FormData): Promise<FormState> {
  const userId = await currentUserId();
  const target = targetSchema.safeParse({ id: form.get("id"), householdId: form.get("householdId") });
  if (!target.success) return { error: recipeUnavailable };
  const input = parseRecipeForm(form);
  if (!input.success) return { error: fixFields, fieldErrors: input.fieldErrors };

  const { id, householdId } = target.data;
  try {
    await requireRecipeHousehold(userId, id, householdId);
    await updateRecipe(userId, id, input.data);
  } catch (error) {
    if (error instanceof KitchenAccessError) return { error: recipeUnavailable };
    throw error;
  }
  revalidateRecipes(id);
  redirect(`/przepisy/${id}?dom=${encodeURIComponent(householdId)}`);
}

export async function deleteRecipeAction(_: FormState, form: FormData): Promise<FormState> {
  const userId = await currentUserId();
  const target = targetSchema.safeParse({ id: form.get("id"), householdId: form.get("householdId") });
  if (!target.success) return { error: recipeUnavailable };

  const { id, householdId } = target.data;
  try {
    await requireRecipeHousehold(userId, id, householdId);
    await deleteRecipe(userId, id);
  } catch (error) {
    if (error instanceof KitchenAccessError) return { error: recipeUnavailable };
    throw error;
  }
  revalidateRecipes(id);
  redirect(`/przepisy?dom=${encodeURIComponent(householdId)}`);
}

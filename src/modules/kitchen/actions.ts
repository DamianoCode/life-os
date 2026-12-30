"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { RowLimitError } from "@/db/row-limit";
import { auth } from "@/lib/auth";
import { readPhoto, readPhotoChange } from "./photo/form";
import { addRecipePhoto } from "./photo/service";
import { parseRecipeForm, type RecipeFieldErrors } from "./recipe-form";
import { createRecipe, deleteRecipe, getRecipe, KitchenAccessError, updateRecipe } from "./recipes";
import { householdIdSchema } from "./validation";

export type FormState = { error?: string; notice?: string; fieldErrors?: RecipeFieldErrors & { photo?: string } };

const targetSchema = z.object({ id: z.uuid(), householdId: householdIdSchema });
const recipeUnavailable = "Ten przepis jest już niedostępny.";
const householdUnavailable = "Utracono dostęp do tego gospodarstwa.";
const fixFields = "Popraw zaznaczone pola.";

async function currentUserId() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/logowanie");
  return session.user.id;
}

/** The recipe's fields and its photo, both checked, so one answer names everything there is to correct. */
async function readRecipeForm(form: FormData) {
  const [input, photo] = [parseRecipeForm(form), await readPhotoChange(form)];
  if (input.success && photo.success) return { success: true, data: input.data, photo: photo.data } as const;
  const fieldErrors = { ...(input.success ? {} : input.fieldErrors), ...(photo.success ? {} : { photo: photo.error }) };
  return { success: false, state: { error: fixFields, fieldErrors } satisfies FormState } as const;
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
  const input = await readRecipeForm(form);
  if (!input.success) return input.state;

  let id: string;
  try {
    id = await createRecipe(userId, household.data, input.data, input.photo);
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
  const input = await readRecipeForm(form);
  if (!input.success) return input.state;

  const { id, householdId } = target.data;
  try {
    await requireRecipeHousehold(userId, id, householdId);
    await updateRecipe(userId, id, input.data, input.photo);
  } catch (error) {
    if (error instanceof KitchenAccessError) return { error: recipeUnavailable };
    if (error instanceof RowLimitError) return { error: error.message };
    throw error;
  }
  revalidateRecipes(id);
  redirect(`/przepisy/${id}?dom=${encodeURIComponent(householdId)}`);
}

/** "Dodaj zdjęcie" on the page of a recipe without one: saves at once. */
export async function addRecipePhotoAction(_: FormState, form: FormData): Promise<FormState> {
  const userId = await currentUserId();
  const target = targetSchema.safeParse({ id: form.get("id"), householdId: form.get("householdId") });
  if (!target.success) return { error: recipeUnavailable };
  const photo = await readPhoto(form);
  if (!photo.success) return { error: photo.error };

  const { id, householdId } = target.data;
  let added: boolean;
  try {
    added = await addRecipePhoto(userId, id, householdId, photo.data);
  } catch (error) {
    if (error instanceof KitchenAccessError) return { error: recipeUnavailable };
    if (error instanceof RowLimitError) return { error: error.message };
    throw error;
  }
  revalidateRecipes(id);
  return added ? { notice: "Dodano zdjęcie." } : { error: "Ktoś właśnie dodał zdjęcie do tego przepisu. Zmienisz je w „Edytuj”." };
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

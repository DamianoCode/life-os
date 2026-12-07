import { notFound } from "next/navigation";
import { z } from "zod";
import { getRecipe, KitchenAccessError } from "@/modules/kitchen/recipes";

/** The recipe, or the 404 page when the id is malformed, the recipe is gone or belongs to another household. */
export async function loadRecipe(userId: string, id: string) {
  if (!z.uuid().safeParse(id).success) notFound();
  try {
    return await getRecipe(userId, id);
  } catch (error) {
    if (error instanceof KitchenAccessError) notFound();
    throw error;
  }
}

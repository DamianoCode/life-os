import { eq } from "drizzle-orm";
import type { AppTransaction } from "../../../db/database";
import { recipePhotos, recipes } from "../../../db/kitchen-schema";
import { asKitchenUser, KitchenAccessError } from "../access";
import type { PhotoChange, RecipePhoto } from "./form";
import type { PhotoSize } from "./href";

/**
 * Applies the form's choice to a recipe the transaction has already locked (or has just made). The last step of a save, as
 * it may wait for the household's other photo. A photo is replaced by a new row, so its id changes with it.
 */
export async function changePhotoInTx(tx: AppTransaction, recipe: { id: string; householdId: string }, change: PhotoChange) {
  if (change.kind === "keep") return;
  await tx.delete(recipePhotos).where(eq(recipePhotos.recipeId, recipe.id));
  if (change.kind === "set") await tx.insert(recipePhotos).values({ ...change.photo, recipeId: recipe.id, householdId: recipe.householdId });
}

/**
 * "Dodaj zdjęcie" on the recipe's page. `false`: someone was faster and the recipe has a photo, which stays. When it is this
 * very photo, an earlier try has saved it and only its answer was lost.
 */
export function addRecipePhoto(userId: string, recipeId: string, householdId: string, photo: RecipePhoto): Promise<boolean> {
  return asKitchenUser(userId, async (tx) => {
    const [recipe] = await tx.select({ id: recipes.id, householdId: recipes.householdId }).from(recipes).where(eq(recipes.id, recipeId)).for("no key update");
    if (recipe?.householdId !== householdId) throw new KitchenAccessError();
    const [present] = await tx.select({ photo: recipePhotos.photo }).from(recipePhotos).where(eq(recipePhotos.recipeId, recipeId));
    if (present) return present.photo.equals(photo.photo);
    await changePhotoInTx(tx, recipe, { kind: "set", photo });
    return true;
  });
}

/**
 * Which photo each recipe of the household has, by the recipe's id. For whole lists: one small query of its own is cheaper
 * than the id joined to every row (with 1000 recipes and photos "Z tego, co mam" took 10 ms longer with the join, 3 ms with this).
 */
export async function readPhotoIds(tx: AppTransaction, householdId: string): Promise<ReadonlyMap<string, string>> {
  const rows = await tx.select({ recipeId: recipePhotos.recipeId, id: recipePhotos.id }).from(recipePhotos).where(eq(recipePhotos.householdId, householdId));
  return new Map(rows.map(({ recipeId, id }) => [recipeId, id]));
}

/** The bytes of a photo; `null` for an unknown id and for anyone outside the recipe's household (row-level security). */
export function readRecipePhoto(userId: string, photoId: string, size: PhotoSize): Promise<Buffer | null> {
  return asKitchenUser(userId, async (tx) => {
    const [row] = await tx.select({ bytes: size === "duze" ? recipePhotos.photo : recipePhotos.thumbnail }).from(recipePhotos).where(eq(recipePhotos.id, photoId));
    return row?.bytes ?? null;
  });
}

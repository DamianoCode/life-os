import { z } from "zod";
import type { StockBatch } from "./amounts";
import type { RecipeDetail } from "./recipes";

export type RecipePreview = Pick<RecipeDetail, "servings" | "prepMinutes" | "instructions"> & {
  ingredients: Pick<RecipeDetail["ingredients"][number], "id" | "quantity" | "unit" | "name" | "shoppingName" | "note" | "usuallyAtHome">[];
  /** The pantry's batches of these products and its address; missing when the pantry is not in use. */
  pantry?: { stock: StockBatch[]; href: string };
};

export type PreviewDeps = {
  userId: (headers: Headers) => Promise<string | null>;
  /** `null` when the recipe does not exist or this person has no access to it. */
  read: (userId: string, recipeId: string) => Promise<{ recipe: RecipeDetail; pantry: RecipePreview["pantry"] } | null>;
};

const answer = (status: number, body: object) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });

/**
 * `GET /przepisy/<id>/podglad`: what the meal plan shows of a recipe without leaving the week. One answer for an unknown
 * id and somebody else's recipe, as on the recipe's page.
 */
export async function handleRecipePreviewGet(request: Request, { id }: { id: string }, { userId, read }: PreviewDeps): Promise<Response> {
  const user = await userId(request.headers);
  if (!user) return answer(401, {});
  const found = z.uuid().safeParse(id).success ? await read(user, id) : null;
  if (!found) return answer(404, {});
  const { servings, prepMinutes, instructions, ingredients } = found.recipe;
  return answer(200, {
    servings, prepMinutes, instructions,
    ingredients: ingredients.map(({ id: key, quantity, unit, name, shoppingName, note, usuallyAtHome }) => ({ id: key, quantity, unit, name, shoppingName, note, usuallyAtHome })),
    pantry: found.pantry,
  } satisfies RecipePreview);
}

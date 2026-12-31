import { auth } from "@/lib/auth";
import { handleRecipePreviewGet } from "@/modules/kitchen/preview";
import { getRecipe, KitchenAccessError } from "@/modules/kitchen/recipes";
import { recipePantry } from "../../../_recipes/recipe-pantry";

/** The recipe for the meal plan's drawer. A Route Handler, not a Server Action: it only reads and can be cancelled. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handleRecipePreviewGet(request, await params, {
    userId: async (headers) => (await auth.api.getSession({ headers }))?.user.id ?? null,
    read: async (userId, id) => {
      try {
        const recipe = await getRecipe(userId, id);
        return { recipe, pantry: await recipePantry(userId, recipe) };
      } catch (error) {
        if (error instanceof KitchenAccessError) return null;
        throw error;
      }
    },
  });
}

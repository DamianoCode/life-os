import { auth } from "@/lib/auth";
import { handleRecipePreviewGet } from "@/modules/kitchen/preview";
import { getRecipe, KitchenAccessError } from "@/modules/kitchen/recipes";

/** The recipe for the meal plan's drawer. A Route Handler, not a Server Action: it only reads and can be cancelled. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handleRecipePreviewGet(request, await params, {
    userId: async (headers) => (await auth.api.getSession({ headers }))?.user.id ?? null,
    read: (userId, id) => getRecipe(userId, id).catch((error: unknown) => {
      if (error instanceof KitchenAccessError) return null;
      throw error;
    }),
  });
}

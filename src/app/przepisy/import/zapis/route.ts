import { revalidatePath } from "next/cache";
import { auth } from "@/lib/auth";
import { saveCookbookImport } from "@/modules/kitchen/cookbook/save";
import { KitchenAccessError } from "@/modules/kitchen/recipes";
import { handleCookbookSavePost } from "@/modules/kitchen/cookbook/save-http";

/**
 * Saves the recipes chosen in the cookbook import preview, all or none, once per request key.
 * The PDF never reaches the server: only the recipes the person chose.
 */
export async function POST(request: Request) {
  return handleCookbookSavePost(request, {
    userId: async (headers) => (await auth.api.getSession({ headers }))?.user.id ?? null,
    save: async (userId, input) => {
      const result = await saveCookbookImport(userId, input).catch((error: unknown) => {
        if (error instanceof KitchenAccessError) return null;
        throw error;
      });
      if (!result) return null;
      if (result.kind === "saved" && !result.replayed) {
        revalidatePath("/przepisy");
        revalidatePath("/jadlospis");
      }
      return result;
    },
  });
}

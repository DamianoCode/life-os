import { auth } from "@/lib/auth";
import { handlePhotoGet } from "@/modules/kitchen/photo/http";
import { readRecipePhoto } from "@/modules/kitchen/photo/service";

/** A recipe's photo (`duze`) or its thumbnail (`male`), for the members of its household. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string; size: string }> }) {
  return handlePhotoGet(request, await params, {
    userId: async (headers) => (await auth.api.getSession({ headers }))?.user.id ?? null,
    read: readRecipePhoto,
  });
}

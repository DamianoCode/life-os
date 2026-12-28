import { revalidatePath } from "next/cache";
import { auth } from "@/lib/auth";
import { handleCaptureSavePost } from "@/modules/capture/save-http";
import { saveCaptureEntries } from "@/modules/capture/save";
import type { SavedKind } from "@/modules/capture/protocol";

const screens: Record<SavedKind, string> = { task: "/zadania", event: "/kalendarz", expense: "/budzet", pantry: "/zapasy" };

/**
 * Saves the checked entries of "Dodaj cokolwiek". A Route Handler, not a Server Action: a draft on a phone may outlive a
 * deployment, and action identifiers do not.
 */
export async function POST(request: Request) {
  return handleCaptureSavePost(request, {
    userId: async (headers) => (await auth.api.getSession({ headers }))?.user.id ?? null,
    save: (userId, entries) => saveCaptureEntries(userId, entries),
    onSaved: (kinds) => {
      for (const kind of kinds) revalidatePath(screens[kind]);
      revalidatePath("/kalendarz");
      revalidatePath("/");
    },
  });
}

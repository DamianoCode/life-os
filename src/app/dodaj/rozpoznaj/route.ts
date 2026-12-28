import { auth } from "@/lib/auth";
import { createAiProvider } from "@/modules/ai/config";
import { captureLimits } from "@/modules/capture/rate-limit";
import { handleCaptureReadPost } from "@/modules/capture/read-http";

/**
 * Reads the text of "Dodaj cokolwiek" with AI into proposals; saves nothing. A Route Handler, not a Server Action: up to
 * 15 s of waiting must not hold up the page's other actions, and closing the sheet stops it.
 */
export async function POST(request: Request) {
  return handleCaptureReadPost(request, {
    userId: async (headers) => (await auth.api.getSession({ headers }))?.user.id ?? null,
    provider: () => createAiProvider(),
    limits: captureLimits,
  });
}

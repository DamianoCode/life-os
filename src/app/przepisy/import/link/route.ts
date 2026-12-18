import { sql } from "drizzle-orm";
import { asUser } from "@/db/database";
import { auth } from "@/lib/auth";
import { fetchPublicPage } from "@/lib/safe-fetch";
import { createAiProvider } from "@/modules/ai/config";
import { createLinkAi } from "@/modules/kitchen/link/ai-reader";
import { handleRecipeLinkPost } from "@/modules/kitchen/link/http";
import { linkAiLimits, linkInFlight, linkLimits } from "@/modules/kitchen/link/rate-limit";
import { recipePageReaders } from "@/modules/kitchen/link/readers";
import { findRecipeLinkMatches, KitchenAccessError } from "@/modules/kitchen/recipes";

async function isActiveMember(userId: string, householdId: string) {
  return asUser(userId, async (tx) => {
    const { rows } = await tx.execute<{ member: boolean }>(sql`select public.is_household_member(${householdId}) as member`);
    return rows[0]?.member === true;
  }, { accessMode: "read only" });
}

/**
 * Reads a recipe from a link for "Nowy przepis" ("Przepis z linku"). It saves nothing: the person checks
 * the filled form and saves it as usual. The page is fetched by `fetchPublicPage` (public addresses only)
 * and is neither stored nor logged. With an AI provider configured, a page without schema.org data is read
 * by AI (its main text goes to the provider) and a recipe with that data gets shopping names (only the
 * ingredients' names go). A Route Handler, not a Server Action: a fetch takes up to 10 s and an AI read up
 * to 60 s more, and must not hold up the page's other Server Actions.
 */
export async function POST(request: Request) {
  const ai = createAiProvider();
  return handleRecipeLinkPost(request, {
    userId: async (headers) => (await auth.api.getSession({ headers }))?.user.id ?? null,
    isMember: isActiveMember,
    limits: linkLimits,
    inFlight: linkInFlight,
    fetchPage: (url) => fetchPublicPage(url, { signal: request.signal }),
    readers: recipePageReaders,
    ai: ai && createLinkAi(ai, linkAiLimits),
    // Membership lost during the read: no hints.
    findExisting: (userId, householdId, query) => findRecipeLinkMatches(userId, householdId, query).catch((error: unknown) => {
      if (error instanceof KitchenAccessError) return {};
      throw error;
    }),
    signal: request.signal,
    log: (line) => console.warn(line),
  });
}

import { sql } from "drizzle-orm";
import { asUser } from "@/db/database";
import { auth } from "@/lib/auth";
import { cookbookImportEnabled } from "@/modules/kitchen/cookbook/config";
import { handleCookbookFragmentPost } from "@/modules/kitchen/cookbook/http";
import { cookbookInFlight, cookbookLimits } from "@/modules/kitchen/cookbook/rate-limit";
import { readCookbookFragment } from "@/modules/kitchen/cookbook/service";
import { KitchenAccessError, matchRecipeTitles, recipeTitleKey } from "@/modules/kitchen/recipes";

async function isActiveMember(userId: string, householdId: string) {
  return asUser(userId, async (tx) => {
    const { rows } = await tx.execute<{ member: boolean }>(sql`select public.is_household_member(${householdId}) as member`);
    return rows[0]?.member === true;
  }, { accessMode: "read only" });
}

/**
 * Reads the recipes of one fragment of a cookbook (text of a few PDF pages, extracted in the
 * browser) for the import preview. It saves nothing: the PDF never reaches the server, and the
 * text goes only to the AI provider. A Route Handler, not a Server Action: a fragment takes up to
 * three minutes and must not hold up the queue of the page's other Server Actions.
 */
export async function POST(request: Request) {
  return handleCookbookFragmentPost(request, {
    userId: async (headers) => (await auth.api.getSession({ headers }))?.user.id ?? null,
    enabled: () => cookbookImportEnabled(),
    isMember: isActiveMember,
    limits: cookbookLimits,
    inFlight: cookbookInFlight,
    read: (pages, { householdId }) => readCookbookFragment(pages, { logContext: `gospodarstwo=${householdId}`, signal: request.signal }),
    // Membership lost during the read: the preview just shows no matches (saving checks it again).
    matchTitles: (userId, householdId, titles) => matchRecipeTitles(userId, householdId, titles).catch((error: unknown) => {
      if (error instanceof KitchenAccessError) return new Map();
      throw error;
    }),
    titleKey: recipeTitleKey,
  });
}

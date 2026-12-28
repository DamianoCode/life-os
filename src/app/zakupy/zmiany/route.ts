import { auth } from "@/lib/auth";
import { KitchenAccessError } from "@/modules/kitchen/access";
import { handleShoppingChangesPost } from "@/modules/kitchen/changes/http";
import { applyShoppingChanges } from "@/modules/kitchen/changes/service";

/**
 * Saves ticks made on the shopping list, also ones made without a connection and sent later from the phone's queue. A
 * Route Handler, not a Server Action: action identifiers change between deployments and a queue may outlive one.
 */
export async function POST(request: Request) {
  return handleShoppingChangesPost(request, {
    userId: async (headers) => (await auth.api.getSession({ headers }))?.user.id ?? null,
    apply: async (userId, householdId, changes) => {
      try {
        return await applyShoppingChanges(userId, householdId, changes);
      } catch (error) {
        if (error instanceof KitchenAccessError) return null;
        throw error;
      }
    },
  });
}

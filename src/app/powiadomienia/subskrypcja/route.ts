import { auth } from "@/lib/auth";
import { createRateLimiter } from "@/lib/rate-limit";
import { pushKeys } from "@/modules/notifications/config";
import { handleSubscriptionPost } from "@/modules/notifications/http";
import { findSubscription, removeSubscription, saveSubscription } from "@/modules/notifications/subscriptions";

// Every opening of the app confirms its browser once.
const attempts = createRateLimiter([{ max: 60, windowMs: 10 * 60_000 }]);

export async function POST(request: Request) {
  return handleSubscriptionPost(request, {
    session: async (headers) => {
      const session = await auth.api.getSession({ headers });
      return session && { userId: session.user.id, sessionId: session.session.id };
    },
    enabled: () => pushKeys() !== null,
    allowed: (userId) => attempts.take(userId).allowed,
    has: async (userId, endpoint) => await findSubscription(userId, endpoint) !== null,
    save: saveSubscription,
    remove: removeSubscription,
  });
}

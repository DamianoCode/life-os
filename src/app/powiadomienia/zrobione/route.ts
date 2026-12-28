import { auth } from "@/lib/auth";
import { handleDonePost } from "@/modules/notifications/http";
import { completeFromNotification } from "@/modules/notifications/done";

export async function POST(request: Request) {
  return handleDonePost(request, {
    session: async (headers) => {
      const session = await auth.api.getSession({ headers });
      return session && { userId: session.user.id, sessionId: session.session.id };
    },
    complete: completeFromNotification,
  });
}

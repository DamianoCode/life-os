import { auth } from "@/lib/auth";
import { handleSearchPost } from "@/modules/search/http";
import { search } from "@/modules/search/service";

/** Results while typing. A Route Handler, not a Server Action: actions run one after another and cannot be cancelled. */
export async function POST(request: Request) {
  return handleSearchPost(request, {
    userId: async (headers) => (await auth.api.getSession({ headers }))?.user.id ?? null,
    find: search,
  });
}

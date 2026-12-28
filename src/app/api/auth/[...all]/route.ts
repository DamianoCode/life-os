import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@/lib/auth";
import { withLimitedBody } from "@/lib/body-limit";
import { noStoreJson } from "@/lib/guarded-post";

const handler = toNextJsHandler(auth);
/** The largest real body is a sign-in: an address and a password. */
const maxBytes = 16 * 1024;

export const GET = handler.GET;

/** Open to anyone, before any session, so the size is checked first. */
export async function POST(request: Request) {
  const limited = await withLimitedBody(request, maxBytes);
  return limited ? handler.POST(limited) : noStoreJson({ message: "Request body is too large" }, 413);
}

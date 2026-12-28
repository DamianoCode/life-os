import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { loginPath, safeReturnPath } from "@/lib/return-path";

/** Where a tapped notification leads: `cel` is a screen of this app, after signing in when the session has ended. */
export async function GET(request: Request) {
  const asked = new URL(request.url).searchParams.get("cel") ?? "";
  const target = safeReturnPath(asked) ?? "/";
  // The place on the screen; signing in goes back to the screen without it.
  const place = /^[^#]*(#[\w-]+)$/.exec(asked)?.[1] ?? "";
  if (await auth.api.getSession({ headers: request.headers })) redirect(`${target}${place}`);
  redirect(loginPath(target));
}

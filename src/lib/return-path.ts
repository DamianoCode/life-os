/**
 * Where the sign-in page goes after signing in (`/logowanie?powrot=…`). Only a path of this app that is on the
 * list below, with its query, so a crafted link cannot send the person to another site (open redirect) or to an
 * arbitrary page of the app. Anything else is no return path.
 */
export const RETURN_PARAM = "powrot";

/** Pages that send a signed-out person to sign in and back, and those notifications lead to. */
export const returnablePaths: readonly string[] = ["/przepisy/nowy", "/zakupy", "/dodaj", "/szukaj", "/zadania", "/kalendarz", "/budzet", "/konto", "/przeglad"];
const maxReturnChars = 4096;
const origin = "http://life-os.invalid";

export function safeReturnPath(value: unknown, allowed: readonly string[] = returnablePaths): string | null {
  if (typeof value !== "string" || value.length === 0 || value.length > maxReturnChars) return null;
  // Only an absolute path, never `//host` or `/\host`, and nothing the URL parser would quietly drop or turn into `/`.
  if (!value.startsWith("/") || value.startsWith("//")) return null;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x20 || code === 0x7f || value[index] === "\\") return null;
  }
  if (!URL.canParse(value, origin)) return null;
  const url = new URL(value, origin);
  if (url.origin !== origin || !allowed.includes(url.pathname)) return null;
  return `${url.pathname}${url.search}`;
}

/** The sign-in page that comes back to `path` afterwards. */
export function loginPath(path: string): string {
  return `/logowanie?${RETURN_PARAM}=${encodeURIComponent(path)}`;
}

/** The themes a person can choose; no choice means the one the device is set to. The values are also `data-theme` on `<html>`. */
export const themes = ["light", "dark"] as const;
export type Theme = (typeof themes)[number];

/** The choice belongs to the device, so it lives in a cookie: the server then sends the first HTML in the right theme. */
export const themeCookie = "life-os-motyw";

export function parseTheme(value: unknown): Theme | null {
  return themes.find((theme) => theme === value) ?? null;
}

/**
 * Not `httpOnly`: `global-error.tsx` draws its own document in the browser and reads the choice there. 400 days is the
 * longest browsers allow; `src/proxy.ts` starts them again on every visit.
 */
export const themeCookieOptions = (https: boolean) =>
  ({ path: "/", maxAge: 400 * 24 * 60 * 60, sameSite: "lax", secure: https, httpOnly: false }) as const;

/** The choice as `document.cookie` has it. */
export function themeFromCookies(cookies: string): Theme | null {
  const entry = cookies.split("; ").find((cookie) => cookie.startsWith(`${themeCookie}=`));
  return parseTheme(entry?.slice(themeCookie.length + 1));
}

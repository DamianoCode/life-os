"use server";

import { cookies } from "next/headers";
import { servedOverHttps } from "@/lib/security-headers";
import { parseTheme, themeCookie, themeCookieOptions } from "@/lib/theme";

/**
 * "Wygląd" in Konto. Changes only a cookie of the device that asks, which is why it checks no session. Setting it makes
 * Next.js draw the page again, with the new theme on `<html>` and in `theme-color`.
 */
export async function chooseThemeAction(form: FormData): Promise<void> {
  const theme = parseTheme(form.get("theme"));
  const store = await cookies();
  if (theme) store.set(themeCookie, theme, themeCookieOptions(servedOverHttps(process.env.BETTER_AUTH_URL, process.env.NODE_ENV === "production")));
  else store.delete(themeCookie);
}

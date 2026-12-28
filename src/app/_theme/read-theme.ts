import { cookies } from "next/headers";
import { parseTheme, themeCookie } from "@/lib/theme";

/** The theme chosen on the device that asks, or `null` for the system's. */
export async function readTheme() {
  return parseTheme((await cookies()).get(themeCookie)?.value);
}

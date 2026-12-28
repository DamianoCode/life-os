import type { Metadata, Viewport } from "next";
import { connection } from "next/server";
import { frameColors } from "./_brand/colors";
import { readTheme } from "./_theme/read-theme";
import "./globals.css";

export const metadata: Metadata = {
  title: "Life OS",
  description: "Prywatne i wspólne zadania.",
  // iOS "Dodaj do ekranu początkowego": its own window and the name under the icon (the icon is `apple-icon.tsx`).
  appleWebApp: { capable: true, title: "Life OS", statusBarStyle: "default" },
};

/** The browser bar on Android and the installed app's title bar in the forest green of the app's frame, in the same theme. */
export async function generateViewport(): Promise<Viewport> {
  const theme = await readTheme();
  return {
    themeColor: theme ? frameColors[theme] : [
      { media: "(prefers-color-scheme: light)", color: frameColors.light },
      { media: "(prefers-color-scheme: dark)", color: frameColors.dark },
    ],
  };
}

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  // Every page renders per request: a prerendered one could not carry the nonce its scripts need (src/proxy.ts).
  await connection();
  // The chosen theme is in the first HTML, so nothing flashes and no script is needed; without a choice the CSS asks the system.
  return <html lang="pl" data-theme={await readTheme() ?? undefined}><body>{children}</body></html>;
}

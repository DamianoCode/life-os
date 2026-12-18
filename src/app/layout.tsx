import type { Metadata, Viewport } from "next";
import { brandColors } from "./_brand/colors";
import "./globals.css";

export const metadata: Metadata = {
  title: "Life OS",
  description: "Prywatne i wspólne zadania.",
  // iOS "Dodaj do ekranu początkowego": its own window and the name under the icon (the icon is `apple-icon.tsx`).
  appleWebApp: { capable: true, title: "Life OS", statusBarStyle: "default" },
};

// The browser bar on Android and the installed app's title bar in the forest green of the app's frame.
export const viewport: Viewport = { themeColor: brandColors.shell };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="pl"><body>{children}</body></html>;
}

import type { MetadataRoute } from "next";
import { manifestIcons } from "./_brand/app-icon";
import { brandColors } from "./_brand/colors";

/**
 * Life OS as an installable app (Android: "Zainstaluj aplikację"), with "Life OS" in the phone's "Udostępnij"
 * menu (`share_target` → `src/app/przepisy/udostepnij/route.ts`). Installing does not depend on the service worker
 * (docs/rozwoj.md, "Udostępnij → Life OS"). Public, like the icons; it says nothing about the household.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Life OS",
    short_name: "Life OS",
    description: "Zadania, budżet, kalendarz i kuchnia domu.",
    lang: "pl",
    id: "/",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: brandColors.canvas,
    theme_color: brandColors.shell,
    icons: Object.entries(manifestIcons).map(([file, { size, purpose }]) => ({
      src: `/ikony/${file}`, sizes: `${size}x${size}`, type: "image/png", purpose,
    })),
    // A long press on the app's icon.
    shortcuts: [{ name: "Dodaj", description: "Zadanie, wydarzenie, zakupy albo wydatek jednym zdaniem.", url: "/dodaj" }],
    share_target: {
      action: "/przepisy/udostepnij",
      method: "GET",
      enctype: "application/x-www-form-urlencoded",
      params: { title: "title", text: "text", url: "url" },
    },
  };
}

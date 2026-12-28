import type { Theme } from "@/lib/theme";

/** Switches the open page; `src/app/globals.css` does the rest. */
export function showTheme(theme: Theme | null) {
  if (theme) document.documentElement.dataset.theme = theme;
  else delete document.documentElement.dataset.theme;
}

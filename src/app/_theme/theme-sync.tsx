"use client";

import { useEffect } from "react";
import type { Theme } from "@/lib/theme";
import { saveTheme } from "../_offline/saved-theme";
import { showTheme } from "./show-theme";

/**
 * On every page with the app's frame. `<html>` is drawn once per full load, so another tab gets a theme chosen here with
 * its next screen. The saved offline page is one for everyone; the service worker puts the theme in from this copy.
 */
export function ThemeSync({ theme, offline }: { theme: Theme | null; offline: boolean }) {
  useEffect(() => {
    showTheme(theme);
    if (offline) void saveTheme(theme);
  }, [theme, offline]);
  return null;
}

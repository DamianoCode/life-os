"use client";

import { useEffect } from "react";
import { useHydrated } from "../use-hydrated";
import { openCapture } from "./capture-bus";

const isApple = () => /Mac|iPhone|iPad/.test(navigator.platform);

/** Ctrl+K, ⌘K on a Mac: from any screen, also while typing. Another open sheet keeps it, so nothing half done is covered. */
export function CaptureShortcut() {
  const hydrated = useHydrated();
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "k" || event.altKey || event.shiftKey || !(isApple() ? event.metaKey : event.ctrlKey)) return;
      if (event.repeat || document.querySelector("dialog:modal, details.expense-sheet[open]")) return;
      if (openCapture()) event.preventDefault();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);
  // The key only works with JavaScript, so it is shown only with it.
  return hydrated ? <kbd aria-hidden="true">{isApple() ? "⌘K" : "Ctrl K"}</kbd> : null;
}

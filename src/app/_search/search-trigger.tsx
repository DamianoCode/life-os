"use client";

import Link from "next/link";
import { useEffect, type ReactNode } from "react";
import { useHydrated } from "../use-hydrated";
import { openSearch } from "./search-bus";

/** "Szukaj" in the frame: opens the sheet; without JavaScript, and in a new tab, the `/szukaj` page. */
export function SearchTrigger({ href, className, children, current }: { href: string; className: string; children: ReactNode; current?: boolean }) {
  return (
    <Link href={href} className={className} aria-haspopup="dialog" aria-current={current ? "page" : undefined} prefetch={false} onClick={(event) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if (openSearch()) event.preventDefault();
    }}>{children}</Link>
  );
}

/** Where a typed "/" is a character, or a key the control uses itself. */
const typing = 'input, textarea, select, [contenteditable=""], [contenteditable="true"]';

/** The `/` key opens the search, unless something is being written or another sheet is open. */
export function SearchShortcut() {
  const hydrated = useHydrated();
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey || event.repeat || event.defaultPrevented) return;
      if (event.target instanceof Element && event.target.closest(typing)) return;
      if (document.querySelector("dialog:modal, details.expense-sheet[open]")) return;
      if (openSearch()) event.preventDefault();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);
  // The key only works with JavaScript, so it is shown only with it.
  return hydrated ? <kbd aria-hidden="true">/</kbd> : null;
}

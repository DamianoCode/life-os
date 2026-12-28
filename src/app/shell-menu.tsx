"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { StrokeIcon } from "./icons";

/**
 * "Więcej" in the phone's bottom bar, with every module, the household and the account: a native disclosure that opens, closes and navigates without JavaScript.
 * Once hydrated it also closes on Escape (focus back on the button), on a tap outside the panel,
 * when focus leaves it, and after a link inside it is followed, the current page's link included.
 */
export function ShellMenu({ current, children }: {
  /** The current screen's name when only this menu leads to it; marks the button like the bar's other tabs. */
  current?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const menu = ref.current;
    const summary = menu?.querySelector<HTMLElement>(":scope > summary");
    if (!menu || !summary) return;

    const close = (restoreFocus: boolean) => {
      if (!menu.open) return;
      for (const nested of menu.querySelectorAll<HTMLDetailsElement>("details[open]")) nested.open = false;
      menu.open = false;
      if (restoreFocus) summary.focus();
    };
    // The menu lives in the phone bottom bar only; a wide window hides it, so it must not stay open there.
    const wide = window.matchMedia("(width >= 60rem)");
    const onWide = () => { if (wide.matches) close(false); };
    onWide();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !menu.open || summary.getClientRects().length === 0) return;
      event.preventDefault();
      close(true);
    };
    const onPointerDown = (event: PointerEvent) => {
      if (menu.open && !menu.contains(event.target as Node)) close(false);
    };
    const onClick = (event: MouseEvent) => {
      const target = event.target as Element;
      if (target.closest(".shell-menu-backdrop")) return close(false);
      const link = target.closest("a[href]");
      if (!link || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      // A keyboard activation (no pointer detail) keeps focus on the menu button instead of losing it.
      close(event.detail === 0);
    };
    const onFocusOut = (event: FocusEvent) => {
      const next = event.relatedTarget as Node | null;
      if (next && !menu.contains(next)) close(false);
    };

    wide.addEventListener("change", onWide);
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    menu.addEventListener("click", onClick);
    menu.addEventListener("focusout", onFocusOut);
    return () => {
      wide.removeEventListener("change", onWide);
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
      menu.removeEventListener("click", onClick);
      menu.removeEventListener("focusout", onFocusOut);
    };
  }, []);

  return (
    <details className="shell-menu" ref={ref}>
      <summary className="shell-tab" aria-current={current ? "true" : undefined}>
        <span className="shell-menu-when-closed">
          <StrokeIcon size={24}><path d="M4 7h16M4 12h16M4 17h16" /></StrokeIcon>
          <span>Więcej{current && <span className="sr-only">, bieżący ekran: {current}</span>}</span>
        </span>
        <span className="shell-menu-when-open">
          <StrokeIcon size={24}><path d="M6 6l12 12M18 6 6 18" /></StrokeIcon>
          <span>Zamknij</span>
        </span>
      </summary>
      <div className="shell-menu-backdrop" aria-hidden="true" />
      <div className="shell-menu-panel">{children}</div>
    </details>
  );
}

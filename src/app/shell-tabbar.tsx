"use client";

import { useEffect, useRef, type ReactNode } from "react";

/** Shorter than any on-screen keyboard, taller than a browser's own bars sliding in and out. */
const keyboardMinHeight = 150;
const typed = 'textarea, input:not([type="checkbox"], [type="radio"], [type="file"], [type="button"], [type="submit"], [type="range"], [type="color"])';

/**
 * The phone's bottom bar. Its links work without JavaScript. Once hydrated it steps aside for the on-screen
 * keyboard: some browsers shrink the page above the keyboard, which would lift the bar onto the field being filled.
 * A focused field alone is not enough, because Android can close the keyboard and leave the focus.
 */
export function ShellTabbar({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const bar = ref.current;
    if (!bar) return;
    const viewport = window.visualViewport;
    let width = window.innerWidth;
    let fullHeight = window.innerHeight;

    const update = () => {
      // Pinch zoom also shrinks the visual viewport; the scale takes it back out.
      const height = viewport ? viewport.height * viewport.scale : window.innerHeight;
      const typing = document.activeElement?.matches(typed) ?? false;
      // A turned phone starts over: the other orientation has its own full height.
      if (window.innerWidth !== width) {
        width = window.innerWidth;
        fullHeight = window.innerHeight;
      }
      fullHeight = typing ? Math.max(fullHeight, height) : height;
      bar.toggleAttribute("data-keyboard", typing && fullHeight - height > keyboardMinHeight);
    };

    update();
    const target: EventTarget = viewport ?? window;
    target.addEventListener("resize", update);
    document.addEventListener("focusin", update);
    document.addEventListener("focusout", update);
    return () => {
      target.removeEventListener("resize", update);
      document.removeEventListener("focusin", update);
      document.removeEventListener("focusout", update);
    };
  }, []);

  return <div className="shell-tabbar" ref={ref}>{children}</div>;
}

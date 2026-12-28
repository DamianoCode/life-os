"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { openCapture } from "./capture-bus";

/** "Dodaj" in the frame: opens the sheet; without JavaScript, and in a new tab, the `/dodaj` page. */
export function CaptureTrigger({ href, className, children, current }: { href: string; className: string; children: ReactNode; current?: boolean }) {
  return (
    <Link href={href} className={className} aria-haspopup="dialog" aria-current={current ? "page" : undefined} prefetch={false} onClick={(event) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if (openCapture()) event.preventDefault();
    }}>{children}</Link>
  );
}

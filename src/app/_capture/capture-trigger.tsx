"use client";

import Link from "next/link";
import type { MouseEvent, ReactNode } from "react";
import { openCapture } from "./capture-bus";
import { useCurrentModuleAdd } from "./module-add";

/** Modified clicks keep their browser meaning, e.g. a new tab. */
const isPlain = (event: MouseEvent) => event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;

/** "Dodaj" in the frame: opens the sheet; without JavaScript, and in a new tab, the `/dodaj` page. */
export function CaptureTrigger({ href, className, label, children, current, beforeOpen }: {
  href: string;
  className: string;
  /** The name for screen readers, when the text alone does not say what opens. */
  label?: string;
  children: ReactNode;
  current?: boolean;
  /** Closes the form this one is in, so the focus later returns to what opened that form. */
  beforeOpen?: () => void;
}) {
  return (
    <Link href={href} className={className} aria-label={label} aria-haspopup="dialog" aria-current={current ? "page" : undefined} prefetch={false} onClick={(event) => {
      if (!isPlain(event)) return;
      beforeOpen?.();
      if (openCapture()) event.preventDefault();
    }}>{children}</Link>
  );
}

/** "Dodaj" in the phone's bar: the form of the module on the screen, or "Dodaj cokolwiek" where there is none. */
export function TabbarAdd({ href, className, children, current }: { href: string; className: string; children: ReactNode; current?: boolean }) {
  const add = useCurrentModuleAdd();
  if (!add) return <CaptureTrigger href={href} className={className} label="Dodaj cokolwiek" current={current}>{children}</CaptureTrigger>;
  return (
    <Link href={add.href ?? href} className={className} aria-label={add.label} aria-haspopup={add.open && "dialog"} prefetch={false} onClick={(event) => {
      if (!add.open || !isPlain(event)) return;
      event.preventDefault();
      // Safari does not focus a tapped link, and the form gives the focus back to what had it.
      event.currentTarget.focus({ preventScroll: true });
      add.open();
    }}>{children}</Link>
  );
}

/** The way from a module's form to "Dodaj cokolwiek", on phones, where the bar opens the form first. */
export function CaptureSwitch({ householdId, beforeOpen }: { householdId?: string; beforeOpen?: () => void }) {
  return (
    <p className="capture-switch">
      Kilka rzeczy naraz?{" "}
      <CaptureTrigger href={householdId ? `/dodaj?dom=${encodeURIComponent(householdId)}` : "/dodaj"} className="section-link" beforeOpen={beforeOpen}>Dodaj cokolwiek</CaptureTrigger>
    </p>
  );
}

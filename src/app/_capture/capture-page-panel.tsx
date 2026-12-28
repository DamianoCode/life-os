"use client";

import { useEffect, useRef } from "react";
import { useHydrated } from "../use-hydrated";
import { takeOpening } from "./capture-bus";
import type { CaptureSetup } from "./capture-host";
import { CapturePanel } from "./capture-panel";

/** The same panel on its own screen (`/dodaj`, the phone's app shortcut). "Dodaj" in the frame leads to its field, not to a second copy. */
export function CapturePagePanel(setup: CaptureSetup) {
  const hydrated = useHydrated();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => takeOpening(() => {
    (ref.current?.querySelector<HTMLElement>("textarea") ?? ref.current?.querySelector<HTMLElement>("h2"))?.focus();
  }), []);
  return <div ref={ref} className="panel capture-page">{hydrated && <CapturePanel {...setup} />}</div>;
}

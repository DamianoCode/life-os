"use client";

import { useCallback, useEffect, useRef, useState, type ComponentType } from "react";
import type { CapturePerson } from "@/modules/capture/types";
import { takeOpening } from "./capture-bus";
import type { CapturePanelProps } from "./capture-panel";

export type CaptureSetup = {
  userId: string;
  household?: { id: string; name: string };
  people: readonly CapturePerson[];
  /** An AI provider is configured; the rules on the device work without one. */
  ai: boolean;
};

type Panel = ComponentType<CapturePanelProps>;

/**
 * The sheet behind every "Dodaj", on every page with the app's frame, and the Ctrl+K / ⌘K shortcut. The panel is loaded
 * apart from the page, right after it, so pages stay light and the sheet still opens when the connection is gone.
 */
export function CaptureHost(setup: CaptureSetup) {
  const [open, setOpen] = useState<{ submit: boolean } | null>(null);
  const [Panel, setPanel] = useState<Panel | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  const load = useCallback(() => import("./capture-panel").then(({ CapturePanel }) => setPanel(() => CapturePanel)), []);
  useEffect(() => {
    // Safari has no requestIdleCallback.
    const timer = window.setTimeout(() => void load().catch(() => {}), 1_500);
    return () => window.clearTimeout(timer);
  }, [load]);

  useEffect(() => takeOpening(({ submit = false }) => {
    if (dialogRef.current?.open) return;
    openerRef.current = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
    // Loading failed before (no connection): try again now.
    void load().catch(() => {});
    setOpen({ submit });
  }), [load]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!open || !dialog || dialog.open) return;
    dialog.showModal();
  }, [open]);

  // The bottom sheet stands on the on-screen keyboard, which phones put over the page instead of shrinking it.
  useEffect(() => {
    const viewport = window.visualViewport;
    const dialog = dialogRef.current;
    if (!open || !viewport || !dialog) return;
    const update = () => {
      const covered = viewport.scale > 1.01 ? 0 : Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
      dialog.style.setProperty("--keyboard", `${Math.round(covered)}px`);
    };
    update();
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    return () => {
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
    };
  }, [open]);

  const close = useCallback(() => {
    dialogRef.current?.close();
    setOpen(null);
    openerRef.current?.focus({ preventScroll: true });
  }, []);

  return (
    <dialog ref={dialogRef} className="plan-sheet capture-sheet" aria-labelledby="capture-title"
      // Only while open: the closed sheet is on every page, and lists refresh themselves unless this is there.
      data-pause-refresh={open ? "" : undefined}
      onCancel={(event) => { event.preventDefault(); close(); }}
      onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
      {open && (Panel
        ? <Panel {...setup} submit={open.submit} onClose={close} />
        : (
          <div className="plan-sheet-body">
            <div className="plan-sheet-header">
              <span className="sheet-handle" aria-hidden="true" />
              <h2 id="capture-title">Dodaj</h2>
              <button type="button" className="quiet plan-sheet-close" onClick={close}>Zamknij</button>
            </div>
            <p className="plan-sheet-note" role="status">Wczytywanie…</p>
          </div>
        ))}
    </dialog>
  );
}

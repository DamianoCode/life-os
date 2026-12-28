"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { takeSearch } from "./search-bus";
import { SearchPanel, type SearchSetup } from "./search-panel";

/** The sheet behind "Szukaj", on every page with the app's frame: the whole screen on a phone, a window at the top elsewhere. */
export function SearchHost(setup: SearchSetup) {
  const [open, setOpen] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  useEffect(() => takeSearch(() => {
    if (dialogRef.current?.open) return;
    openerRef.current = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
    setOpen(true);
  }), []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!open || !dialog || dialog.open) return;
    dialog.showModal();
    // Still within the tap: an iPhone opens its keyboard only then.
    inputRef.current?.focus();
  }, [open]);

  // The list ends above the on-screen keyboard, which phones put over the page instead of shrinking it.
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

  const close = useCallback(({ restore }: { restore: boolean }) => {
    dialogRef.current?.close();
    setOpen(false);
    if (restore) openerRef.current?.focus({ preventScroll: true });
  }, []);

  return (
    <dialog ref={dialogRef} className="search-sheet" aria-label="Szukaj" data-pause-refresh={open ? "" : undefined}
      onCancel={(event) => { event.preventDefault(); close({ restore: true }); }}
      onClick={(event) => { if (event.target === event.currentTarget) close({ restore: true }); }}>
      {open && <SearchPanel {...setup} inputRef={inputRef} onClose={close} />}
    </dialog>
  );
}

"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

/**
 * The expense entry's sheet (a drawer on wide screens, from the bottom on phones) for the bill forms. Without JavaScript it
 * unfolds in place. `openInitially` keeps a refused form in view after such a page load; `closeOn` closes the sheet when it
 * changes to a new saved answer.
 */
export function BillSheet({ opener, openerClass = "secondary", openerLabel, title, subtitle, openInitially = false, closeOn, children }: {
  opener: string;
  openerClass?: "primary" | "secondary" | "quiet";
  /** The opener's name when its text alone says too little, e.g. in a list. */
  openerLabel?: string;
  title: string;
  subtitle?: string;
  openInitially?: boolean;
  closeOn?: number;
  children: ReactNode;
}) {
  const sheetRef = useRef<HTMLDetailsElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const headingId = useId();

  function show() {
    const dialog = dialogRef.current;
    if (!dialog || dialog.matches(":modal")) return;
    dialog.close();
    dialog.showModal();
    dialog.querySelector<HTMLElement>("[aria-invalid], [data-autofocus]")?.focus({ preventScroll: true });
  }

  function close() {
    const sheet = sheetRef.current;
    const dialog = dialogRef.current;
    if (!sheet?.open || !dialog) return;
    sheet.open = false;
    dialog.close();
    // Kept open, non-modal, behind closed details for the HTML-only way in.
    dialog.open = true;
    sheet.querySelector("summary")?.focus({ preventScroll: true });
  }

  useEffect(() => {
    // Opened by the server or before hydration: the toggle event has already passed.
    if (sheetRef.current?.open) show();
  }, []);
  useEffect(() => {
    if (closeOn !== undefined) close();
  }, [closeOn]);

  return (
    <details ref={sheetRef} className="expense-entry expense-sheet expense-modal-entry bill-sheet" open={openInitially || undefined}
      onToggle={(event) => { if (event.currentTarget.open) show(); }}>
      <summary className={openerClass} aria-label={openerLabel}>{opener}</summary>
      <dialog ref={dialogRef} open className="expense-dialog" aria-labelledby={headingId}
        onCancel={(event) => { event.preventDefault(); close(); }}
        onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
        <div className="bill-sheet-body">
          <div className="sheet-header">
            <span className="sheet-handle" aria-hidden="true" />
            <h2 id={headingId}>{title}</h2>
            <button type="button" className="quiet sheet-close" onClick={close}>Zamknij</button>
            {subtitle && <p className="expense-hint bill-sheet-subtitle">{subtitle}</p>}
          </div>
          {children}
        </div>
      </dialog>
    </details>
  );
}

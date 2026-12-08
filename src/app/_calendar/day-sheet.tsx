"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, type ReactNode } from "react";

/**
 * The day panel's frame. The server renders it as an open <dialog>, so without JavaScript it is a plain drawer
 * with a "Zamknij" link; once hydrated it becomes modal (focus stays inside, the page behind is inert).
 * Closing always navigates to the same address without `panel=`, so back and forward keep working.
 */
export function DaySheet({ day, title, subtitle, closeHref, children }: {
  day: string;
  title: string;
  subtitle: string;
  closeHref: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.matches(":modal")) {
      dialog.close();
      dialog.showModal();
      // showModal() focuses the first control; a form opened with the panel (e.g. a new event) asks for its field.
      dialog.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    }
    return () => {
      // Back to the day that opened the panel (the visible copy, when the screen renders two layouts).
      const links = document.querySelectorAll<HTMLElement>(`[data-day-link="${day}"]`);
      [...links].find((link) => link.offsetParent !== null)?.focus({ preventScroll: true });
    };
  }, [day]);

  const close = () => router.push(closeHref, { scroll: false });

  return (
    <dialog ref={ref} open className="plan-sheet cal-sheet" aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); close(); }}
      onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
      <div className="plan-sheet-body">
        <div className="plan-sheet-header">
          <span className="sheet-handle" aria-hidden="true" />
          <h2 id={titleId}>{title}</h2>
          <Link className="quiet plan-sheet-close cal-sheet-close" href={closeHref} scroll={false}>Zamknij</Link>
          <p className="plan-sheet-subtitle">{subtitle}</p>
        </div>
        {children}
      </div>
    </dialog>
  );
}

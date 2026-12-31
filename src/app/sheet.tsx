"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { StrokeIcon } from "./icons";
import { currentOpener } from "./opener";

type SheetProps = {
  title: string;
  subtitle?: string;
  /** Room for reading: a recipe rather than a form. */
  wide?: boolean;
  /** Shows "‹ Wróć" in place of the handle row's left side. */
  onBack?: () => void;
  children: ReactNode;
};

/**
 * A modal sheet: a drawer from the right on wide screens, rising from the bottom on phones. Native <dialog>, so
 * focus stays inside, Escape closes it and the page behind is inert. While it is open the page is not refreshed.
 */
export function Sheet({ title, subtitle, wide, onClose, onBack, closeHref, returnFocus, children }: SheetProps & {
  onClose: () => void;
  /** The sheet belongs to the address (`RoutedSheet`): "Zamknij" is a link, and without JavaScript the sheet is simply open. */
  closeHref?: string;
  /** Id of what takes the focus afterwards, when the control that opened the sheet is gone. */
  returnFocus?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const titleId = useId();
  const hydrated = useHydrated();

  useEffect(() => {
    if (!hydrated) return;
    const dialog = ref.current;
    const opener = currentOpener();
    if (dialog && !dialog.open) dialog.showModal();
    // Nobody pressed anything on a page that came with its sheet: the heading says what this is, better than the first link.
    if (closeHref !== undefined) headingRef.current?.focus({ preventScroll: true });
    return () => {
      dialog?.close();
      // React has taken the dialog off the page by now, so the browser no longer gives the focus back by itself.
      if (document.activeElement !== document.body) return;
      const next = opener?.isConnected ? opener : returnFocus ? document.getElementById(returnFocus) : null;
      next?.focus({ preventScroll: true });
    };
  }, [hydrated, returnFocus, closeHref]);

  // The next step replaces the button that led to it; without this the focus is nowhere and nothing says what is shown now.
  // Safari does not focus a clicked button; there it is the dialog that has the focus.
  useEffect(() => {
    if (document.activeElement === document.body || document.activeElement === ref.current) headingRef.current?.focus({ preventScroll: true });
  }, [title]);

  return (
    <dialog ref={ref} className={wide ? "plan-sheet plan-sheet-wide" : "plan-sheet"} aria-labelledby={titleId} data-pause-refresh
      open={closeHref !== undefined && !hydrated}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="plan-sheet-body">
        <div className="plan-sheet-header">
          <span className="sheet-handle" aria-hidden="true" />
          {onBack && (
            <button type="button" className="quiet plan-sheet-back" onClick={onBack}>
              <StrokeIcon size={18}><path d="m14.5 6-6 6 6 6" /></StrokeIcon>Wróć
            </button>
          )}
          <h2 id={titleId} ref={headingRef} tabIndex={-1}>{title}</h2>
          {closeHref === undefined ? <button type="button" className="quiet plan-sheet-close" onClick={onClose}>Zamknij</button>
            : <Link className="quiet plan-sheet-close" href={closeHref} replace scroll={false} prefetch={false}
              onNavigate={(event) => { event.preventDefault(); onClose(); }}>Zamknij</Link>}
          {subtitle && <p className="plan-sheet-subtitle">{subtitle}</p>}
        </div>
        {children}
      </div>
    </dialog>
  );
}

const subscribeNothing = () => () => {};
/** False in the server HTML and while React takes it over. */
const useHydrated = () => useSyncExternalStore(subscribeNothing, () => true, () => false);

/**
 * A sheet the server opens by the address. It closes at once and the address follows. `opened` is something of the server's
 * answer, another object with each answer: on a slow connection the sheet may be asked for again before the address has
 * followed, and then the new answer opens it although nothing else changed.
 */
export function RoutedSheet({ closeHref, opened, ...sheet }: SheetProps & { closeHref: string; opened: object; returnFocus?: string }) {
  const router = useRouter();
  const [closed, setClosed] = useState<object | null>(null);
  if (closed === opened) return null;
  return <Sheet {...sheet} closeHref={closeHref} onClose={() => { setClosed(opened); router.replace(closeHref, { scroll: false }); }} />;
}

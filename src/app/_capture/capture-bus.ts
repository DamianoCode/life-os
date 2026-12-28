"use client";

/**
 * How every "Dodaj" in the frame, the shortcut and the Pulpit's field reach the one place where things are written: the
 * sheet, or the field of the `/dodaj` page when that is open. A module store, because they sit in different trees.
 */
type OpenRequest = {
  /** The text already in the draft was sent (the Pulpit's field): read it straight away. */
  submit?: boolean;
};
type Opener = (request: OpenRequest) => void;

let opener: Opener | null = null;

/** The sheet, or the page's own field, takes the requests while it is mounted; the last one mounted wins. */
export function takeOpening(next: Opener) {
  const previous = opener;
  opener = next;
  return () => { if (opener === next) opener = previous; };
}

/** `false`: nothing is there to open yet, so a link goes to its address. */
export function openCapture(request: OpenRequest = {}): boolean {
  if (!opener) return false;
  opener(request);
  return true;
}

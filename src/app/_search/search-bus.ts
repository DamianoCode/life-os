"use client";

/**
 * How "Szukaj" in the frame and the `/` key reach the one field: the sheet's, or that of the `/szukaj` page when it is
 * open. A module store, because they sit in different trees (as in `_capture/capture-bus.ts`).
 */
type Opener = () => void;
let opener: Opener | null = null;

/** The last one mounted wins. */
export function takeSearch(next: Opener) {
  const previous = opener;
  opener = next;
  return () => { if (opener === next) opener = previous; };
}

/** `false`: nothing is there to open yet, so a link goes to its address. */
export function openSearch(): boolean {
  if (!opener) return false;
  opener();
  return true;
}

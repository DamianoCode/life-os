"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { StrokeIcon } from "../icons";

const subscribeNothing = () => () => {};
const useHydrated = () => useSyncExternalStore(subscribeNothing, () => true, () => false);

/** "Importuj z książki": only with JavaScript, because the PDF is read in the browser (the page itself says so without it). */
export function CookbookImportLink({ href }: { href: string }) {
  if (!useHydrated()) return null;
  return (
    <Link className="secondary cookbook-import-link" href={href}>
      <StrokeIcon size={18}><path d="M12 6.5c-2-1.5-4.5-2-7.5-2v13c3 0 5.5.5 7.5 2 2-1.5 4.5-2 7.5-2v-13c-3 0-5.5.5-7.5 2zM12 6.5v13" /></StrokeIcon>
      <span><span className="recipes-action-verb">Importuj </span><span className="recipes-action-source">z książki</span></span>
    </Link>
  );
}

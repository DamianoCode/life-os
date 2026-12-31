"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { StrokeIcon } from "../icons";

const subscribeNothing = () => () => {};
const useHydrated = () => useSyncExternalStore(subscribeNothing, () => true, () => false);

/** "Dodaj z linku": only with JavaScript, because the link field of "Nowy przepis" needs it. */
export function RecipeLinkButton({ href }: { href: string }) {
  if (!useHydrated()) return null;
  return (
    <Link className="secondary recipe-link-button" href={href}>
      <StrokeIcon size={18}><path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1" /></StrokeIcon>
      <span><span className="recipes-action-verb">Dodaj </span><span className="recipes-action-source">z linku</span></span>
    </Link>
  );
}

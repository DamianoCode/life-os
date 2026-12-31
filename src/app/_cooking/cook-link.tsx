"use client";

import Link, { useLinkStatus } from "next/link";
import { cookRecipeHref } from "@/modules/cooking/href";
import { useShownServings } from "../_recipes/recipe-servings";
import { StrokeIcon } from "../icons";

function Label({ children }: { children: string }) {
  const { pending } = useLinkStatus();
  return <>{pending ? "Otwieranie…" : children}</>;
}

export const PotIcon = ({ size }: { size: number }) => (
  <StrokeIcon size={size}><path d="M5.5 10.5h13v6a2.5 2.5 0 0 1-2.5 2.5H8a2.5 2.5 0 0 1-2.5-2.5zM3.5 10.5h17M9.5 14.5l1.8 1.8 3.4-3.4M9.5 7.5c0-1.6 1.2-1.6 1.2-3.2M13.5 7.5c0-1.6 1.2-1.6 1.2-3.2" /></StrokeIcon>
);

/** Opens the "Ugotowane" sheet of a planned dish, or what its cooking took. */
export function CookLink({ href, cooked, className, icon }: { href: string; cooked: boolean; className?: string; icon?: boolean }) {
  return (
    <Link className={className} href={href} scroll={false} prefetch={false}>
      <PotIcon size={icon ? 20 : 18} /><Label>{cooked ? "Ugotowane: zobacz lub cofnij" : "Ugotowane"}</Label>
    </Link>
  );
}

/** "Ugotowane" on a recipe's page, for as many servings as the page shows. */
export function CookRecipeLink({ recipeId, servings }: { recipeId: string; servings: number }) {
  const [shown] = useShownServings(servings);
  return (
    <Link className="primary" href={cookRecipeHref(recipeId, shown)} scroll={false} prefetch={false}>
      <PotIcon size={18} /><Label>Ugotowane</Label>
    </Link>
  );
}

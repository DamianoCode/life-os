"use client";

import { useRef } from "react";
import { RecipeForm, type RecipeFormHandle } from "./recipe-form";
import { RecipeLinkImport } from "./recipe-link-import";

/**
 * "Nowy przepis": the link field (with JavaScript) above the usual recipe form. `initialLink` (from `?link=`) is put
 * in the field; `autoRead` reads it at once, as if "Wczytaj" was clicked (the page decides when that is safe).
 */
export function NewRecipeForm({ householdId, cancelHref, aiReading, initialLink = "", autoRead = false }: {
  householdId: string; cancelHref: string; aiReading: boolean; initialLink?: string; autoRead?: boolean;
}) {
  const form = useRef<RecipeFormHandle>(null);
  return (
    <>
      <RecipeLinkImport householdId={householdId} form={form} aiReading={aiReading} initialLink={initialLink} autoRead={autoRead} />
      <RecipeForm ref={form} householdId={householdId} cancelHref={cancelHref} />
    </>
  );
}

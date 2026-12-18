"use client";

import { useRef } from "react";
import { RecipeForm, type RecipeFormHandle } from "./recipe-form";
import { RecipeLinkImport } from "./recipe-link-import";

/** "Nowy przepis": the link field (with JavaScript) above the usual recipe form. */
export function NewRecipeForm({ householdId, cancelHref }: { householdId: string; cancelHref: string }) {
  const form = useRef<RecipeFormHandle>(null);
  return (
    <>
      <RecipeLinkImport householdId={householdId} form={form} />
      <RecipeForm ref={form} householdId={householdId} cancelHref={cancelHref} />
    </>
  );
}

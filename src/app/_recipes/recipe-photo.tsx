"use client";

import { startTransition } from "react";
import { addRecipePhotoAction } from "@/modules/kitchen/actions";
import { useHydrated } from "../use-hydrated";
import { PhotoArea, usePhotoPicker } from "./photo-field";
import { setPhotoFields } from "./photo-image";
import { useSaveAction } from "./use-save-action";

/** The place of a missing photo on the recipe's page: "Dodaj zdjęcie" saves at once, for the dish just cooked. */
export function AddPhoto({ recipeId, householdId }: { recipeId: string; householdId: string }) {
  const hydrated = useHydrated();
  const { state, send, pending } = useSaveAction(addRecipePhotoAction);
  const { picker, open, preparing, error } = usePhotoPicker((prepared) => {
    const form = new FormData();
    form.set("id", recipeId);
    form.set("householdId", householdId);
    setPhotoFields(form, prepared);
    startTransition(() => send(form));
  });
  const busy = preparing || pending;
  const message = error || (busy ? "" : state.error);
  return (
    <div className="recipe-photo-missing">
      <PhotoArea className="photo-area-low" busy={busy ? "Zapisuję zdjęcie…" : null} disabled={!hydrated} onClick={open}
        hint="Zrób je po ugotowaniu albo wybierz z galerii." />
      {message && <p role="alert" className="form-error">{message}</p>}
      {picker}
    </div>
  );
}

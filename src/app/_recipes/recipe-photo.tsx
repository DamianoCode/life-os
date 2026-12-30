"use client";

import { startTransition, useEffect, useRef, useState } from "react";
import { addRecipePhotoAction } from "@/modules/kitchen/actions";
import { recipePhotoHref } from "@/modules/kitchen/photo/href";
import { useHydrated } from "../use-hydrated";
import { focusIsLost, PhotoArea, usePhotoPicker, usePhotoUrl } from "./photo-field";
import { setPhotoFields, type PreparedPhoto } from "./photo-image";
import { SaveMessage } from "./save-message";
import { useSaveAction } from "./use-save-action";

const failures = {
  failed: "Nie udało się zapisać zdjęcia. Sprawdź połączenie i spróbuj ponownie.",
  outdated: "Aplikacja została zaktualizowana. Odśwież stronę i wybierz zdjęcie jeszcze raz. Jeśli nie ma go w galerii, najpierw je zapisz: przytrzymaj podgląd.",
};

/**
 * The photo on the recipe's page. A recipe without one has "Dodaj zdjęcie", which saves at once, for the dish just cooked.
 * The chosen photo stays here until it is saved: a picture taken straight from the picker may exist nowhere else. All of
 * it is one component, so the message and the focus outlive the moment the saved photo arrives.
 */
export function RecipePhoto({ recipe, photo }: {
  recipe: { id: string; householdId: string; title: string };
  photo: { id: string; width: number; height: number } | null;
}) {
  const hydrated = useHydrated();
  const { state, send, pending } = useSaveAction(addRecipePhotoAction, failures);
  const [chosen, setChosen] = useState<PreparedPhoto | null>(null);
  const chosenUrl = usePhotoUrl(chosen);
  const placeRef = useRef<HTMLDivElement>(null);
  const retryRef = useRef<HTMLButtonElement>(null);
  const answered = useRef(state);

  function save(prepared: PreparedPhoto) {
    // What was wrong with another file says nothing about this one.
    clearError();
    const form = new FormData();
    form.set("id", recipe.id);
    form.set("householdId", recipe.householdId);
    setPhotoFields(form, prepared);
    startTransition(() => send(form));
  }
  const { picker, open, preparing, error, clearError } = usePhotoPicker((prepared) => {
    setChosen(prepared);
    save(prepared);
  });

  // Saved, so the preview must not come back when the photo goes one day.
  useEffect(() => { if (photo) setChosen(null); }, [photo]);
  // The pressed button is gone by now. Somebody who has moved on to another field stays there.
  useEffect(() => {
    if (pending || answered.current === state) return;
    answered.current = state;
    if (focusIsLost(placeRef.current)) (retryRef.current ?? placeRef.current)?.focus({ preventScroll: true });
  }, [pending, state, photo]);

  const message = error ? { error } : pending || preparing ? {} : state;
  // An older page cannot save any more, so trying again would be a dead end.
  const outdated = state.error === failures.outdated;
  const shown = photo ? { src: recipePhotoHref(photo.id, "duze"), width: photo.width, height: photo.height, alt: `Zdjęcie dania: ${recipe.title}` }
    : chosen && chosenUrl ? { src: chosenUrl, width: chosen.width, height: chosen.height, alt: "Podgląd wybranego zdjęcia" } : null;
  return (
    <div ref={placeRef} className="recipe-photo-place" data-empty={shown === null || undefined} role="group" aria-label="Zdjęcie przepisu" tabIndex={-1}>
      {shown ? <img className="recipe-photo" {...shown} decoding="async" fetchPriority="high" />
        : <PhotoArea className="photo-area-low" busy={preparing ? "Przygotowuję zdjęcie…" : null} disabled={!hydrated} onClick={open}
          hint="Zrób je po ugotowaniu albo wybierz z galerii." />}
      <SaveMessage state={message} />
      {!photo && chosen && !pending && !preparing && (
        <div className="recipe-photo-buttons">
          {outdated ? <button ref={retryRef} type="button" className="primary" onClick={() => window.location.reload()}>Odśwież stronę</button> : (
            <>
              <button ref={retryRef} type="button" className="primary" onClick={() => save(chosen)}>Spróbuj ponownie</button>
              <button type="button" className="secondary" onClick={open}>Wybierz inne</button>
            </>
          )}
        </div>
      )}
      <p role="status" className="recipe-photo-status">{!photo && (pending || (chosen && preparing)) ? "Zapisuję zdjęcie…" : ""}</p>
      {picker}
    </div>
  );
}

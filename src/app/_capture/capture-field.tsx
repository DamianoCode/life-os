"use client";

import { plural } from "../_recipes/recipe-text";
import { openCapture } from "./capture-bus";
import { CaptureComposer } from "./capture-composer";
import { useCaptureDraft } from "./draft-store";

/** The Pulpit's own field. What is written goes into the draft, and the sheet reads it from there. */
export function CaptureField({ userId, householdId }: { userId: string; householdId?: string }) {
  const { draft, update } = useCaptureDraft(userId, householdId);
  const waiting = draft.cards.length;
  return (
    <div className="capture-field">
      {waiting > 0 ? (
        <button type="button" className="secondary capture-waiting" onClick={() => openCapture()}>
          Dokończ dodawanie: {waiting} {plural(waiting, "wpis czeka", "wpisy czekają", "wpisów czeka")} na sprawdzenie
        </button>
      ) : (
        <CaptureComposer id="capture-pulpit" label="Dodaj cokolwiek" rows={1} placeholder="np. jutro 17 dentysta" value={draft.text}
          onChange={(text) => update((before) => ({ ...before, text }))} onSubmit={() => openCapture({ submit: true })} />
      )}
    </div>
  );
}

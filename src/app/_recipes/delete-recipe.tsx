"use client";

import { useActionState, useRef } from "react";
import { deleteRecipeAction } from "@/modules/kitchen/actions";
import { FormMessage } from "@/app/forms";

/** "Usuń" opens an in-page confirmation; only "Tak, usuń" deletes. Works without JavaScript too (<details>). */
export function DeleteRecipe({ id, householdId, title }: { id: string; householdId: string; title: string }) {
  const [state, action, pending] = useActionState(deleteRecipeAction, {});
  const confirmRef = useRef<HTMLDetailsElement>(null);

  return (
    <details ref={confirmRef} className="recipe-delete">
      <summary className="quiet recipe-delete-start">
        <svg className="icon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false" fill="none"
          stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M5 7h14M10 7V5h4v2M7 7l.8 12h8.4L17 7M10.5 10.5v5M13.5 10.5v5" />
        </svg>
        Usuń
      </summary>
      <form action={action} className="recipe-delete-confirm" aria-label={`Potwierdź usunięcie przepisu ${title}`}>
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="householdId" value={householdId} />
        <p>Usunąć przepis „{title}” dla całego gospodarstwa? Tego nie można cofnąć.</p>
        <div className="recipe-delete-actions">
          <button className="danger" disabled={pending}>{pending ? "Usuwanie…" : "Tak, usuń"}</button>
          <button type="button" className="quiet" onClick={() => {
            if (!confirmRef.current) return;
            confirmRef.current.open = false;
            confirmRef.current.querySelector("summary")?.focus();
          }}>Anuluj</button>
        </div>
        <FormMessage state={state} />
      </form>
    </details>
  );
}

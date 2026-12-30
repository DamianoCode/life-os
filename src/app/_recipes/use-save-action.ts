"use client";

import { unstable_rethrow } from "next/navigation";
import { useActionState } from "react";
import type { FormState } from "@/modules/kitchen/actions";

const failed: FormState = { error: "Nie udało się zapisać. Sprawdź połączenie i spróbuj ponownie. To, co wpisano i wybrano, zostało na ekranie." };

/**
 * `useActionState` for a save whose form holds a lot of work. When the server does not answer or fails, plain
 * `useActionState` throws and the error page takes the typed recipe and the chosen photo with it; here the form stays and
 * says so. `post` is the action itself, for the form before JavaScript runs and without it.
 */
export function useSaveAction(action: (state: FormState, form: FormData) => Promise<FormState>) {
  const [posted, post, posting] = useActionState(action, {});
  const [answered, send, sending] = useActionState<FormState | null, FormData>(async (_, form) => {
    try {
      return await action({}, form);
    } catch (error) {
      // A redirect after a successful save is an exception too.
      unstable_rethrow(error);
      return failed;
    }
  }, null);
  return { state: answered ?? posted, post, send, pending: posting || sending };
}

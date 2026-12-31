"use client";

import { useActionState, useEffect, useState } from "react";
import { isOpenedOffline, reportConnection } from "./connection";

export const connectionError = "Nie udało się połączyć z serwerem. Sprawdź połączenie i spróbuj ponownie.";

/** What `fetch` rejects with when nothing answers: a `TypeError` whose words depend on the browser. */
const isConnectionError = (error: unknown) =>
  error instanceof TypeError && /fetch|network|load failed|connection/i.test(error.message);

/**
 * `useActionState` for a Server Action that may be used without a connection. A call that never reached the server then
 * answers with `connectionError` over the previous state (so its request key stays for the retry); plain
 * `useActionState` would throw it and take the whole page down.
 *
 * The list opened without a connection answers so at once: it may come from an older deployment, whose actions are gone.
 *
 * The form still posts the action itself before hydration and without JavaScript.
 *
 * `onAnswer` hears every answer, also when the component is gone by then (its row went elsewhere with the same answer).
 */
export function useOnlineAction<State extends { error?: string }>(
  action: (state: Awaited<State>, form: FormData) => Promise<State>, initial: Awaited<State>, failed: (state: State) => State, onAnswer?: (state: State) => void,
): [State, (form: FormData) => void, boolean] {
  const [posted, post, posting] = useActionState<State, FormData>(action, initial);
  const [answered, send, sending] = useActionState<State | null, FormData>(async (previous, form) => {
    const state = previous ?? posted;
    const answer = (next: State) => {
      onAnswer?.(next);
      return next;
    };
    if (isOpenedOffline()) return answer(failed(state));
    let next: State;
    try {
      next = await action(state as Awaited<State>, form);
    } catch (error) {
      if (!isConnectionError(error)) throw error;
      reportConnection(false);
      next = failed(state);
    }
    return answer(next);
  }, null);
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);
  return [answered ?? posted, hydrated ? send : post, posting || sending];
}

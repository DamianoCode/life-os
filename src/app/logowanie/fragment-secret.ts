"use client";

import { useEffect, useState } from "react";

/**
 * A sign-up secret from an e-mailed link's URL fragment, which the browser never sends to the server. Kept in this tab's
 * sessionStorage under `storageKey` (a reload, „Nie pamiętam hasła” and back, or signing out first do not lose it)
 * and removed from the address bar. Another link opened in the same tab changes only the fragment, so it is read again.
 * Undefined until read, null when there is none; without a `storageKey` nothing is read.
 */
export function useFragmentSecret(param: string, storageKey: string | undefined) {
  const [secret, setSecret] = useState<string | null>();
  useEffect(() => {
    if (!storageKey) return;
    const read = () => {
      const fromLink = new URLSearchParams(window.location.hash.slice(1)).get(param);
      if (fromLink) {
        sessionStorage.setItem(storageKey, fromLink);
        history.replaceState(history.state, "", window.location.pathname + window.location.search);
      }
      setSecret(fromLink ?? sessionStorage.getItem(storageKey));
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, [param, storageKey]);
  return secret;
}

export function forgetFragmentSecret(storageKey: string) {
  sessionStorage.removeItem(storageKey);
}

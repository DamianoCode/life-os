"use client";

import { useEffect, useState } from "react";
import { loginPath } from "@/lib/return-path";
import type { SyncState } from "@/modules/kitchen/changes/sender";
import { noticeText, syncLine } from "./sync-text";

const savedShownMs = 3_000;

/**
 * What the list says about saving, floating at the bottom of the screen so that no row moves under a thumb: "Bez
 * połączenia · 3 zmiany czekają", a short "Zapisano" once they are sent, and the changes that were not saved, until
 * closed. An ordinary tick that is saved at once says nothing. The status regions stay mounted, so readers hear the text.
 */
export function SyncTray({ state, connectionLost, readAt, householdId, onDismiss, onReturn }: {
  state: SyncState;
  connectionLost: boolean;
  /** When the server read the shown data (ISO). */
  readAt: string;
  householdId: string;
  onDismiss: () => void;
  /** On the list opened without a connection: the server answers again, so the real page can be loaded. */
  onReturn?: () => void;
}) {
  const [savedSeen, setSavedSeen] = useState(0);
  const { recovered, notices, trouble, changes } = state;
  const line = syncLine(state, connectionLost, readAt) ?? (onReturn ? "Połączenie wróciło" : null);
  const saved = line === null && recovered > savedSeen;

  useEffect(() => {
    if (recovered === 0) return;
    const timer = window.setTimeout(() => setSavedSeen(recovered), savedShownMs);
    return () => window.clearTimeout(timer);
  }, [recovered]);

  // Signed out with something waiting: a refresh would leave the list for the sign-in page on its own.
  const signedOut = changes.length > 0 && trouble === "signed_out";

  return (
    <div className="shopping-sync" data-pause-refresh={signedOut || undefined}>
      <div className="shopping-sync-notices" data-empty={notices.length === 0 || undefined}>
        <div role="status">
          {notices.length > 0 && (
            <>
              <p className="shopping-sync-title">Nie wszystko się zapisało</p>
              <ul>{notices.map((notice) => <li key={notice.id}>{noticeText(notice)}</li>)}</ul>
            </>
          )}
        </div>
        {notices.length > 0 && <button type="button" className="secondary" onClick={onDismiss}>Rozumiem</button>}
      </div>
      <div className="shopping-sync-line" data-empty={(!line && !saved) || undefined} data-saved={saved || undefined}>
        <p role="status">{line ?? (saved ? "Zapisano" : "")}</p>
        {onReturn && !connectionLost && <button type="button" onClick={onReturn}>Odśwież listę</button>}
        {signedOut && <a href={loginPath(`/zakupy?dom=${encodeURIComponent(householdId)}`)}>Zaloguj się</a>}
        {changes.length > 0 && trouble === "refused" && (
          <button type="button" onClick={() => window.location.reload()}>Odśwież stronę</button>
        )}
      </div>
    </div>
  );
}

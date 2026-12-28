"use client";

import { useEffect } from "react";
import { syncPush } from "./push-client";

/** Once for every opening of the app, not for every screen. */
let checked = "";

/** On every page with the app's frame: another account's notifications end here, this person's move to the current session. Never asks. */
export function PushSetup({ userId, publicKey }: { userId: string; publicKey: string | null }) {
  useEffect(() => {
    if (checked === userId) return;
    checked = userId;
    syncPush(userId, publicKey).catch(() => {});
  }, [userId, publicKey]);
  return null;
}

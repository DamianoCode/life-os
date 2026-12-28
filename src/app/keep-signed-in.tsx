"use client";

import { useEffect } from "react";

const dayMs = 24 * 60 * 60 * 1000;
/** Once for every opening of the app and once a day while it stays open, not for every screen. */
let asked = 0;

/**
 * On every page with the app's frame: tells the server that this device is in use. The server extends the session at most
 * once a day and answers with a new cookie, which a page rendered on the server cannot set (`authOptions`).
 */
export function KeepSignedIn() {
  useEffect(() => {
    const ask = () => {
      if (document.visibilityState !== "visible" || Date.now() - asked < dayMs) return;
      const before = asked;
      asked = Date.now();
      // Without a connection the next return to the app asks again.
      fetch("/api/auth/get-session", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })
        .then(async (response) => {
          if (!response.ok) asked = before;
          // Read to the end, or the browser keeps the connection for it.
          await response.text();
        })
        .catch(() => { asked = before; });
    };
    ask();
    document.addEventListener("visibilitychange", ask);
    return () => document.removeEventListener("visibilitychange", ask);
  }, []);
  return null;
}

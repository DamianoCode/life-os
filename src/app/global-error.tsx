"use client";

import { useEffect } from "react";
import { themeFromCookies } from "../lib/theme";
import { ErrorScreen, errorDigest } from "./_errors/error-screen";
import { showTheme } from "./_theme/show-theme";
import "./globals.css";

/** Replaces the whole document when the root layout (or `error.tsx` itself) fails, so it brings its own `<html>` and styles. */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  // No server to ask here. An effect, because this document may also be hydrated over one that already stands.
  useEffect(() => { showTheme(themeFromCookies(document.cookie)); }, []);
  return (
    <html lang="pl">
      <body>
        <title>Coś poszło nie tak · Life OS</title>
        <ErrorScreen title="Coś poszło nie tak" text="Nie udało się uruchomić aplikacji. Spróbuj ponownie za chwilę."
          retry={retry} digest={errorDigest(error)} />
      </body>
    </html>
  );
}

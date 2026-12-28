"use client";

import { ErrorScreen, errorDigest } from "./_errors/error-screen";
import "./globals.css";

/** Replaces the whole document when the root layout (or `error.tsx` itself) fails, so it brings its own `<html>` and styles. */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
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

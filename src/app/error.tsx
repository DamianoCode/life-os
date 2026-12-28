"use client";

import { ErrorScreen, errorDigest } from "./_errors/error-screen";

/** Any page that failed to render; the root layout stays. */
export default function PageError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <ErrorScreen title="Coś poszło nie tak" text="Nie udało się wczytać tej strony. Spróbuj ponownie za chwilę."
      retry={retry} digest={errorDigest(error)} />
  );
}

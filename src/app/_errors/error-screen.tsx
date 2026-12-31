import type { MouseEvent } from "react";
import { Wordmark } from "../_brand/wordmark";

/** The error's identifier in the server log; nothing else about the error is shown. */
export function errorDigest(error: unknown): string | undefined {
  return typeof error === "object" && error !== null && "digest" in error && typeof error.digest === "string"
    ? error.digest : undefined;
}

/**
 * A whole screen for "this did not work": what happened and the way back. No hooks and no data, so it also renders
 * where nothing else does (`global-error`). Both actions are plain links: the empty `href` reloads this address, so
 * "Spróbuj ponownie" also works before hydration.
 */
export function ErrorScreen({ title, text, retry, digest }: {
  title: string;
  text: string;
  /** Re-renders the failed part in place; without it there is nothing to try again. */
  retry?: () => void;
  digest?: string;
}) {
  return (
    <main className="login-screen">
      <section className="login-panel error-panel">
        <p><Wordmark /></p>
        <div role={retry ? "alert" : undefined}>
          <h1>{title}</h1>
          <p>{text}</p>
        </div>
        <p className="error-actions">
          {retry && (
            <a className="primary" href="" onClick={(event: MouseEvent) => {
              event.preventDefault();
              retry();
            }}>Spróbuj ponownie</a>
          )}
          {/* A full load on purpose: it starts from a clean state after an error. */}
          <a className={retry ? "secondary" : "primary"} href="/">Wróć do Pulpitu</a>
        </p>
        {digest && <p className="error-digest">Kod błędu: {digest}</p>}
      </section>
    </main>
  );
}

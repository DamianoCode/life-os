"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, useSyncExternalStore, type FormEvent, type RefObject } from "react";
import type { LinkExisting } from "@/modules/kitchen/link/request";
import type { LinkRecipeDraft } from "@/modules/kitchen/link/types";
import type { RecipeFormHandle } from "./recipe-form";
import { draftSnapshot, linkFillMessage, planLinkFill, type LinkSnapshot } from "./recipe-link-fill";

/** Route Handler that reads a recipe from a link (`src/app/przepisy/import/link/route.ts`). */
export const recipeLinkPath = "/przepisy/import/link";
/** The list's "Dodaj z linku" opens "Nowy przepis" with this anchor and focus on the link field. */
export const recipeLinkAnchor = "link";
const genericFailure = "Nie udało się wczytać przepisu. Spróbuj ponownie albo dodaj go ręcznie.";
/** After this long a read is most likely going through AI (a page without schema.org data), which takes longer. */
export const recipeLinkAiNoticeMs = 4_000;
export const recipeLinkAiNotice = "Czytam stronę przez AI… To może potrwać do minuty.";

type ReadBody =
  | { ok: true; recipe: LinkRecipeDraft; warnings: string[]; existing: LinkExisting }
  | { ok: false; error?: string };

const subscribeNothing = () => () => {};
const useHydrated = () => useSyncExternalStore(subscribeNothing, () => true, () => false);

/**
 * "Link do przepisu" above the "Nowy przepis" form: reads the page's recipe on the server and fills the
 * form for the person to check and save. Only with JavaScript (without it the form works as before).
 * `aiReading`: an AI provider is configured, so a slow read says that AI is reading the page.
 * `initialLink` fills the field (from `?link=`); with `autoRead` it is read once, right after the page loads.
 */
export function RecipeLinkImport({ householdId, form, aiReading, initialLink = "", autoRead = false }: {
  householdId: string; form: RefObject<RecipeFormHandle | null>; aiReading: boolean; initialLink?: string; autoRead?: boolean;
}) {
  const hydrated = useHydrated();
  const inputId = useId();
  const hintId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState(initialLink);
  const [reading, setReading] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [warnings, setWarnings] = useState<string[]>([]);
  const [existing, setExisting] = useState<LinkExisting>({});
  // What the last read put into the form: fields still equal to it are the read's, not the person's.
  const filled = useRef<LinkSnapshot | null>(null);
  // The read in flight; aborted when the page goes away or with "Przerwij", so a late answer fills nothing.
  const inFlight = useRef<AbortController | null>(null);
  // `autoRead` starts one read per mount, even if effects run twice (React's development checks).
  const autoStarted = useRef(false);
  // Shows `recipeLinkAiNotice` once the read takes a while; cleared when the read ends.
  const aiNotice = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearAiNotice = () => {
    if (aiNotice.current !== null) clearTimeout(aiNotice.current);
    aiNotice.current = null;
  };

  useEffect(() => () => {
    inFlight.current?.abort();
    clearAiNotice();
  }, []);

  // "Dodaj z linku" on the list leads here with `#link`.
  useEffect(() => {
    if (hydrated && window.location.hash === `#${recipeLinkAnchor}`) inputRef.current?.focus();
  }, [hydrated]);

  // `?link=` opened from the share sheet or a shortcut: read it as if "Wczytaj" was clicked. Runs once after
  // hydration (the form's handle exists by then); if the page goes away, the cleanup above aborts the read.
  useEffect(() => {
    if (!hydrated || !autoRead || autoStarted.current) return;
    autoStarted.current = true;
    void read(initialLink);
    // React's development checks unmount and mount again; the aborted read then starts once more.
    return () => { autoStarted.current = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the props of the first render decide, once.
  }, [hydrated]);

  if (!hydrated) return null;

  function fail(message: string) {
    setStatus("");
    setError(message);
    requestAnimationFrame(() => inputRef.current?.focus());
  }

  function cancel() {
    clearAiNotice();
    inFlight.current?.abort();
    inFlight.current = null;
    setReading(false);
    setStatus("Przerwano wczytywanie. Formularz został bez zmian.");
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void read(url);
  }

  async function read(value: string) {
    const link = value.trim();
    if (!link) return fail("Wklej link do strony z przepisem.");
    inFlight.current?.abort();
    const request = new AbortController();
    inFlight.current = request;
    const current = () => !request.signal.aborted;
    setError("");
    setWarnings([]);
    setExisting({});
    setStatus("Wczytuję przepis…");
    setReading(true);
    clearAiNotice();
    if (aiReading) {
      aiNotice.current = setTimeout(() => {
        if (inFlight.current === request) setStatus(recipeLinkAiNotice);
      }, recipeLinkAiNoticeMs);
    }
    try {
      let response: Response;
      try {
        response = await fetch(recipeLinkPath, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ householdId, url: link }),
          signal: request.signal,
        });
      } catch {
        return current() ? fail(genericFailure) : undefined;
      }
      if (!current()) return;
      if (response.status === 401) {
        // The session expired while the form was open.
        window.location.assign("/logowanie");
        return;
      }
      const body = await response.json().catch(() => null) as ReadBody | null;
      if (!current()) return;
      if (!body?.ok) return fail(body?.error || genericFailure);
      const handle = form.current;
      if (!handle) return fail(genericFailure);
      const next = draftSnapshot(body.recipe);
      const plan = planLinkFill(handle.snapshot(), filled.current, next);
      handle.fill(plan.fill, body.recipe);
      filled.current = plan.filled;
      setWarnings(body.warnings);
      setExisting(body.existing);
      setStatus(linkFillMessage(plan.kept, body.warnings.length));
      requestAnimationFrame(() => handle.focusTitle());
    } finally {
      if (inFlight.current === request) {
        inFlight.current = null;
        clearAiNotice();
        setReading(false);
      }
    }
  }

  const sameRecipe = existing.byUrl && existing.byTitle && existing.byUrl.id === existing.byTitle.id;

  return (
    <section className="panel recipe-link" aria-labelledby={`${inputId}-heading`}>
      <h2 id={`${inputId}-heading`} className="sr-only">Przepis z linku</h2>
      <form className="recipe-link-form" onSubmit={submit} noValidate>
        <label htmlFor={recipeLinkAnchor}>Link do przepisu</label>
        <div className="recipe-link-row">
          <input ref={inputRef} id={recipeLinkAnchor} type="url" inputMode="url" autoComplete="off" maxLength={2000}
            placeholder="https://" value={url} aria-describedby={hintId} aria-invalid={error ? true : undefined}
            onChange={(event) => { setUrl(event.target.value); setError(""); }} />
          <button type="submit" className="secondary" disabled={reading}>{reading ? "Wczytuję…" : "Wczytaj"}</button>
          {reading && <button type="button" className="quiet" onClick={cancel}>Przerwij</button>}
        </div>
        <span id={hintId} className="recipe-link-hint">
          Wklej adres strony z przepisem. Wypełnię formularz do sprawdzenia, nic nie zapiszę.
        </span>
      </form>
      {error && <p role="alert" className="form-error">{error}</p>}
      <p role="status" className="form-notice recipe-link-status">{status}</p>
      {(existing.byUrl || existing.byTitle) && (
        <div className="recipe-link-existing">
          {existing.byUrl && <p>Ten przepis już masz: <Link href={`/przepisy/${existing.byUrl.id}`}>{existing.byUrl.title}</Link></p>}
          {existing.byTitle && !sameRecipe && (
            <p>Masz już przepis o tej nazwie: <Link href={`/przepisy/${existing.byTitle.id}`}>{existing.byTitle.title}</Link></p>
          )}
        </div>
      )}
      {warnings.length > 0 && (
        <div className="recipe-link-warnings">
          <p>Uwagi z odczytu</p>
          <ul>{warnings.map((item, index) => <li key={index}>{item}</li>)}</ul>
        </div>
      )}
    </section>
  );
}

"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { formatRetryAfter } from "@/modules/ai/rate-limit";
import { chunkCookbookPages, sourcePageInfo, type CookbookChunk } from "@/modules/kitchen/cookbook/chunks";
import {
  chunkPagesLabel, cookbookBookId, cookbookProgress, cookbookQueueRecipes, createCookbookQueue, markCookbookRecipesSaved,
  matchedFragments, savedCookbookQueue, type CookbookImportedRecipe, type CookbookQueue,
} from "@/modules/kitchen/cookbook/import-queue";
import {
  clearCookbookImport, cookbookImportStorageKey, emptyCookbookEdits, loadCookbookEdits, loadCookbookImport, storeCookbookEdits,
  storeCookbookImport, type CookbookImportEdits, type CookbookPageRange, type CookbookSavedImport,
} from "@/modules/kitchen/cookbook/import-session";
import { randomRequestKey } from "@/modules/kitchen/cookbook/import-preview";
import { cookbookMaxPage, cookbookRateLimits } from "@/modules/kitchen/cookbook/limits";
import { PdfTextError, pdfTextlessMessage, type PdfPageText } from "@/modules/kitchen/cookbook/pdf-text";
import { recipeSourceBookMaxLength } from "@/modules/kitchen/validation";
import { StrokeIcon } from "../icons";
import { CookbookPreview, type CookbookSaved } from "./cookbook-import-preview";
import { plural } from "./recipe-text";
import { useCookbookQueue, useSecondsLeft } from "./use-cookbook-queue";

/**
 * The file is read whole into the tab's memory once (PDF.js then takes those bytes to its worker, without a
 * copy). 200 MB is far above a text e-book (usually 2–50 MB); a richly illustrated one may come near it.
 */
export const cookbookFileMaxBytes = 200 * 1024 * 1024;
const dailyFragments = cookbookRateLimits[0].max;

const subscribeNothing = () => () => {};
const useHydrated = () => useSyncExternalStore(subscribeNothing, () => true, () => false);

const fragmentsLabel = (count: number) => `${count} ${plural(count, "porcja", "porcje", "porcji")}`;
const recipesFoundLabel = (count: number) => `${count} ${plural(count, "przepis", "przepisy", "przepisów")}`;
const pagesLabel = (count: number) => `${count} ${plural(count, "strona", "strony", "stron")}`;
const runningLabel = (count: number) => `${count} ${plural(count, "trwającą porcję", "trwające porcje", "trwających porcji")}`;

/** "wróć jutro" when the sliding daily window frees a fragment only in many hours, otherwise "wróć za 2 godz.". */
const comeBack = (retryAfterMs: number) => (retryAfterMs > 6 * 60 * 60 * 1000 ? "wróć jutro" : `wróć ${formatRetryAfter(retryAfterMs)}`);

/** The book's text, only in this tab's memory: never stored, sent to the server only fragment by fragment. */
type Book = {
  /** `cookbookBookId`: the same book and range after a reload. */
  id: string;
  fileName: string;
  range: CookbookPageRange;
  pages: PdfPageText[];
  chunks: CookbookChunk[];
  pagesWithoutText: number;
  printedPageNumbers: boolean;
  /** Fragments this tab read before a reload (0 for a new import). */
  resumed: number;
};

/** What a save leaves to do: fragments to read (or retry) and recipes not saved yet. */
type Left = { fragments: number; resumeAt: number; recipes: number };

type Stage =
  | { name: "pick"; error?: string }
  | { name: "extracting"; done: number; total: number; fileName: string }
  | { name: "ready" }
  | { name: "reading" }
  | { name: "preview" }
  /** `left`: the import goes on (fragments to read, recipes not saved); `null` when it is over. */
  | { name: "done"; saved: CookbookSaved; left: Left | null };

function sessionStore(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/** "Kuchnia_domowa-2024.pdf" → "Kuchnia domowa 2024", for a book without a title in its metadata. */
function titleFromFileName(name: string): string {
  return name.replace(/\.pdf$/i, "").replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, recipeSourceBookMaxLength).trim();
}

const megabytes = (bytes: number) => `${Math.round(bytes / (1024 * 1024))} MB`;

function parseRange(from: string, to: string): CookbookPageRange | string {
  const read = (value: string) => (value.trim() === "" ? null : Number(value));
  const range = { from: read(from), to: read(to) };
  const valid = (page: number | null) => page === null || (Number.isInteger(page) && page >= 1 && page <= cookbookMaxPage);
  if (!valid(range.from) || !valid(range.to)) return `Podaj strony od 1 do ${cookbookMaxPage.toLocaleString("pl-PL")} albo zostaw pola puste.`;
  if (range.from !== null && range.to !== null && range.to < range.from) return "Ostatnia strona nie może być przed pierwszą.";
  return range;
}

/**
 * Import of recipes from a cookbook PDF: pick the file → its text is read on the device (PDF.js) →
 * fragments go one by one to the AI provider → preview → save. The file never leaves the browser;
 * only text, fragment by fragment. Progress is kept in the tab (`import-session.ts`), so a reload or
 * the daily limit does not lose it.
 */
export function CookbookImport({ userId, householdId, recipesHref, importHref }: {
  userId: string;
  householdId: string;
  recipesHref: string;
  importHref: string;
}) {
  const hydrated = useHydrated();
  if (!hydrated) {
    return (
      <div className="panel recipe-empty">
        <h2>Import wymaga JavaScriptu</h2>
        <p>Plik PDF jest czytany w przeglądarce, na tym urządzeniu. Włącz JavaScript i odśwież stronę.</p>
      </div>
    );
  }
  return <CookbookImportFlow userId={userId} householdId={householdId} recipesHref={recipesHref} importHref={importHref} />;
}

function CookbookImportFlow({ userId, householdId, recipesHref, importHref }: {
  userId: string;
  householdId: string;
  recipesHref: string;
  importHref: string;
}) {
  const storageKey = cookbookImportStorageKey(userId, householdId);
  const [stage, setStage] = useState<Stage>({ name: "pick" });
  const [saved, setSaved] = useState<CookbookSavedImport | null>(() => loadCookbookImport(sessionStore(), storageKey));
  const [edits, setEdits] = useState<CookbookImportEdits>(() => (saved ? loadCookbookEdits(sessionStore(), storageKey) : emptyCookbookEdits));
  const [book, setBook] = useState<Book | null>(null);
  const [title, setTitle] = useState(edits.book ?? saved?.book ?? "");
  const [requestKey, setRequestKey] = useState(() => saved?.requestKey ?? randomRequestKey());
  const [storageFull, setStorageFull] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  /** "Przejdź do podglądu" while fragments are still being read: the preview opens once they are in. */
  const [previewWhenIdle, setPreviewWhenIdle] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const extraction = useRef<{ controller: AbortController; done: Promise<unknown> } | null>(null);
  /** Bumped by every file read, so only the last one picked goes on after waiting for the one before. */
  const readTurn = useRef(0);

  // Read by the queue's callbacks, which outlive a render.
  const meta = useRef({ book, title, requestKey });
  useEffect(() => {
    meta.current = { book, title, requestKey };
  });
  const source = useCallback((page: number) => sourcePageInfo(page, meta.current.book?.pages ?? []), []);

  const keep = useCallback((value: CookbookSavedImport) => {
    setStorageFull(!storeCookbookImport(sessionStore(), storageKey, value));
    setSaved(value);
  }, [storageKey]);

  const persist = useCallback((queue: CookbookQueue) => {
    const current = meta.current.book;
    if (!current) return;
    const progress = cookbookProgress(queue);
    keep({
      version: 2,
      bookId: current.id,
      fileName: current.fileName,
      range: current.range,
      book: meta.current.title,
      total: queue.jobs.length,
      resumeAt: progress.current,
      remaining: progress.remaining,
      requestKey: meta.current.requestKey,
      queue: savedCookbookQueue(queue),
    });
  }, [keep]);

  // Written to the tab at once (not in a state updater, which runs later): ending the import right after
  // an edit must not be undone by a late write.
  const editsRef = useRef(edits);
  const changeEdits = useCallback((change: (current: CookbookImportEdits) => CookbookImportEdits) => {
    const next = change(editsRef.current);
    editsRef.current = next;
    storeCookbookEdits(sessionStore(), storageKey, next);
    setEdits(next);
  }, [storageKey]);

  const { queue, start, resume, cancel, clear, update } = useCookbookQueue({ householdId, source, persist });
  // Not on every keystroke in the preview: progress counts the recipes, which deduplicates every copy.
  const progress = useMemo(() => (queue ? cookbookProgress(queue) : null), [queue]);

  // Every stage starts at its heading, for keyboards and screen readers.
  useEffect(() => {
    headingRef.current?.focus();
  }, [stage.name]);

  // Leaving the page ends the extraction; its own cleanup ends the PDF.js worker.
  useEffect(() => () => extraction.current?.controller.abort(), []);

  // The whole book read: on to the preview, unless some fragment failed and may be retried.
  const finishedClean = stage.name === "reading" && progress?.complete && progress.failed.length === 0 && !queue?.pause;
  // Or the person asked for the preview and the fragments already sent are in.
  const idleForPreview = stage.name === "reading" && previewWhenIdle && progress?.running === 0;
  useEffect(() => {
    if (!finishedClean && !idleForPreview) return;
    setPreviewWhenIdle(false);
    setStage({ name: "preview" });
  }, [finishedClean, idleForPreview]);

  // One announcement per fragment and per pause, not per page or per second.
  const finished = progress?.finished ?? 0;
  const pauseKind = queue?.pause?.kind ?? null;
  useEffect(() => {
    if (stage.name !== "reading" || !progress || !queue) return;
    const at = Math.min(progress.current, progress.total);
    const { pause } = queue;
    const reason = pause?.kind === "daily" ? ` Limit na dziś wykorzystany, import wznowi się od porcji ${at}.`
      : pause?.kind === "wait" ? ` ${pause.error}`
      : pause?.kind === "stopped" ? ` ${pause.error}` : "";
    setAnnouncement(`Porcja ${at} z ${progress.total}. Znaleziono ${recipesFoundLabel(progress.recipes)}.${reason}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- announce when a fragment finishes or the pause changes
  }, [finished, pauseKind, stage.name]);

  function startOver() {
    extraction.current?.controller.abort();
    clear();
    clearCookbookImport(sessionStore(), storageKey);
    setSaved(null);
    editsRef.current = emptyCookbookEdits;
    setEdits(emptyCookbookEdits);
    setBook(null);
    setTitle("");
    setRequestKey(randomRequestKey());
    setPreviewWhenIdle(false);
    setStage({ name: "pick" });
  }

  async function readFile(file: File, range: CookbookPageRange) {
    if (file.size > cookbookFileMaxBytes) {
      setStage({ name: "pick", error: `Plik ma ${megabytes(file.size)}. Import czyta pliki do ${megabytes(cookbookFileMaxBytes)}: wybierz zakres stron w mniejszym pliku albo podziel go.` });
      return;
    }
    const turn = (readTurn.current += 1);
    // One extraction at a time: the previous one must finish its cleanup before PDF.js opens another file.
    const previous = extraction.current;
    previous?.controller.abort();
    await previous?.done.catch(() => {});
    if (turn !== readTurn.current) return; // Another file was picked meanwhile.

    const controller = new AbortController();
    setStage({ name: "extracting", done: 0, total: 0, fileName: file.name });
    setAnnouncement(`Czytam tekst pliku ${file.name}.`);
    let lastAnnounced = 0;
    const done = (async () => {
      const pdf = await import("@/modules/kitchen/cookbook/pdf-browser");
      try {
        // Handed over: PDF.js moves these bytes to its worker without a copy.
        const bytes = new Uint8Array(await file.arrayBuffer());
        return await pdf.extractPdfText(bytes, {
          from: range.from ?? undefined,
          to: range.to ?? undefined,
          signal: controller.signal,
          transfer: true,
          onPage: (pageDone, total) => {
            if (controller.signal.aborted) return;
            setStage({ name: "extracting", done: pageDone, total, fileName: file.name });
            if (pageDone === total || pageDone - lastAnnounced >= Math.max(10, Math.ceil(total / 10))) {
              lastAnnounced = pageDone;
              setAnnouncement(`Przeczytano ${pageDone} z ${pagesLabel(total)}.`);
            }
          },
        });
      } finally {
        await pdf.releasePdfWorker();
      }
    })();
    extraction.current = { controller, done };

    let text;
    try {
      text = await done;
    } catch (error) {
      if (controller.signal.aborted) return;
      setStage({ name: "pick", error: error instanceof PdfTextError ? error.message : "Nie udało się odczytać tego pliku. Sprawdź, czy to PDF, i spróbuj ponownie." });
      return;
    } finally {
      if (extraction.current?.done === done) extraction.current = null;
    }
    // Cancelled while PDF.js was cleaning up after the last page: the person asked for no result.
    if (controller.signal.aborted) return;
    if (text.textless) {
      // A scan: nothing goes to the server.
      setStage({ name: "pick", error: pdfTextlessMessage });
      return;
    }
    const chunks = chunkCookbookPages(text.pages);
    if (chunks.length === 0) {
      setStage({ name: "pick", error: "W wybranych stronach nie ma tekstu. Zmień zakres stron." });
      return;
    }
    const id = cookbookBookId(text.pages, range);
    if (saved && saved.bookId !== id) {
      // Another book, another edition or another range: never mixed with the interrupted import, which stays.
      setStage({
        name: "pick",
        error: `Ten plik albo zakres stron różni się od przerwanego importu („${saved.fileName}”). Wybierz ten sam plik albo zacznij od nowa.`,
      });
      return;
    }
    const resumed = saved ? matchedFragments(createCookbookQueue(chunks, saved.queue)) : 0;
    setBook({ id, fileName: file.name, range, pages: text.pages, chunks, pagesWithoutText: text.pagesWithoutText, printedPageNumbers: text.printedPageNumbers, resumed });
    if (!saved) setTitle(text.title ?? titleFromFileName(file.name));
    setStage({ name: "ready" });
  }

  function startReading() {
    if (!book) return;
    start(createCookbookQueue(book.chunks, saved?.queue));
    setStage({ name: "reading" });
  }

  /** Stops sending new fragments; those already sent are paid for, so the preview waits for them. */
  function showPreview() {
    if (!queue) {
      setStage({ name: "preview" });
      return;
    }
    cancel();
    setPreviewWhenIdle(true);
  }

  const recipes = useMemo(
    () => (queue ? cookbookQueueRecipes(queue) : saved ? cookbookQueueRecipes(saved.queue) : []),
    [queue, saved],
  );
  const warnings = queue?.warnings ?? saved?.queue.warnings ?? [];
  // Fragments not read yet (failed ones included): in this tab's queue, or (before the file is picked again) in the kept progress.
  const left: Left = queue && progress
    ? { fragments: progress.remaining, resumeAt: progress.current, recipes: recipes.length }
    : { fragments: saved?.remaining ?? 0, resumeAt: saved?.resumeAt ?? 1, recipes: recipes.length };

  /**
   * After a save. The saved recipes leave the progress (also their copies that later fragments bring
   * back), the request key changes. The import is over only when nothing is left: no fragment to read
   * or retry, no recipe not saved. Otherwise it waits for the person: go on, or end it.
   */
  function afterSave(result: CookbookSaved, savedRecipes: readonly CookbookImportedRecipe[]) {
    const nextKey = randomRequestKey();
    setRequestKey(nextKey);
    meta.current = { ...meta.current, requestKey: nextKey };
    changeEdits((current) => ({ ...current, pending: null }));
    let after: { fragments: number; resumeAt: number; recipes: number };
    if (queue) {
      const next = markCookbookRecipesSaved(queue, savedRecipes);
      update((current) => markCookbookRecipesSaved(current, savedRecipes));
      const nextProgress = cookbookProgress(next);
      after = { fragments: nextProgress.remaining, resumeAt: nextProgress.current, recipes: cookbookQueueRecipes(next).length };
    } else if (saved) {
      const nextQueue = { ...saved.queue, saved: markCookbookRecipesSaved({ ...createCookbookQueue([], saved.queue) }, savedRecipes).saved };
      keep({ ...saved, book: title, requestKey: nextKey, queue: nextQueue });
      after = { fragments: saved.remaining, resumeAt: saved.resumeAt, recipes: cookbookQueueRecipes(nextQueue).length };
    } else {
      after = { fragments: 0, resumeAt: 1, recipes: 0 };
    }
    if (after.fragments === 0 && after.recipes === 0) {
      finish();
      setStage({ name: "done", saved: result, left: null });
      return;
    }
    setStage({ name: "done", saved: result, left: after });
  }

  /** Ends the import: nothing is kept in the tab. */
  function finish() {
    clear();
    clearCookbookImport(sessionStore(), storageKey);
    setSaved(null);
    editsRef.current = emptyCookbookEdits;
    setEdits(emptyCookbookEdits);
  }

  function backToReading() {
    // Back to the pause ("Wznów", "Spróbuj teraz", "Ponów N porcji"): never straight into another paid read.
    setStage(queue ? { name: "reading" } : { name: "pick" });
  }

  let content: ReactNode;
  if (stage.name === "done") {
    content = (
      <ImportDone saved={stage.saved} left={stage.left} headingRef={headingRef} importHref={importHref} recipesHref={recipesHref}
        onReading={backToReading} onPreview={() => setStage({ name: "preview" })}
        onFinish={() => {
          finish();
          setStage({ name: "done", saved: stage.saved, left: null });
        }} />
    );
  } else if (stage.name === "preview") {
    content = (
      <CookbookPreview householdId={householdId} recipes={recipes} warnings={warnings}
        title={title} onTitle={(value) => {
          setTitle(value);
          changeEdits((current) => ({ ...current, book: value }));
        }}
        titles={edits.titles} onTitleChange={(key, value) => changeEdits((current) => ({ ...current, titles: { ...current.titles, [key]: value } }))}
        pending={edits.pending} onPending={(pending) => changeEdits((current) => ({ ...current, pending }))}
        requestKey={requestKey} onKeyReused={() => {
          const nextKey = randomRequestKey();
          setRequestKey(nextKey);
          meta.current = { ...meta.current, requestKey: nextKey };
          if (saved) keep({ ...saved, requestKey: nextKey });
        }}
        headingRef={headingRef}
        left={left.fragments}
        onBack={left.fragments > 0 ? backToReading : null}
        onSaved={afterSave} />
    );
  } else if (stage.name === "reading" && queue && progress && book) {
    content = (
      <ReadingProgress queue={queue} headingRef={headingRef} waitingForPreview={previewWhenIdle}
        onCancel={() => cancel()} onResume={(retryFailed) => {
          setPreviewWhenIdle(false);
          resume(retryFailed);
        }} onPreview={showPreview} />
    );
  } else if (stage.name === "ready" && book) {
    content = (
      <ReadyToRead book={book} title={title} onTitle={setTitle} headingRef={headingRef} saved={saved}
        onStart={startReading} onOther={startOver} />
    );
  } else if (stage.name === "extracting") {
    content = (
      <section className="form-panel cookbook-step" aria-labelledby="cookbook-extract-heading">
        <h2 id="cookbook-extract-heading" ref={headingRef} tabIndex={-1}>Czytam tekst książki</h2>
        <p className="cookbook-lead">Plik zostaje na tym urządzeniu: tekst stron jest wyciągany w przeglądarce.</p>
        <ProgressBar value={stage.done} max={stage.total || 1} label="Postęp czytania pliku" />
        <p className="cookbook-progress-text">
          {stage.total > 0 ? <>Strona {stage.done} z {stage.total}</> : <>Otwieram „{stage.fileName}”…</>}
        </p>
        <div className="import-actions">
          <button type="button" className="secondary" onClick={() => {
            readTurn.current += 1;
            extraction.current?.controller.abort();
            setStage({ name: "pick" });
          }}>Anuluj</button>
        </div>
      </section>
    );
  } else {
    content = (
      <PickFile error={stage.name === "pick" ? stage.error : undefined} saved={saved} recipes={recipes.length} headingRef={headingRef}
        onFile={readFile} onStartOver={startOver} onPreview={() => setStage({ name: "preview" })} />
    );
  }

  return (
    <div className="cookbook-import">
      <p className="sr-only" role="status" aria-live="polite">{announcement}</p>
      {storageFull && stage.name !== "done" && (
        <p className="cookbook-note" role="note">
          Ta karta nie może zapamiętać ostatniego postępu (brak miejsca w przeglądarce). Import działa, ale po odświeżeniu strony wróci do
          ostatniego zapamiętanego stanu.
        </p>
      )}
      {content}
    </div>
  );
}

function ProgressBar({ value, max, label }: { value: number; max: number; label: string }) {
  const percent = Math.round((Math.min(value, max) / max) * 100);
  return (
    <span className="cookbook-bar" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.min(value, max)}>
      <span style={{ width: `${percent}%` }} />
    </span>
  );
}

function PickFile({ error, saved, recipes, headingRef, onFile, onStartOver, onPreview }: {
  error?: string;
  saved: CookbookSavedImport | null;
  recipes: number;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  onFile: (file: File, range: CookbookPageRange) => void;
  onStartOver: () => void;
  onPreview: () => void;
}) {
  const [rangeError, setRangeError] = useState<string | null>(null);
  const [missingFile, setMissingFile] = useState(false);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) {
      setMissingFile(true);
      return;
    }
    setMissingFile(false);
    const range = saved ? saved.range : parseRange(String(form.get("from") ?? ""), String(form.get("to") ?? ""));
    if (typeof range === "string") {
      setRangeError(range);
      return;
    }
    setRangeError(null);
    onFile(file, range);
  }

  const resumeAt = saved ? Math.min(saved.resumeAt, saved.total) : 0;
  return (
    <form className="form-panel field-stack cookbook-step" onSubmit={submit} aria-labelledby="cookbook-pick-heading" noValidate>
      <h2 id="cookbook-pick-heading" ref={headingRef} tabIndex={-1}>{saved ? "Dokończ import" : "Wybierz e-book"}</h2>
      {saved ? (
        <div className="cookbook-resume">
          <p>
            Przerwany import „<strong>{saved.book || saved.fileName}</strong>”: {recipesFoundLabel(recipes)} do zapisania
            {saved.remaining > 0
              ? <>, {fragmentsLabel(saved.remaining)} do odczytu, wznowi się od porcji {resumeAt} z {saved.total}</>
              : <>, wszystkie porcje odczytane</>}.
          </p>
          <p className="cookbook-lead">
            Wybierz ten sam plik („{saved.fileName}”){saved.range.from || saved.range.to ? " — z tym samym zakresem stron" : ""}. Tekst książki
            nie jest zapamiętywany, więc przeglądarka przeczyta go jeszcze raz, a odczytane porcje nie pójdą drugi raz do dostawcy AI.
          </p>
          <div className="import-actions">
            {recipes > 0 && <button type="button" className="secondary" onClick={onPreview}>Pokaż znalezione przepisy</button>}
            <button type="button" className="quiet" onClick={onStartOver}>Zacznij od nowa</button>
          </div>
        </div>
      ) : (
        <p className="cookbook-lead">
          Wskaż e-book w PDF. Plik zostaje na tym urządzeniu: przeglądarka wyciąga z niego tekst, a do dostawcy AI idzie tylko tekst,
          porcjami po kilka stron. Skany bez warstwy tekstu nie zadziałają.
        </p>
      )}
      <label>
        Plik PDF
        <input type="file" name="file" accept=".pdf,application/pdf" className="import-file" aria-invalid={missingFile || undefined}
          aria-describedby={missingFile ? "cookbook-file-error" : undefined} onChange={() => setMissingFile(false)} />
      </label>
      {missingFile && <p id="cookbook-file-error" className="form-error">Wybierz plik PDF.</p>}
      {!saved && (
        <fieldset className="cookbook-range">
          <legend>Zakres stron <small>(opcjonalnie, dla dużych książek)</small></legend>
          <div className="cookbook-range-fields">
            <label>Od strony<input type="number" name="from" min={1} max={cookbookMaxPage} inputMode="numeric" /></label>
            <label>Do strony<input type="number" name="to" min={1} max={cookbookMaxPage} inputMode="numeric" /></label>
          </div>
          <p className="cookbook-hint">Strony pliku, tak jak liczy je przeglądarka PDF. Puste pola: cała książka.</p>
          {rangeError && <p className="form-error" role="alert">{rangeError}</p>}
        </fieldset>
      )}
      {error && <div role="alert" className="import-errors"><p>{error}</p></div>}
      <div className="import-actions">
        <button className="primary">{saved ? "Wczytaj plik i wznów" : "Wczytaj plik"}</button>
      </div>
      <p className="cookbook-hint">Plik do {megabytes(cookbookFileMaxBytes)}. Nic nie jest zapisywane, dopóki nie zatwierdzisz przepisów w podglądzie.</p>
    </form>
  );
}

function ReadyToRead({ book, title, onTitle, headingRef, saved, onStart, onOther }: {
  book: Book;
  title: string;
  onTitle: (title: string) => void;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  saved: CookbookSavedImport | null;
  onStart: () => void;
  onOther: () => void;
}) {
  const [titleError, setTitleError] = useState(false);
  const queue = useMemo(() => createCookbookQueue(book.chunks, saved?.queue), [book.chunks, saved]);
  const progress = cookbookProgress(queue);
  const pagesWithText = book.pages.length - book.pagesWithoutText;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!title.trim()) {
      setTitleError(true);
      return;
    }
    onStart();
  }

  return (
    <form className="form-panel field-stack cookbook-step" onSubmit={submit} aria-labelledby="cookbook-ready-heading" noValidate>
      <h2 id="cookbook-ready-heading" ref={headingRef} tabIndex={-1}>Książka gotowa do odczytu</h2>
      <label>
        Tytuł książki
        <input name="book" value={title} maxLength={recipeSourceBookMaxLength} required autoComplete="off"
          aria-invalid={titleError || undefined} aria-describedby={titleError ? "cookbook-title-error" : "cookbook-title-hint"}
          onChange={(event) => {
            onTitle(event.target.value);
            setTitleError(false);
          }} />
      </label>
      {titleError
        ? <p id="cookbook-title-error" className="form-error">Podaj tytuł książki.</p>
        : <p id="cookbook-title-hint" className="cookbook-hint">Przy przepisach będzie „{title.trim() || "Tytuł"}, s. 12”.</p>}
      <ul className="cookbook-facts">
        <li><strong>{pagesLabel(book.pages.length)}</strong> w pliku{book.range.from || book.range.to ? " (wybrany zakres)" : ""}, {pagesWithText} z tekstem</li>
        <li><strong>{fragmentsLabel(progress.total)}</strong> do odczytu przez AI{book.resumed > 0 && <>, już odczytane: {book.resumed}</>}</li>
        {!book.printedPageNumbers && <li>Plik nie ma numerów stron z książki: przepisy dostaną numer strony pliku („s. 12 pliku”).</li>}
      </ul>
      {progress.remaining > dailyFragments && (
        <p className="cookbook-note" role="note">
          Dziennie można odczytać {dailyFragments} porcji. Ta książka ma ich więcej: import zatrzyma się po limicie, a następnego dnia
          wznowisz go w tej karcie od miejsca, w którym skończył.
        </p>
      )}
      <p className="cookbook-hint">Każda porcja to jedno zapytanie do dostawcy AI. Odczyt typowej porcji trwa do minuty.</p>
      <div className="import-actions">
        <button className="primary">{book.resumed > 0 ? `Wznów od porcji ${progress.current}` : "Odczytaj przepisy"}</button>
        <button type="button" className="secondary" onClick={onOther}>Wybierz inny plik</button>
      </div>
    </form>
  );
}

function ReadingProgress({ queue, headingRef, waitingForPreview, onCancel, onResume, onPreview }: {
  queue: CookbookQueue;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  waitingForPreview: boolean;
  onCancel: () => void;
  onResume: (retryFailed?: boolean) => void;
  onPreview: () => void;
}) {
  const progress = cookbookProgress(queue);
  const { pause } = queue;
  const secondsLeft = useSecondsLeft(pause?.kind === "wait" ? pause.until : null);
  const at = Math.min(progress.current, progress.total);
  const ended = progress.complete;

  return (
    <section className="form-panel cookbook-step" aria-labelledby="cookbook-reading-heading">
      <h2 id="cookbook-reading-heading" ref={headingRef} tabIndex={-1}>{ended ? "Odczyt zakończony" : "Odczytuję przepisy"}</h2>
      <ProgressBar value={progress.finished} max={progress.total} label="Postęp odczytu przepisów" />
      <p className="cookbook-progress-text">
        {ended ? <>Odczytano {progress.total - progress.remaining} z {progress.total} porcji</> : <>Porcja {at} z {progress.total}</>}
        {" · "}znaleziono {recipesFoundLabel(progress.recipes)}
      </p>

      {waitingForPreview && progress.running > 0 && (
        <p className="cookbook-note" role="status">Kończę {runningLabel(progress.running)}, potem otworzę podgląd…</p>
      )}
      {pause?.kind === "wait" && (
        <p className="cookbook-note" role="note">{pause.error} Ponawiam za {secondsLeft} s.</p>
      )}
      {pause?.kind === "daily" && (
        <div className="cookbook-note" role="note">
          <p><strong>Limit na dziś wykorzystany — {comeBack(pause.retryAfterMs)}, import wznowi się od porcji {at}.</strong></p>
          <p>Postęp zostaje w tej karcie, także po odświeżeniu strony. Znalezione przepisy możesz już zapisać.</p>
        </div>
      )}
      {pause?.kind === "stopped" && <div role="alert" className="import-errors"><p>{pause.error}</p></div>}
      {pause?.kind === "cancelled" && !ended && !waitingForPreview && <p className="cookbook-note" role="note">Wstrzymano odczyt. Import wznowi się od porcji {at}.</p>}

      {progress.failed.length > 0 && (
        <div className="import-errors" role={ended ? "alert" : undefined}>
          <p>Nie odczytano {progress.failed.length} porcji{ended ? "" : " (spróbujesz ponownie na końcu)"}:</p>
          <ul>{progress.failed.map((job) => <li key={job.id}>{chunkPagesLabel(job.chunk)}: {job.error}</li>)}</ul>
        </div>
      )}

      <div className="import-actions">
        {!ended && !pause && <button type="button" className="secondary" onClick={onCancel}>Wstrzymaj</button>}
        {!ended && pause && pause.kind !== "wait" && !waitingForPreview && (
          <button type="button" className={pause.kind === "daily" ? "secondary" : "primary"} onClick={() => onResume()}>
            {pause.kind === "daily" ? "Spróbuj teraz" : "Wznów"}
          </button>
        )}
        {ended && progress.failed.length > 0 && (
          <button type="button" className="primary" onClick={() => onResume(true)}>
            Ponów {progress.failed.length} {plural(progress.failed.length, "porcję", "porcje", "porcji")}
          </button>
        )}
        {progress.recipes > 0 && (pause || ended) && !waitingForPreview && (
          <button type="button" className={ended ? "secondary" : "quiet"} onClick={onPreview}>Przejdź do podglądu</button>
        )}
      </div>
    </section>
  );
}

function ImportDone({ saved, left, headingRef, importHref, recipesHref, onReading, onPreview, onFinish }: {
  saved: CookbookSaved;
  left: Left | null;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  importHref: string;
  recipesHref: string;
  onReading: () => void;
  onPreview: () => void;
  onFinish: () => void;
}) {
  const bookHref = `${recipesHref}${recipesHref.includes("?") ? "&" : "?"}ksiazka=${encodeURIComponent(saved.book)}`;
  const added = `${saved.created} ${plural(saved.created, "przepis", "przepisy", "przepisów")}`;
  return (
    <section className="form-panel import-done cookbook-done" aria-labelledby="cookbook-done-heading">
      <span className="recipe-empty-icon" aria-hidden="true"><StrokeIcon size={24}><path d="m5 12.5 4.5 4.5L19 7.5" /></StrokeIcon></span>
      <h2 id="cookbook-done-heading" ref={headingRef} tabIndex={-1}>{left ? "Zapisano przepisy" : "Import zakończony"}</h2>
      <p role="status" className="form-notice">
        {saved.replayed ? `Ten zapis już doszedł wcześniej: dodano ${added} z książki „${saved.book}”.` : `Dodano ${added} z książki „${saved.book}”.`}
      </p>
      {left && (
        <p className="cookbook-hint">
          Import tej książki nie jest skończony:
          {left.fragments > 0 && <> {fragmentsLabel(left.fragments)} do odczytu (wznowi się od porcji {left.resumeAt})</>}
          {left.fragments > 0 && left.recipes > 0 && ","}
          {left.recipes > 0 && <> {recipesFoundLabel(left.recipes)} nie zapisano</>}. Zapisanych przepisów nie będzie już w podglądzie.
        </p>
      )}
      <div className="import-actions">
        <a className="primary" href={bookHref}>Pokaż przepisy z tej książki</a>
        {left && left.fragments > 0 && <button type="button" className="secondary" onClick={onReading}>Wróć do odczytu</button>}
        {left && left.recipes > 0 && <button type="button" className="secondary" onClick={onPreview}>Wróć do podglądu</button>}
        {left
          ? <button type="button" className="quiet" onClick={onFinish}>Zakończ import</button>
          : <a className="secondary" href={importHref}>Importuj kolejną książkę</a>}
      </div>
    </section>
  );
}

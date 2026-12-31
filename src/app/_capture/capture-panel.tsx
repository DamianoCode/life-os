"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { startTransition, useCallback, useEffect, useId, useRef, useState } from "react";
import { timeInWarsaw, todayInWarsaw } from "@/lib/warsaw-date";
import {
  cardsFrom, changeCard, problemOf, savedHref, saveEntryOf, shoppingItemOf, type CaptureCard,
} from "@/modules/capture/cards";
import { rememberedSource, rememberSource } from "@/modules/capture/draft";
import { captureClientTimeoutMs } from "@/modules/capture/limits";
import {
  captureReadPath, captureSavePath, type CaptureReadResponse, type SaveEntry, type SaveRequest, type SaveResponse,
} from "@/modules/capture/protocol";
import { readCapture } from "@/modules/capture/rules";
import type { CaptureContext, CaptureReading, Proposal } from "@/modules/capture/types";
import { plural } from "../_recipes/recipe-text";
import { createSync, newId } from "../_shopping/create-sync";
import { CaptureCardView } from "./capture-card";
import { CaptureComposer } from "./capture-composer";
import type { CaptureSetup } from "./capture-host";
import { kindLabels } from "./capture-text";
import { captureStorage, useCaptureDraft } from "./draft-store";

export type CapturePanelProps = CaptureSetup & {
  /** The draft's text was sent already, from the Pulpit's field. */
  submit?: boolean;
  /** Closes the sheet; the `/dodaj` page has none. */
  onClose?: () => void;
};

type Saved = { card: CaptureCard; href: string; waits?: boolean };
type Answer = { proposals: (Proposal & { person?: string | null })[]; notice?: string };

const offlineError = "Do zapisania potrzebne jest połączenie. Wpis czeka tutaj, zapisz go, gdy sieć wróci.";
const lostAnswer = "Serwer nie odpowiedział. Zapisz jeszcze raz, gdy sieć wróci: nic nie zapisze się podwójnie.";
const byRules = "Wpisy rozpoznano prostymi regułami, sprawdź je uważnie.";
const entries = (count: number) => `${count} ${plural(count, "wpis", "wpisy", "wpisów")}`;

/** `AbortSignal.timeout` and `.any` are missing on older iPhones. */
async function postJson(path: string, body: unknown, { timeoutMs, signal }: { timeoutMs: number; signal?: AbortSignal }): Promise<{ status: number; body: unknown }> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timer = window.setTimeout(abort, timeoutMs);
  signal?.addEventListener("abort", abort);
  if (signal?.aborted) abort();
  try {
    const response = await fetch(path, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), cache: "no-store", redirect: "error", signal: controller.signal,
    });
    return { status: response.status, body: await response.json().catch(() => null) };
  } finally {
    window.clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}

/** Other lists of the same queue on this page (Zakupy, the Pulpit) hear of a change only through the storage event. */
const announceQueue = () => window.dispatchEvent(new StorageEvent("storage", { key: null }));

/**
 * "Dodaj cokolwiek": write, check, save. The rules read the text at once on the device; the model is asked only when they
 * cannot tell and there is a provider. Nothing is saved before "Zapisz".
 */
export function CapturePanel({ userId, household, people, ai, privateView = false, submit = false, onClose }: CapturePanelProps) {
  const router = useRouter();
  const id = useId();
  const { draft, update } = useCaptureDraft(userId, household?.id);
  const { text, cards } = draft;
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<Saved[]>([]);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const readRef = useRef<AbortController | null>(null);
  /** Where focus goes once the next view is on the screen. */
  const focusNext = useRef<"heading" | "field" | "problem" | string | null>(null);
  /** A paid answer for the very same text is not bought again. */
  const known = useRef<{ text: string; answer: Answer } | null>(null);
  const syncRef = useRef<ReturnType<typeof createSync> | null>(null);

  const today = todayInWarsaw();
  const view = saved.length > 0 && cards.length === 0 ? "done" : cards.length > 0 ? "review" : reading ? "reading" : "write";

  useEffect(() => {
    const target = focusNext.current;
    if (!target) return;
    focusNext.current = null;
    if (target === "field") {
      const field = fieldRef.current;
      field?.focus();
      field?.setSelectionRange(field.value.length, field.value.length);
    } else if (target === "problem") {
      const card = listRef.current?.querySelector<HTMLElement>("[data-problem]");
      const input = card?.querySelector<HTMLElement>('[aria-invalid="true"]') ?? card?.querySelector<HTMLElement>("input, select, button");
      input?.focus();
    } else if (target === "heading") headingRef.current?.focus();
    else (listRef.current?.querySelector<HTMLElement>(`[data-card="${target}"] .capture-text input`) ?? headingRef.current)?.focus();
  });

  const show = useCallback((source: string, answer: Answer) => {
    const chosen = household ? rememberedSource(captureStorage(), userId, household.id) : "";
    const valid = chosen === "pool" || people.some((person) => chosen === `private:${person.userId}`);
    update(() => ({ text: source, cards: cardsFrom(answer.proposals, { newId, source: valid ? chosen : "", people, privateView }) }));
    setNotice(answer.notice ?? "");
    setReading(false);
    focusNext.current = "heading";
  }, [household, people, privateView, update, userId]);

  const read = useCallback(async (source: string) => {
    setError("");
    setNotice("");
    setSaved([]);
    const context: CaptureContext = { today: todayInWarsaw(), now: timeInWarsaw(), household: household !== undefined, people };
    const rules: CaptureReading = readCapture(source, context);
    if (rules.proposals.length === 0) {
      setError("Dopisz, co dodać, np. „kup mleko” albo „jutro 17 dentysta”.");
      focusNext.current = "field";
      return;
    }
    if (!rules.ask || !ai) return show(source, rules);
    if (known.current?.text === source) return show(source, known.current.answer);
    if (!navigator.onLine) return show(source, { ...rules, notice: `Bez połączenia. ${byRules}` });

    const controller = new AbortController();
    readRef.current = controller;
    setReading(true);
    focusNext.current = "heading";
    let answer: Answer;
    try {
      const { status, body } = await postJson(captureReadPath, { text: source, household: context.household }, { timeoutMs: captureClientTimeoutMs, signal: controller.signal });
      const result = body as CaptureReadResponse | null;
      if (status === 200 && result?.ok && Array.isArray(result.proposals)) {
        answer = { proposals: result.proposals };
        known.current = { text: source, answer };
      } else {
        const reason = result && !result.ok && typeof result.error === "string" ? result.error : "AI nie odpowiedziało.";
        answer = { ...rules, notice: `${reason} ${byRules}` };
      }
    } catch {
      answer = { ...rules, notice: `Nie udało się połączyć z AI. ${byRules}` };
    }
    if (readRef.current !== controller) return;
    readRef.current = null;
    show(source, answer);
  }, [ai, household, people, show]);

  /** "Pokaż od razu": the rules' reading, without waiting for the model. */
  function skipReading() {
    readRef.current?.abort();
    readRef.current = null;
    const context: CaptureContext = { today: todayInWarsaw(), now: timeInWarsaw(), household: household !== undefined, people };
    show(text, { ...readCapture(text, context), notice: byRules });
  }

  // The panel opens with the sheet: on the text sent from the Pulpit, on the cards waiting, or on the empty field.
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (cards.length > 0) headingRef.current?.focus();
    else if (submit && text.trim()) void read(text);
    else if (onClose) fieldRef.current?.focus();
  }, [cards.length, onClose, read, submit, text]);
  useEffect(() => () => { readRef.current?.abort(); readRef.current = null; }, []);

  const change = (card: CaptureCard, values: Partial<CaptureCard>) => {
    const source = values.source;
    if (source && household) rememberSource(captureStorage(), userId, household.id, source);
    update((before) => ({
      ...before,
      cards: before.cards.map((item) => {
        if (item.id === card.id) return changeCard(item, values, today);
        // One choice fills the other expenses still without one; a choice already made stays.
        return source && item.kind === "expense" && item.source === "" ? { ...item, source, problem: undefined } : item;
      }),
    }));
  };

  function remove(card: CaptureCard) {
    const index = cards.findIndex(({ id: other }) => other === card.id);
    const next = cards[index + 1] ?? cards[index - 1];
    focusNext.current = next?.id ?? "field";
    update((before) => ({ ...before, cards: before.cards.filter(({ id: other }) => other !== card.id) }));
  }

  function addShopping(items: CaptureCard[], onSettled: (sent: boolean) => void) {
    if (!household) return;
    const sync = syncRef.current ??= createSync(userId, household.id, () => {
      announceQueue();
      startTransition(() => router.refresh());
    });
    const sent = sync.add(items.map((card) => shoppingItemOf(card)!));
    announceQueue();
    void sent.then(onSettled);
  }

  async function save() {
    if (saving || cards.length === 0) return;
    setSaving(true);
    setError("");
    const problems = new Map<string, NonNullable<CaptureCard["problem"]>>();
    for (const card of cards) {
      const problem = problemOf(card, { today, household: household !== undefined });
      if (problem) problems.set(card.id, problem);
    }
    const ready = cards.filter(({ id: card }) => !problems.has(card));
    const done = new Map<string, Saved>();
    const link = (card: CaptureCard): Saved => ({ card, href: savedHref(card, { today, householdId: household?.id }) });

    // The list's queue keeps them from here on, with or without a connection.
    const shopping = ready.filter(({ kind }) => kind === "shopping");
    // From now on some of it may be saved, so the text must not be read into new entries again; the cards stay.
    if (ready.length > 0) update((before) => ({ ...before, text: "" }));
    if (shopping.length > 0) {
      for (const card of shopping) done.set(card.id, link(card));
      // At once, before any waiting: a page closed now must not add them again from the draft.
      update((before) => ({ ...before, cards: before.cards.filter((card) => !done.has(card.id)) }));
      addShopping(shopping, (sent) => {
        if (!sent) setSaved((before) => before.map((item) => item.card.kind === "shopping" ? { ...item, waits: true } : item));
      });
    }

    const others = ready.filter(({ kind }) => kind !== "shopping");
    let general = "";
    if (others.length > 0) {
      const refuseAll = (message: string) => { for (const card of others) problems.set(card.id, { message }); };
      if (!navigator.onLine) refuseAll(offlineError);
      else {
        const request: SaveRequest = { userId, entries: others.map((card) => saveEntryOf(card, { today, householdId: household?.id })).filter((entry): entry is SaveEntry => entry !== null) };
        try {
          const { status, body } = await postJson(captureSavePath, request, { timeoutMs: 20_000 });
          const answer = body as SaveResponse | null;
          if (status === 200 && answer?.ok && Array.isArray(answer.results)) {
            const results = new Map(answer.results.map((result) => [result.id, result]));
            for (const card of others) {
              const result = results.get(card.id);
              if (result?.status === "saved") done.set(card.id, link(card));
              else problems.set(card.id, { message: result?.error ?? lostAnswer, field: result?.status === "refused" ? result.field : undefined });
            }
          } else if (answer && !answer.ok && typeof answer.error === "string" && status < 500) general = answer.error;
          else refuseAll(lostAnswer);
        } catch {
          refuseAll(lostAnswer);
        }
      }
    }

    const left = cards.length - done.size;
    update((before) => {
      const rest = before.cards.filter((card) => !done.has(card.id)).map((card) => problems.has(card.id) ? { ...card, problem: problems.get(card.id) } : card);
      return { ...before, cards: rest };
    });
    setSaved((before) => [...before, ...done.values()]);
    setNotice(done.size > 0 && left > 0 ? `Zapisano ${entries(done.size)}. Zostało: ${entries(left)}, sprawdź powód przy każdym.` : "");
    setError(general);
    setSaving(false);
    focusNext.current = left === 0 ? "heading" : "problem";
    if ([...done.values()].some(({ card }) => card.kind !== "shopping")) startTransition(() => router.refresh());
  }

  function back() {
    update((before) => ({ ...before, cards: [] }));
    setNotice("");
    setError("");
    setSaved([]);
    focusNext.current = "field";
  }

  function restart() {
    setSaved([]);
    focusNext.current = "field";
  }

  const query = household ? `?dom=${encodeURIComponent(household.id)}` : "";
  const title = { write: "Dodaj", reading: "Rozkładam tekst…", review: `Sprawdź ${entries(cards.length)}`, done: `Zapisano ${entries(saved.length)}` }[view];
  const waits = saved.some((item) => item.waits);

  return (
    <div className="plan-sheet-body capture-body" data-view={view} onKeyDown={(event) => {
      if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && view === "review") {
        event.preventDefault();
        void save();
      }
    }}>
      <div className="plan-sheet-header">
        {onClose && <span className="sheet-handle" aria-hidden="true" />}
        <h2 id="capture-title" ref={headingRef} tabIndex={-1}>{title}</h2>
        {onClose && <button type="button" className="quiet plan-sheet-close" onClick={onClose}>Zamknij</button>}
      </div>

      {view === "write" && (
        <>
          <CaptureComposer ref={fieldRef} id={`${id}-text`} label="Dodaj cokolwiek" rows={3} value={text} invalid={error !== ""}
            describedBy={[error && `${id}-error`, `${id}-hint`].filter(Boolean).join(" ")}
            onChange={(value) => { setError(""); update((before) => ({ ...before, text: value })); }} onSubmit={() => void read(text)} />
          {error && <p id={`${id}-error`} role="alert" className="form-error">{error}</p>}
          <p id={`${id}-hint`} className="plan-sheet-note">
            Napisz lub podyktuj kilka rzeczy naraz, po przecinku. Przed zapisem wszystko sprawdzisz.
            {ai && " Tekst, którego nie rozpoznają proste reguły, trafia do dostawcy AI."}
          </p>
          <nav className="capture-forms" aria-label="Pełne formularze">
            <span aria-hidden="true">Pełny formularz:</span>
            <Link href={`/zadania${query}`} onClick={onClose}>Zadanie</Link>
            <Link href={`/kalendarz${query ? `${query}&` : "?"}panel=${today}&wydarzenie=nowe`} onClick={onClose}>Wydarzenie</Link>
            {household && <Link href={`/budzet${query}`} onClick={onClose}>Wydatek lub paragon</Link>}
          </nav>
        </>
      )}

      {view === "reading" && (
        <div className="capture-reading">
          <p className="plan-sheet-note">Czyta je dostawca AI, zwykle kilka sekund.</p>
          <blockquote>{text}</blockquote>
          <button type="button" className="secondary" onClick={skipReading}>Pokaż od razu, bez AI</button>
        </div>
      )}

      {view === "review" && (
        <>
          {notice && <p className="capture-notice" role="status">{notice}</p>}
          <ol className="capture-cards" ref={listRef} inert={saving}>
            {cards.map((card, index) => (
              <CaptureCardView key={card.id} card={card} position={index + 1} total={cards.length} today={today} userId={userId} household={household}
                people={people} onChange={(values) => change(card, values)} onRemove={() => remove(card)} />
            ))}
          </ol>
          <div className="capture-save">
            {error && <p role="alert" className="form-error">{error}</p>}
            <button type="button" className="primary" aria-disabled={saving || undefined} aria-keyshortcuts="Control+Enter" onClick={() => void save()}>
              {saving ? "Zapisywanie…" : `Zapisz ${entries(cards.length)}`}
            </button>
            {text !== "" && <button type="button" className="quiet" disabled={saving} onClick={back}>Zmień tekst</button>}
          </div>
        </>
      )}

      {view === "done" && (
        <>
          <ul className="capture-saved">
            {saved.map(({ card, href }) => (
              <li key={card.id}>
                <Link href={href} onClick={onClose}><strong>{card.text}</strong><span>{kindLabels[card.kind]}</span></Link>
              </li>
            ))}
          </ul>
          {waits && <p className="capture-notice" role="status">Zakupy czekają na tym urządzeniu i wyślą się, gdy wróci połączenie.</p>}
          <div className="capture-save">
            <button type="button" className="primary" onClick={restart}>Dodaj coś jeszcze</button>
            {onClose && <button type="button" className="quiet" onClick={onClose}>Gotowe</button>}
          </div>
        </>
      )}
    </div>
  );
}

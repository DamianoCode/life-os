"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { loginPath } from "@/lib/return-path";
import { recentKey, readRecent, rememberHit, type RecentHit } from "@/modules/search/recent";
import {
  noResults, pageSize, searchAnswerPath, searchHref, searchKindLabels, searchPath, searchTextMaxLength,
  type SearchHit, type SearchKind, type SearchRequest, type SearchResponse, type SearchResults,
} from "@/modules/search/types";
import { openCapture } from "../_capture/capture-bus";
import { captureStorage, useCaptureDraft } from "../_capture/draft-store";
import { StrokeIcon } from "../icons";
import { takeSearch } from "./search-bus";
import { KindIcon, resultCount, SearchGroups } from "./search-results";

export type SearchSetup = { userId: string; household?: { id: string; name: string } };

/** Long enough to skip most letters of a word being typed, short enough not to be noticed. */
const typingPauseMs = 180;
const timeoutMs = 10_000;

type Trouble = "offline" | "session" | { message: string };

const tidy = (text: string) => text.trim().replace(/\s+/g, " ");
/** As the server counts it (`parseQuery`): fewer is nothing to search for. */
const enough = (text: string) => (text.match(/[\p{L}\p{N}]/gu)?.length ?? 0) >= 2;

async function ask(request: SearchRequest, controller: AbortController): Promise<SearchResults | Trouble> {
  let response: Response;
  const timer = window.setTimeout(() => controller.abort("timeout"), timeoutMs);
  try {
    response = await fetch(searchAnswerPath, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(request), cache: "no-store", signal: controller.signal,
    });
  } catch {
    return "offline";
  } finally {
    window.clearTimeout(timer);
  }
  if (response.status === 401) return "session";
  // The proxy answers, the app behind it does not.
  if (response.status >= 502 && response.status <= 504) return "offline";
  const body = await response.json().catch(() => null) as SearchResponse | null;
  if (body?.ok) return body.results;
  return { message: body?.error ?? "Nie udało się wyszukać. Spróbuj ponownie." };
}

/**
 * The search field with its results, in the sheet and on `/szukaj`. Arrows walk between the field and the results (real
 * focus on real links, so a screen reader and Enter work as on any page); Enter in the field opens the whole page of results.
 */
export function SearchPanel({ userId, household, initial, kind = null, shown, onClose, inputRef }: SearchSetup & {
  /** What the page was rendered with; the sheet starts empty. */
  initial?: { text: string; results: SearchResults };
  kind?: SearchKind | null;
  /** Hits of the one kind asked for with "Pokaż więcej". */
  shown?: number;
  /** The sheet closes itself; `restore`: focus goes back to where it was. */
  onClose?: (options: { restore: boolean }) => void;
  inputRef?: RefObject<HTMLInputElement | null>;
}) {
  const [text, setText] = useState(initial?.text ?? "");
  const [results, setResults] = useState(initial?.results ?? noResults);
  const [answered, setAnswered] = useState(tidy(initial?.text ?? ""));
  const [trouble, setTrouble] = useState<Trouble | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [recent, setRecent] = useState<RecentHit[]>([]);
  const ownInput = useRef<HTMLInputElement>(null);
  const input = inputRef ?? ownInput;
  const root = useRef<HTMLDivElement>(null);
  const { draft, update } = useCaptureDraft(userId, household?.id);
  const router = useRouter();
  const onPage = initial !== undefined;
  const householdId = household?.id;
  const wanted = tidy(text);
  const searching = enough(wanted) && wanted !== answered && !trouble;

  useEffect(() => { setRecent(readRecent(captureStorage(), recentKey(userId, householdId))); }, [userId, householdId]);

  useEffect(() => {
    if (!onPage) return;
    // Typed before the page ran its JavaScript, or "Wstecz" to an address that typing had changed since the page was made.
    const inAddress = new URLSearchParams(window.location.search).get("q") ?? "";
    const typed = input.current?.value ?? "";
    setText((before) => typed !== before ? typed : inAddress);
    return takeSearch(() => { input.current?.focus(); input.current?.select(); });
  }, [onPage, input]);

  useEffect(() => {
    if (wanted === answered) return;
    if (!enough(wanted)) {
      setResults(noResults);
      setAnswered(wanted);
      setTrouble(null);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      const answer = await ask({ text: wanted, householdId: householdId ?? null, kind }, controller);
      // Replaced by the next one; giving up on a slow answer is a trouble to show.
      if (controller.signal.aborted && controller.signal.reason !== "timeout") return;
      if (typeof answer === "string" || "message" in answer) return setTrouble(answer);
      setTrouble(null);
      setResults(answer);
      setAnswered(wanted);
    }, typingPauseMs);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [wanted, answered, householdId, kind, attempt]);

  // The page's address follows, so a reload and "Wstecz" come back to what is shown. The sheet leaves no trace.
  useEffect(() => {
    if (!onPage || wanted !== answered) return;
    const params = new URLSearchParams(window.location.search);
    if ((params.get("q") ?? "") === answered) return;
    // `null`, not the current state: Next.js only syncs its router with a replaceState it did not make itself.
    window.history.replaceState(null, "", searchHref({ householdId, text: answered, kind }));
  }, [onPage, wanted, answered, householdId, kind]);

  useEffect(() => {
    if (trouble !== "offline") return;
    const retry = () => { setTrouble(null); setAttempt((count) => count + 1); };
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [trouble]);

  const opened = useCallback((hitKind: SearchKind, hit: SearchHit | RecentHit) => {
    const title = typeof hit.title === "string" ? hit.title : hit.title.text;
    rememberHit(captureStorage(), recentKey(userId, householdId), { kind: hitKind, id: hit.id, title, href: hit.href });
  }, [userId, householdId]);
  /** A link in a new tab leaves the sheet open. */
  const leave = (event: { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }) => {
    if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) onClose?.({ restore: false });
  };

  function walk(event: KeyboardEvent<HTMLDivElement>) {
    if (event.ctrlKey || event.metaKey || event.altKey || event.nativeEvent.isComposing) return;
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    const inField = event.target === input.current;
    if (step === 0) {
      // Writing goes on from a result as well.
      if (!inField && event.key.length === 1 && event.key !== " " && event.key !== "/") input.current?.focus();
      return;
    }
    const items = [input.current, ...root.current?.querySelectorAll<HTMLElement>("[data-search-item]") ?? []].filter((item) => item !== null);
    const at = items.indexOf(event.target as HTMLElement);
    if (at < 0) return;
    event.preventDefault();
    items[Math.min(items.length - 1, Math.max(0, at + step))].focus();
  }

  function add() {
    // Cards waiting to be checked come first, and text already written there is not lost.
    if (draft.cards.length === 0) update((before) => ({ ...before, text: before.text.trim() && before.text.trim() !== wanted ? `${before.text.trimEnd()}\n${wanted}` : wanted }));
    onClose?.({ restore: true });
    openCapture();
  }

  const nothing = enough(wanted) && wanted === answered && results.total === 0;
  const status = trouble ? "" : searching ? "" : !enough(wanted) ? "" : nothing ? `Brak wyników dla „${answered}”.`
    : `${resultCount(results.total)}${results.similar ? " podobnych" : ""}.`;
  return (
    <div ref={root} className="search-panel" onKeyDown={walk}>
      <form className="search-form" role="search" action={searchPath} method="get" onSubmit={(event) => {
        // On the page the results are here already; the phone's "Szukaj" key only puts the keyboard away.
        event.preventDefault();
        if (onPage) return input.current?.blur();
        if (!enough(wanted)) return;
        onClose?.({ restore: false });
        router.push(searchHref({ householdId, text: wanted }));
      }}>
        {householdId && <input type="hidden" name="dom" value={householdId} />}
        {kind && <input type="hidden" name="rodzaj" value={searchKindLabels[kind].param} />}
        <span className="search-field">
          <StrokeIcon size={20}><path d="M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5 20 20" /></StrokeIcon>
          <input ref={input} type="search" name="q" value={text} maxLength={searchTextMaxLength} aria-label="Czego szukasz?" placeholder="Czego szukasz?"
            enterKeyHint="search" autoComplete="off" autoCapitalize="none" spellCheck={false}
            onChange={(event) => { setText(event.target.value); setTrouble(null); }} />
        </span>
        {onClose ? <button type="button" className="quiet" onClick={() => onClose({ restore: true })}>Zamknij</button>
          : <noscript><button className="secondary">Szukaj</button></noscript>}
      </form>
      <p className="sr-only" role="status">{status}</p>
      <div className="search-body" aria-busy={searching || undefined}>
        {kind && <p className="search-note">Tylko: {searchKindLabels[kind].label.toLowerCase()}. <Link href={searchHref({ householdId, text: wanted })}>Szukaj wszędzie</Link></p>}
        {trouble ? (
          <div className="search-trouble" role="alert">
            {trouble === "session" ? <p>Sesja wygasła. <Link href={loginPath(searchHref({ householdId }))}>Zaloguj się ponownie</Link></p>
              : trouble === "offline" ? <p>Brak połączenia. Szukanie działa tylko z siecią; gdy wróci, wyniki pojawią się tutaj.</p> : <p>{trouble.message}</p>}
            {trouble !== "session" && <button type="button" className="secondary" onClick={() => { setTrouble(null); setAttempt((count) => count + 1); }}>Spróbuj ponownie</button>}
          </div>
        ) : !enough(wanted) ? (
          recent.length > 0 ? (
            <section className="search-group" aria-labelledby="search-recent">
              <div className="search-group-heading"><h2 id="search-recent">Ostatnio otwierane</h2></div>
              <ul>
                {recent.map((hit) => (
                  <li key={`${hit.kind}:${hit.id}`}>
                    <Link href={hit.href} prefetch={false} className="search-hit" data-search-item onClick={(event) => { opened(hit.kind, hit); leave(event); }}>
                      <span className="search-hit-icon"><KindIcon kind={hit.kind} /></span>
                      <span className="search-hit-text">
                        <span className="search-hit-title">{hit.title}</span>
                        <span className="search-hit-details"><span className="sr-only">, </span>{searchKindLabels[hit.kind].label}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : <p className="search-note">Szukaj w zadaniach, wydarzeniach, przepisach, zakupach, zapasach i wydatkach. Wystarczą dwie litery albo kwota.</p>
        ) : nothing ? (
          <div className="search-nothing">
            <p>Nic nie pasuje do „{answered}”.</p>
            <button type="button" className="secondary" data-search-item onClick={add}>Dodaj „{answered}”</button>
          </div>
        ) : (
          <SearchGroups results={results} householdId={householdId} only={kind} onLeave={() => onClose?.({ restore: false })}
            onOpen={(hitKind, hit, event) => { opened(hitKind, hit); leave(event); }} />
        )}
        {kind && !trouble && <MoreHits results={results} kind={kind} householdId={householdId} shown={shown ?? pageSize} />}
      </div>
    </div>
  );
}

function MoreHits({ results, kind, householdId, shown }: { results: SearchResults; kind: SearchKind; householdId?: string; shown: number }) {
  const [group] = results.groups;
  if (!group || group.total <= group.hits.length) return null;
  return (
    <p className="search-more">
      <span>Pokazano {group.hits.length} z {group.total}</span>
      <Link className="secondary" scroll={false} href={searchHref({ householdId, text: results.query, kind, shown: Math.max(shown, group.hits.length) + pageSize })}>Pokaż więcej</Link>
    </p>
  );
}

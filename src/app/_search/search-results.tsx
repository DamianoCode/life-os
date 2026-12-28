import Link from "next/link";
import type { MouseEvent, ReactNode } from "react";
import { searchHref, searchKindLabels, type Marked, type SearchHit, type SearchKind, type SearchResults } from "@/modules/search/types";
import { ModuleIcon, StrokeIcon, type ModuleId } from "../icons";
import { plural } from "../_recipes/recipe-text";

const modules: Partial<Record<SearchKind, ModuleId>> = {
  task: "zadania", event: "kalendarz", recipe: "przepisy", meal: "jadlospis", shopping: "zakupy", pantry: "zapasy", expense: "budzet", bill: "budzet", goal: "budzet",
};

export const resultCount = (count: number) => `${count} ${plural(count, "wynik", "wyniki", "wyników")}`;

export function KindIcon({ kind, size = 18 }: { kind: SearchKind; size?: number }) {
  const module = modules[kind];
  if (module) return <ModuleIcon module={module} size={size} />;
  return (
    <StrokeIcon size={size}>
      {kind === "price"
        ? <path d="M4 12.5V5h7.5l8.5 8.5-7.5 7.5zM8 9h.01" />
        : <path d="M4.5 7h9M17.5 7h2M4.5 12h3M11.5 12h8M4.5 17h11M15.5 5v4M9.5 10v4M17.5 15v4" />}
    </StrokeIcon>
  );
}

function MarkedText({ value: { text, marks } }: { value: Marked }) {
  const parts: ReactNode[] = [];
  let at = 0;
  for (const [from, to] of marks) {
    if (from > at) parts.push(text.slice(at, from));
    parts.push(<mark key={from}>{text.slice(from, to)}</mark>);
    at = to;
  }
  return <>{parts}{text.slice(at)}</>;
}

export type OpenHit = (kind: SearchKind, hit: SearchHit, event: MouseEvent) => void;

function Hit({ kind, hit, onOpen }: { kind: SearchKind; hit: SearchHit; onOpen?: OpenHit }) {
  const details = [hit.done, ...hit.details, hit.scope && (hit.scope === "shared" ? "wspólne" : "prywatne")].filter(Boolean).join(" · ");
  return (
    <li>
      <Link href={hit.href} prefetch={false} className="search-hit" data-search-item data-done={hit.done ? "" : undefined} onClick={(event) => onOpen?.(kind, hit, event)}>
        <span className="search-hit-icon"><KindIcon kind={kind} /></span>
        <span className="search-hit-text">
          <span className="search-hit-title"><MarkedText value={hit.title} /></span>
          {hit.snippet && <span className="search-hit-snippet"><span className="sr-only">, </span><MarkedText value={hit.snippet} /></span>}
          {details && <span className="search-hit-details"><span className="sr-only">, </span>{details}</span>}
        </span>
        {hit.amount && <span className="search-hit-amount"><span className="sr-only">, </span><MarkedText value={hit.amount} /></span>}
      </Link>
    </li>
  );
}

/** The groups found. The page renders it on the server too, so it works without JavaScript. */
export function SearchGroups({ results, householdId, only, onOpen, onLeave }: {
  results: SearchResults;
  householdId?: string;
  /** One kind is shown whole: no "Pokaż wszystkie". */
  only: SearchKind | null;
  onOpen?: OpenHit;
  /** "Pokaż wszystkie" was followed. */
  onLeave?: () => void;
}) {
  return (
    <>
      {results.similar && <p className="search-note">Nic nie pasuje dokładnie. Podobne:</p>}
      {results.groups.map(({ kind, total, hits }) => {
        const { label } = searchKindLabels[kind];
        return (
          <section key={kind} className="search-group" aria-labelledby={`search-group-${kind}`}>
            <div className="search-group-heading">
              <h2 id={`search-group-${kind}`}>{label}</h2>
              <span aria-label={resultCount(total)}>{total}</span>
              {!only && total > hits.length && (
                <Link href={searchHref({ householdId, text: results.query, kind })} prefetch={false} data-search-item onClick={onLeave}>
                  Pokaż wszystkie<span className="sr-only">: {label}</span>
                </Link>
              )}
            </div>
            <ul>{hits.map((hit) => <Hit key={hit.id} kind={kind} hit={hit} onOpen={onOpen} />)}</ul>
          </section>
        );
      })}
    </>
  );
}

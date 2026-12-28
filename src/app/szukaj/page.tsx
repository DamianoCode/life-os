import { search } from "@/modules/search/service";
import {
  groupSize, maxShown, pageSize, searchHref, searchKindLabels, searchKinds, searchTextMaxLength,
} from "@/modules/search/types";
import { recipeSession } from "../_recipes/recipe-page";
import { SearchPanel } from "../_search/search-panel";
import { AppShell } from "../app-shell";

// Never the text searched for: titles stay in the browser's history.
export const metadata = { title: "Szukaj" };
export const viewport = { viewportFit: "cover" };

const first = (value: string | string[] | undefined) => Array.isArray(value) ? value[0] : value;

/** Hits of one kind: whole pages, at most `maxShown`. */
function shownCount(value: string | undefined) {
  const asked = /^\d{1,6}$/.test(value ?? "") ? Number(value) : 0;
  return Math.min(maxShown, Math.max(1, Math.ceil(asked / pageSize)) * pageSize);
}

/** The search as a page: "Pokaż wszystkie", and where "Szukaj" in the frame leads without JavaScript. */
export default async function SearchPage({ searchParams }: { searchParams: Promise<Record<"dom" | "q" | "rodzaj" | "ile", string | string[] | undefined>> }) {
  const query = await searchParams;
  const dom = first(query.dom);
  // Signing in comes back here without the text, which would otherwise be copied into another address.
  const { user, households } = await recipeSession(searchHref({ householdId: dom }));
  const household = dom ? households.find(({ id }) => id === dom) : households[0];
  const text = (first(query.q) ?? "").slice(0, searchTextMaxLength);
  const kind = searchKinds.find((name) => searchKindLabels[name].param === first(query.rodzaj)) ?? null;
  const shown = shownCount(first(query.ile));
  const results = await search(user.id, { text, householdId: household?.id, kind, limit: kind ? shown : groupSize });

  return (
    <AppShell searching userId={user.id} userName={user.name} households={households} household={household}
      householdHref={(item) => searchHref({ householdId: item.id, text, kind })}>
      <main className="page search-page">
        <header className="page-title"><h1>Szukaj</h1>{household && <p>{household.name}</p>}</header>
        {dom && !household && <p className="form-error">To gospodarstwo jest niedostępne. Szukasz tylko w swoich prywatnych rzeczach.</p>}
        <div className="panel">
          <SearchPanel key={`${household?.id}:${kind}:${shown}`} userId={user.id} household={household && { id: household.id, name: household.name }}
            initial={{ text, results }} kind={kind} shown={shown} />
        </div>
      </main>
    </AppShell>
  );
}

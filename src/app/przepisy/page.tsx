import Link from "next/link";
import { todayInWarsaw } from "@/lib/warsaw-date";
import { matchRecipesToPantry } from "@/modules/kitchen/pantry-match";
import { listRecipes, listRecipesWithIngredients } from "@/modules/kitchen/recipes";
import { listPantryItems } from "@/modules/pantry/service";
import { PantryMatches } from "../_recipes/pantry-matches";
import { NoHouseholdNote, recipeSession, recipesHref, type Household } from "../_recipes/recipe-page";
import { ingredientCountLabel, prepTimeLabel, servingsLabel } from "../_recipes/recipe-text";
import { AppShell } from "../app-shell";
import { StrokeIcon } from "../icons";

export const viewport = { viewportFit: "cover" };

const first = (value: string | string[] | undefined) => Array.isArray(value) ? value[0] : value;

/** `?widok=z-zapasow` ranks recipes by what the pantry covers; no `widok` is the whole book. */
type RecipesView = "wszystkie" | "z-zapasow";
const viewLabels: Record<RecipesView, string> = { wszystkie: "Wszystkie", "z-zapasow": "Z tego, co mam" };

function viewHref(household: Household | undefined, view: RecipesView, product?: string) {
  const params = new URLSearchParams();
  if (household) params.set("dom", household.id);
  if (view !== "wszystkie") params.set("widok", view);
  if (product) params.set("produkt", product);
  const search = params.toString();
  return search ? `/przepisy?${search}` : "/przepisy";
}

/** Recipes and pantry in two queries, matched in memory. */
async function loadMatches(userId: string, householdId: string, today: string, product: string) {
  const [recipes, pantry] = await Promise.all([
    listRecipesWithIngredients(userId, householdId),
    listPantryItems(userId, householdId),
  ]);
  return {
    pantryEmpty: !pantry.some(({ quantity }) => quantity > 0),
    matches: matchRecipesToPantry(recipes, pantry, today, { product: product || undefined }),
  };
}

export default async function RecipesPage({ searchParams }: {
  searchParams: Promise<{ dom?: string | string[]; q?: string | string[]; widok?: string | string[]; produkt?: string | string[] }>;
}) {
  const { user, households } = await recipeSession();
  const query = await searchParams;
  const dom = first(query.dom);
  const household = dom ? households.find(({ id }) => id === dom) : households[0];
  const view: RecipesView = household && first(query.widok) === "z-zapasow" ? "z-zapasow" : "wszystkie";
  const search = (first(query.q) ?? "").trim().slice(0, 120);
  const product = (first(query.produkt) ?? "").trim().slice(0, 120);
  const today = todayInWarsaw();
  const recipes = household && view === "wszystkie" ? await listRecipes(user.id, household.id, search || undefined) : [];
  const fromPantry = household && view === "z-zapasow" ? await loadMatches(user.id, household.id, today, product) : null;
  const newHref = household ? `/przepisy/nowy?dom=${encodeURIComponent(household.id)}` : "/przepisy/nowy";

  return (
    <AppShell module="przepisy" userName={user.name} households={households} household={household} householdHref={(item) => viewHref(item, view)}>
      <main className="page recipes-page">
        <header className="recipes-header">
          <div className="page-title">
            <h1>Przepisy</h1>
            {household && <p>{household.name}</p>}
          </div>
          {household && (
            <nav aria-label="Widok przepisów" className="task-scope recipes-view">
              {(Object.keys(viewLabels) as RecipesView[]).map((name) => (
                <Link key={name} href={viewHref(household, name)} aria-current={view === name ? "page" : undefined}>{viewLabels[name]}</Link>
              ))}
            </nav>
          )}
          {household && (
            <Link className="primary recipe-add-button" href={newHref}>
              <StrokeIcon size={18}><path d="M12 5v14M5 12h14" /></StrokeIcon>
              <span>Dodaj przepis</span>
            </Link>
          )}
          {dom && !household && <p className="form-error">To gospodarstwo jest niedostępne.</p>}
        </header>
        {!household ? <NoHouseholdNote /> : fromPantry ? (
          <div className="recipes-layout">
            {product && (
              <p className="recipe-search-summary">
                Przepisy z produktem „{product}”: {fromPantry.matches.length}
                {" · "}<Link href={viewHref(household, "z-zapasow")}>Pokaż wszystkie</Link>
              </p>
            )}
            {fromPantry.matches.length > 0 ? (
              <PantryMatches householdId={household.id} today={today} matches={fromPantry.matches} />
            ) : product ? (
              <div className="panel recipe-empty">
                <h2>Nic do ugotowania z „{product}”</h2>
                <p>Żaden przepis z tym produktem nie pasuje do zapasów. Nazwy porównujemy bez względu na wielkość liter i polskie znaki.</p>
                <Link className="secondary recipe-empty-action" href={viewHref(household, "z-zapasow")}>Pokaż wszystkie dopasowania</Link>
              </div>
            ) : fromPantry.pantryEmpty ? (
              <div className="panel recipe-empty">
                <h2>Zapasy są puste</h2>
                <p>Dopisz w Zapasach, co jest w domu, a pokażemy przepisy, które z tego ugotujesz.</p>
                <Link className="primary recipe-empty-action" href={`/zapasy?dom=${encodeURIComponent(household.id)}`}>Przejdź do zapasów</Link>
              </div>
            ) : (
              <div className="panel recipe-empty">
                <h2>Żaden przepis nie pasuje do zapasów</h2>
                <p>Nie ma przepisu, który używa czegoś z Zapasów. Porównujemy nazwy składników z nazwami produktów.</p>
                <Link className="secondary recipe-empty-action" href={recipesHref(household)}>Pokaż wszystkie przepisy</Link>
              </div>
            )}
          </div>
        ) : (
          <div className="recipes-layout">
            <form className="recipe-search" role="search" action="/przepisy" method="get">
              <input type="hidden" name="dom" value={household.id} />
              <label htmlFor="recipe-search-q" className="sr-only">Szukaj przepisu lub składnika</label>
              <span className="recipe-search-field">
                <StrokeIcon size={18}><path d="M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5 20 20" /></StrokeIcon>
                <input id="recipe-search-q" type="search" name="q" defaultValue={search} maxLength={120}
                  placeholder="Nazwa lub składnik" autoComplete="off" />
              </span>
              <button className="secondary">Szukaj</button>
            </form>
            {recipes.length > 0 ? (
              <>
                {search && (
                  <p className="recipe-search-summary">
                    Wyniki dla „{search}”: {recipes.length}
                    {" · "}<Link href={recipesHref(household)}>Pokaż wszystkie</Link>
                  </p>
                )}
                <ul className="recipe-list" aria-label="Przepisy">
                  {recipes.map((recipe) => (
                    <li key={recipe.id}>
                      <Link className="panel recipe-card" href={`/przepisy/${recipe.id}`}>
                        <span className="recipe-card-title">{recipe.title}</span>
                        <span className="recipe-card-meta">
                          <span>{servingsLabel(recipe.servings)}</span>
                          {recipe.prepMinutes !== null && <span>{prepTimeLabel(recipe.prepMinutes)}</span>}
                          <span>{ingredientCountLabel(recipe.ingredientCount)}</span>
                        </span>
                        <StrokeIcon size={18}><path d="m9.5 6 6 6-6 6" /></StrokeIcon>
                      </Link>
                    </li>
                  ))}
                </ul>
              </>
            ) : search ? (
              <div className="panel recipe-empty">
                <h2>Nic nie pasuje do „{search}”</h2>
                <p>Szukamy w nazwach przepisów i w składnikach. Spróbuj krótszego słowa.</p>
                <Link className="secondary recipe-empty-action" href={recipesHref(household)}>Pokaż wszystkie przepisy</Link>
              </div>
            ) : (
              <div className="panel recipe-empty">
                <h2>Nie ma jeszcze przepisów</h2>
                <p>Dodaj pierwszy — składniki możesz wkleić z dowolnej strony, a porcje przeliczysz przy gotowaniu.</p>
                <Link className="primary recipe-empty-action" href={newHref}>Dodaj pierwszy przepis</Link>
              </div>
            )}
          </div>
        )}
      </main>
    </AppShell>
  );
}

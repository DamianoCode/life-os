import Link from "next/link";
import { todayInWarsaw } from "@/lib/warsaw-date";
import { matchRecipesToPantry } from "@/modules/kitchen/pantry-match";
import { listRecipes, listRecipesWithIngredients } from "@/modules/kitchen/recipes";
import { listPantryItems } from "@/modules/pantry/service";
import { cookbookImportEnabled } from "@/modules/kitchen/cookbook/config";
import { AddToListSheet } from "../_recipes/add-to-list-sheet";
import { CookbookImportLink } from "../_recipes/cookbook-import-link";
import { PantryMatches } from "../_recipes/pantry-matches";
import { RecipeLinkButton } from "../_recipes/recipe-link-button";
import { NoHouseholdNote, recipeSession, recipesHref, type Household } from "../_recipes/recipe-page";
import { RecipeThumb } from "../_recipes/recipe-thumb";
import { stockOf } from "../_recipes/stock-line";
import { bookSourceLabel, ingredientCountLabel, prepTimeLabel, servingsLabel } from "../_recipes/recipe-text";
import { AppShell } from "../app-shell";
import { StrokeIcon } from "../icons";

export const viewport = { viewportFit: "cover" };

const first = (value: string | string[] | undefined) => Array.isArray(value) ? value[0] : value;

/** `?widok=z-zapasow` ranks recipes by what the pantry covers; no `widok` is the whole book. */
type RecipesView = "wszystkie" | "z-zapasow";
const viewLabels: Record<RecipesView, string> = { wszystkie: "Wszystkie", "z-zapasow": "Z tego, co mam" };

/** "Z tego, co mam" shows the best cards in pages of this size; `?ile=` asks for more (works without JavaScript). */
const pageSize = 20;
const maxShown = 1000;

type ViewOptions = {
  product?: string;
  /** Cards shown; the default page is left out of the address. */
  shown?: number;
  /** Recipe whose lacking products open in the shopping sheet. */
  missingFor?: string;
};

function viewHref(household: Household | undefined, view: RecipesView, { product, shown, missingFor }: ViewOptions = {}) {
  const params = new URLSearchParams();
  if (household) params.set("dom", household.id);
  if (view !== "wszystkie") params.set("widok", view);
  if (product) params.set("produkt", product);
  if (shown && shown > pageSize) params.set("ile", String(shown));
  if (missingFor) params.set("braki", missingFor);
  const search = params.toString();
  return search ? `/przepisy?${search}` : "/przepisy";
}

/** `?ile=` rounded up to whole pages, between one page and `maxShown`. */
function shownCount(value: string | undefined) {
  const asked = Number.parseInt(value ?? "", 10);
  if (!Number.isFinite(asked) || asked <= pageSize) return pageSize;
  return Math.min(maxShown, Math.ceil(asked / pageSize) * pageSize);
}

/** Recipes and pantry in two queries, matched in memory. */
async function loadMatches(userId: string, householdId: string, today: string, product: string) {
  const [recipes, pantry] = await Promise.all([
    listRecipesWithIngredients(userId, householdId),
    listPantryItems(userId, householdId),
  ]);
  return {
    pantry,
    pantryEmpty: !pantry.some(({ quantity }) => quantity > 0),
    matches: matchRecipesToPantry(recipes, pantry, today, { product: product || undefined }),
  };
}

export default async function RecipesPage({ searchParams }: {
  searchParams: Promise<Record<"dom" | "q" | "widok" | "produkt" | "ile" | "braki" | "ksiazka", string | string[] | undefined>>;
}) {
  const { user, households } = await recipeSession();
  const query = await searchParams;
  const dom = first(query.dom);
  const household = dom ? households.find(({ id }) => id === dom) : households[0];
  const view: RecipesView = household && first(query.widok) === "z-zapasow" ? "z-zapasow" : "wszystkie";
  const search = (first(query.q) ?? "").trim().slice(0, 120);
  // `?ksiazka=` lists the recipes of one cookbook, e.g. right after its import.
  const book = (first(query.ksiazka) ?? "").trim().slice(0, 200);
  const product = (first(query.produkt) ?? "").trim().slice(0, 120);
  const shown = shownCount(first(query.ile));
  const missingFor = first(query.braki);
  const today = todayInWarsaw();
  const recipes = household && view === "wszystkie" ? await listRecipes(user.id, household.id, search || undefined, book || undefined) : [];
  const fromPantry = household && view === "z-zapasow" ? await loadMatches(user.id, household.id, today, product) : null;
  const newHref = household ? `/przepisy/nowy?dom=${encodeURIComponent(household.id)}` : "/przepisy/nowy";
  const importEnabled = Boolean(household) && cookbookImportEnabled();
  const listed = fromPantry?.matches.slice(0, shown) ?? [];
  const sheetFor = fromPantry?.matches.find(({ recipe, available, needed }) => recipe.id === missingFor && available < needed);

  const views = household && (
    <nav aria-label="Widok przepisów" className="task-scope">
      {(Object.keys(viewLabels) as RecipesView[]).map((name) => (
        <Link key={name} href={viewHref(household, name)} aria-current={view === name ? "page" : undefined}>{viewLabels[name]}</Link>
      ))}
    </nav>
  );

  return (
    <AppShell module="przepisy" userId={user.id} userName={user.name} households={households} household={household} householdHref={(item) => viewHref(item, view)}>
      <main className="page recipes-page">
        <header className="recipes-header">
          <div className="page-title">
            <h1>Przepisy</h1>
            {household && <p>{household.name}</p>}
          </div>
          {household && (
            <div className="recipes-actions">
              {importEnabled && (
                <>
                  <CookbookImportLink href={`/przepisy/import?dom=${encodeURIComponent(household.id)}`} />
                  <noscript><p className="recipes-header-note">Import z książki wymaga JavaScriptu.</p></noscript>
                </>
              )}
              <RecipeLinkButton href={`${newHref}#link`} />
              {/* In "Z tego, co mam" the phone's floating button would cover the cards' actions; the header keeps it on wide screens. */}
              <Link className={`primary recipe-add-button${view === "z-zapasow" ? " recipe-add-button-header-only" : ""}`} href={newHref}>
                <StrokeIcon size={18}><path d="M12 5v14M5 12h14" /></StrokeIcon>
                <span>Dodaj przepis</span>
              </Link>
            </div>
          )}
          {dom && !household && <p className="form-error">To gospodarstwo jest niedostępne.</p>}
        </header>
        {!household ? <NoHouseholdNote /> : fromPantry ? (
          <div className="recipes-layout">
            <div className="recipes-tools">{views}</div>
            {product && (
              <p className="recipe-search-summary">
                Przepisy z produktem „{product}”: {fromPantry.matches.length}
                {" · "}<Link href={viewHref(household, "z-zapasow")}>Pokaż wszystkie</Link>
              </p>
            )}
            {fromPantry.pantryEmpty ? (
              <div className="panel recipe-empty">
                <h2>Zapasy są puste</h2>
                <p>Dopisz w Zapasach, co jest w domu, a pokażemy przepisy, które z tego ugotujesz.</p>
                <Link className="primary recipe-empty-action" href={`/zapasy?dom=${encodeURIComponent(household.id)}`}>Przejdź do zapasów</Link>
              </div>
            ) : listed.length > 0 ? (
              <>
                <PantryMatches today={today} matches={listed}
                  missingHref={(recipeId) => viewHref(household, "z-zapasow", { product, shown, missingFor: recipeId })} />
                {fromPantry.matches.length > listed.length && (
                  <p className="pantry-match-more">
                    <span>Pokazano {listed.length} z {fromPantry.matches.length}</span>
                    <Link className="secondary" href={viewHref(household, "z-zapasow", { product, shown: shown + pageSize })} scroll={false}>
                      Pokaż więcej
                    </Link>
                  </p>
                )}
              </>
            ) : product ? (
              <div className="panel recipe-empty">
                <h2>Nic do ugotowania z „{product}”</h2>
                <p>
                  Żaden przepis z tym produktem nie pasuje do zapasów. Porównujemy nazwy bez względu na wielkość liter, polskie
                  znaki i typowe odmiany („mąki” to „mąka”). Gdy nazwa wciąż nie pasuje, popraw ją w „Dodaj do listy zakupów”
                  na stronie przepisu i zaznacz „zapamiętaj nazwę”.
                </p>
                <Link className="secondary recipe-empty-action" href={viewHref(household, "z-zapasow")}>Pokaż wszystkie dopasowania</Link>
              </div>
            ) : (
              <div className="panel recipe-empty">
                <h2>Żaden przepis nie pasuje do zapasów</h2>
                <p>
                  Nie ma przepisu, który potrzebuje czegoś z Zapasów. Porównujemy nazwy składników z nazwami produktów, także
                  w typowych odmianach („mleka” to „mleko”). Gdy nazwa wciąż nie pasuje, popraw ją w „Dodaj do listy zakupów”
                  na stronie przepisu i zaznacz „zapamiętaj nazwę”.
                </p>
                <Link className="secondary recipe-empty-action" href={recipesHref(household)}>Pokaż wszystkie przepisy</Link>
              </div>
            )}
            {sheetFor && (
              <AddToListSheet key={sheetFor.recipe.id} recipeId={sheetFor.recipe.id} householdId={household.id}
                servings={sheetFor.recipe.servings}
                stock={stockOf(sheetFor.recipe.ingredients, fromPantry.pantry)}
                closeHref={viewHref(household, "z-zapasow", { product, shown })}
                ingredients={sheetFor.recipe.ingredients.map(({ id, name, shoppingName, quantity, unit, note, usuallyAtHome }) => ({
                  id, name, shoppingName, quantity, unit, note, usuallyAtHome,
                }))} />
            )}
          </div>
        ) : (
          <div className="recipes-layout">
            <div className="recipes-tools">
              {views}
              <form className="recipe-search" role="search" action="/przepisy" method="get">
                <input type="hidden" name="dom" value={household.id} />
                {book && <input type="hidden" name="ksiazka" value={book} />}
                <label htmlFor="recipe-search-q" className="sr-only">Szukaj przepisu lub składnika</label>
                <span className="recipe-search-field">
                  <StrokeIcon size={18}><path d="M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5 20 20" /></StrokeIcon>
                  <input id="recipe-search-q" type="search" name="q" defaultValue={search} maxLength={120}
                    placeholder="Nazwa lub składnik" autoComplete="off" />
                </span>
                <button className="secondary">Szukaj</button>
              </form>
            </div>
            {book && (
              <p className="recipe-search-summary">
                Przepisy z książki „{book}”: {recipes.length}
                {" · "}<Link href={recipesHref(household)}>Pokaż wszystkie</Link>
              </p>
            )}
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
                        <RecipeThumb photoId={recipe.photoId} size="lg" />
                        <span className="recipe-card-title">{recipe.title}</span>
                        <span className="recipe-card-meta">
                          <span>{servingsLabel(recipe.servings)}</span>
                          {recipe.prepMinutes !== null && <span>{prepTimeLabel(recipe.prepMinutes)}</span>}
                          <span>{ingredientCountLabel(recipe.ingredientCount)}</span>
                          {recipe.sourceBook && <span className="recipe-card-book">{bookSourceLabel(recipe.sourceBook, recipe.sourcePage, recipe.sourcePageInFile)}</span>}
                        </span>
                        <StrokeIcon size={18}><path d="m9.5 6 6 6-6 6" /></StrokeIcon>
                      </Link>
                    </li>
                  ))}
                </ul>
              </>
            ) : book && !search ? (
              <div className="panel recipe-empty">
                <h2>Nie ma przepisów z książki „{book}”</h2>
                <p>Przepisy z tej książki mogły zostać usunięte albo mieć w polu „Książka” inny tytuł.</p>
                <Link className="secondary recipe-empty-action" href={recipesHref(household)}>Pokaż wszystkie przepisy</Link>
              </div>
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

import Link from "next/link";
import { listRecipes } from "@/modules/kitchen/recipes";
import { NoHouseholdNote, recipeSession, recipesHref } from "../_recipes/recipe-page";
import { ingredientCountLabel, prepTimeLabel, servingsLabel } from "../_recipes/recipe-text";
import { AppShell } from "../app-shell";
import { StrokeIcon } from "../icons";

export const viewport = { viewportFit: "cover" };

const first = (value: string | string[] | undefined) => Array.isArray(value) ? value[0] : value;

export default async function RecipesPage({ searchParams }: {
  searchParams: Promise<{ dom?: string | string[]; q?: string | string[] }>;
}) {
  const { user, households } = await recipeSession();
  const query = await searchParams;
  const dom = first(query.dom);
  const household = dom ? households.find(({ id }) => id === dom) : households[0];
  const search = (first(query.q) ?? "").trim().slice(0, 120);
  const recipes = household ? await listRecipes(user.id, household.id, search || undefined) : [];
  const newHref = household ? `/przepisy/nowy?dom=${encodeURIComponent(household.id)}` : "/przepisy/nowy";

  return (
    <AppShell module="przepisy" userName={user.name} households={households} household={household} householdHref={recipesHref}>
      <main className="page recipes-page">
        <header className="recipes-header">
          <div className="page-title">
            <h1>Przepisy</h1>
            {household && <p>{household.name}</p>}
          </div>
          {household && (
            <Link className="primary recipe-add-button" href={newHref}>
              <StrokeIcon size={18}><path d="M12 5v14M5 12h14" /></StrokeIcon>
              <span>Dodaj przepis</span>
            </Link>
          )}
          {dom && !household && <p className="form-error">To gospodarstwo jest niedostępne.</p>}
        </header>
        {!household ? <NoHouseholdNote /> : (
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

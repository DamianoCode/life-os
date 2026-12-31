import Link from "next/link";
import { getPantrySnapshot } from "@/modules/pantry/snapshot";
import { ModuleAddLink } from "../../_capture/module-add";
import { BackLink, recipeSession, recipesHref } from "../../_recipes/recipe-page";
import { AddToListSheet } from "../../_recipes/add-to-list-sheet";
import { DeleteRecipe } from "../../_recipes/delete-recipe";
import { loadRecipe } from "../../_recipes/load-recipe";
import { RecipeIngredients } from "../../_recipes/recipe-ingredients";
import { RecipePhoto } from "../../_recipes/recipe-photo";
import { RecipeServingsProvider } from "../../_recipes/recipe-servings";
import { bookSourceLabel, instructionSteps, prepTimeLabel, servingsLabel } from "../../_recipes/recipe-text";
import { stockOf } from "../../_recipes/stock-line";
import { AppShell } from "../../app-shell";
import { StrokeIcon } from "../../icons";

export const viewport = { viewportFit: "cover" };

function sourceHost(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "źródło";
  }
}

export default async function RecipePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { user, households } = await recipeSession();
  const recipe = await loadRecipe(user.id, id);
  const household = households.find((item) => item.id === recipe.householdId);
  const steps = instructionSteps(recipe.instructions);
  const bookSource = bookSourceLabel(recipe.sourceBook, recipe.sourcePage, recipe.sourcePageInFile);
  const inStock = (await getPantrySnapshot(user.id, recipe.householdId))?.rows.filter(({ quantity }) => quantity > 0) ?? [];
  // An empty pantry is one nobody keeps: then the recipe says nothing about it.
  const stock = inStock.length > 0 ? stockOf(recipe.ingredients, inStock) : undefined;

  return (
    <AppShell module="przepisy" userId={user.id} userName={user.name} households={households} household={household} householdHref={recipesHref}>
      <main className="page recipe-page">
        <ModuleAddLink label="Dodaj przepis" href={`/przepisy/nowy?dom=${encodeURIComponent(recipe.householdId)}`} />
        <RecipeServingsProvider servings={recipe.servings}>
          <header className="recipe-header recipe-page-header">
            <BackLink href={recipesHref(household)}>Przepisy</BackLink>
            <RecipePhoto key={recipe.id} recipe={{ id: recipe.id, householdId: recipe.householdId, title: recipe.title }} photo={recipe.photo} />
            <h1>{recipe.title}</h1>
            <ul className="recipe-meta" aria-label="O przepisie">
              <li>
                <StrokeIcon size={18}><path d="M4.5 10h15c0 4.5-3.4 8-7.5 8s-7.5-3.5-7.5-8zM12 6.5V4M8.5 7l-.8-1.8M15.5 7l.8-1.8" /></StrokeIcon>
                {servingsLabel(recipe.servings)}
              </li>
              {recipe.prepMinutes !== null && (
                <li>
                  <StrokeIcon size={18}><path d="M12 20a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM12 8v4l2.5 2" /></StrokeIcon>
                  {prepTimeLabel(recipe.prepMinutes)}
                </li>
              )}
              {recipe.sourceUrl && (
                <li>
                  <a href={recipe.sourceUrl} target="_blank" rel="noopener noreferrer" className="recipe-source">
                    <StrokeIcon size={18}><path d="M13.5 5.5H18.5V10.5M18.5 5.5l-8 8M16 13.5v4.5a1 1 0 0 1-1 1H6.5a1 1 0 0 1-1-1V9.5a1 1 0 0 1 1-1H11" /></StrokeIcon>
                    {sourceHost(recipe.sourceUrl)}<span className="sr-only"> (źródło przepisu, otworzy się w nowej karcie)</span>
                  </a>
                </li>
              )}
              {bookSource && (
                <li>
                  <StrokeIcon size={18}><path d="M5 5.5A1.5 1.5 0 0 1 6.5 4H18v14H6.5A1.5 1.5 0 0 0 5 19.5zM5 19.5A1.5 1.5 0 0 0 6.5 21H18M9 8h5" /></StrokeIcon>
                  <span className="recipe-book"><span className="sr-only">Książka: </span>{bookSource}</span>
                </li>
              )}
            </ul>
            <div className="recipe-actions">
              <Link className="secondary" href={`/przepisy/${recipe.id}/edytuj`}>
                <StrokeIcon size={18}><path d="M5 19h3.5L19 8.5 15.5 5 5 15.5zM13.5 7l3.5 3.5" /></StrokeIcon>
                Edytuj
              </Link>
              <AddToListSheet recipeId={recipe.id} householdId={recipe.householdId} servings={recipe.servings} stock={stock}
                ingredients={recipe.ingredients.map(({ id: key, name, shoppingName, quantity, unit, note, usuallyAtHome }) => ({
                  id: key, name, shoppingName, quantity, unit, note, usuallyAtHome,
                }))} />
              <DeleteRecipe id={recipe.id} householdId={recipe.householdId} title={recipe.title} />
            </div>
          </header>
          <div className="recipe-layout">
            <section className="panel recipe-ingredients" aria-labelledby="recipe-ingredients-heading">
              <RecipeIngredients servings={recipe.servings} ingredients={recipe.ingredients.map(({ id: key, quantity, unit, name, shoppingName, note, usuallyAtHome }) => ({
                key, quantity, unit, name, shoppingName, note, usuallyAtHome,
              }))}
                pantry={stock && { stock, href: `/zapasy?dom=${encodeURIComponent(recipe.householdId)}` }} />
            </section>
            <section className="panel recipe-steps" aria-labelledby="recipe-steps-heading">
              <h2 id="recipe-steps-heading">Przygotowanie</h2>
              {steps.length === 0 ? (
                <p className="recipe-steps-empty">Ten przepis nie ma jeszcze opisu przygotowania.</p>
              ) : steps.length === 1 ? (
                <p className="recipe-step-single">{steps[0]}</p>
              ) : (
                <ol className="recipe-step-list">
                  {steps.map((step, index) => <li key={index}><span className="recipe-step-number" aria-hidden="true">{index + 1}</span><p>{step}</p></li>)}
                </ol>
              )}
            </section>
          </div>
        </RecipeServingsProvider>
      </main>
    </AppShell>
  );
}

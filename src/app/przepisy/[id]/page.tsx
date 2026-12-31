import Link from "next/link";
import { findLastCooking } from "@/modules/cooking/service";
import { recipeCookingHref, recipeHref } from "@/modules/cooking/href";
import { cookingIdSchema } from "@/modules/cooking/validation";
import { recipeServingsSchema } from "@/modules/kitchen/validation";
import { todayInWarsaw } from "@/lib/warsaw-date";
import { CookRecipeLink } from "../../_cooking/cook-link";
import { CookingPanel } from "../../_cooking/cooking-panel";
import { cookedDay } from "../../_cooking/cooking-text";
import { ModuleAddLink } from "../../_capture/module-add";
import { BackLink, recipeSession, recipesHref } from "../../_recipes/recipe-page";
import { AddToListSheet } from "../../_recipes/add-to-list-sheet";
import { DeleteRecipe } from "../../_recipes/delete-recipe";
import { loadRecipe } from "../../_recipes/load-recipe";
import { RecipeIngredients } from "../../_recipes/recipe-ingredients";
import { recipePantry } from "../../_recipes/recipe-pantry";
import { RecipePhoto } from "../../_recipes/recipe-photo";
import { RecipeServingsProvider } from "../../_recipes/recipe-servings";
import { RecipeSteps } from "../../_recipes/recipe-steps";
import { bookSourceLabel, prepTimeLabel, servingsLabel } from "../../_recipes/recipe-text";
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

const first = (value: string | string[] | undefined) => Array.isArray(value) ? value[0] : value;

export default async function RecipePage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ gotuj?: string | string[]; ugotowane?: string | string[] }>;
}) {
  const { id } = await params;
  const { user, households } = await recipeSession();
  const recipe = await loadRecipe(user.id, id);
  const household = households.find((item) => item.id === recipe.householdId);
  const bookSource = bookSourceLabel(recipe.sourceBook, recipe.sourcePage, recipe.sourcePageInFile);
  const [pantry, lastCooking] = await Promise.all([recipePantry(user.id, recipe), findLastCooking(user.id, recipe)]);
  const query = await searchParams;
  const toCook = first(query.gotuj);
  const cookingId = cookingIdSchema.safeParse(first(query.ugotowane)).data;
  const today = todayInWarsaw();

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
              {lastCooking && (
                <li>
                  <Link className="recipe-last-cooked" href={recipeCookingHref(recipe.id, lastCooking.id)} scroll={false} prefetch={false}>
                    ostatnio ugotowane {cookedDay(lastCooking.cookedAt, today)}
                  </Link>
                </li>
              )}
            </ul>
            <div className="recipe-actions">
              <CookRecipeLink recipeId={recipe.id} servings={recipe.servings} />
              <Link className="secondary" href={`/przepisy/${recipe.id}/edytuj`}>
                <StrokeIcon size={18}><path d="M5 19h3.5L19 8.5 15.5 5 5 15.5zM13.5 7l3.5 3.5" /></StrokeIcon>
                Edytuj
              </Link>
              <AddToListSheet recipeId={recipe.id} householdId={recipe.householdId} servings={recipe.servings} stock={pantry?.stock}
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
                pantry={pantry} />
            </section>
            <section className="panel recipe-steps" aria-labelledby="recipe-steps-heading">
              <h2 id="recipe-steps-heading">Przygotowanie</h2>
              <RecipeSteps instructions={recipe.instructions} />
            </section>
          </div>
        </RecipeServingsProvider>
        {(toCook || cookingId) && (
          <CookingPanel key={cookingId ?? "nowe"} userId={user.id} today={today} closeHref={recipeHref(recipe.id)}
            show={cookingId ? { cookingId, recipeId: recipe.id } : { recipeId: recipe.id, servings: recipeServingsSchema.safeParse(Number(toCook)).data }} />
        )}
      </main>
    </AppShell>
  );
}

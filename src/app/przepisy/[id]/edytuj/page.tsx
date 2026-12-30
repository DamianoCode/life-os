import { BackLink, recipeSession, recipesHref } from "../../../_recipes/recipe-page";
import { loadRecipe } from "../../../_recipes/load-recipe";
import { RecipeForm } from "../../../_recipes/recipe-form";
import { AppShell } from "../../../app-shell";

export const viewport = { viewportFit: "cover" };

export default async function EditRecipePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { user, households } = await recipeSession();
  const recipe = await loadRecipe(user.id, id);
  const household = households.find((item) => item.id === recipe.householdId);
  const recipeHref = `/przepisy/${recipe.id}`;

  return (
    <AppShell module="przepisy" userId={user.id} userName={user.name} households={households} household={household} householdHref={recipesHref}>
      <main className="page recipe-edit-page">
        <header className="recipe-header">
          <BackLink href={recipeHref}>{recipe.title}</BackLink>
          <div className="page-title">
            <h1>Edytuj przepis</h1>
            {household && <p>{household.name}</p>}
          </div>
        </header>
        <RecipeForm householdId={recipe.householdId} cancelHref={recipeHref} recipe={{
          id: recipe.id,
          title: recipe.title,
          servings: recipe.servings,
          prepMinutes: recipe.prepMinutes,
          instructions: recipe.instructions,
          sourceUrl: recipe.sourceUrl,
          sourceBook: recipe.sourceBook,
          sourcePage: recipe.sourcePage,
          photo: recipe.photo,
          ingredients: recipe.ingredients.map(({ quantity, unit, name, note, usuallyAtHome }) => ({ quantity, unit, name, note, usuallyAtHome })),
        }} />
      </main>
    </AppShell>
  );
}

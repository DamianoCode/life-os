import { aiEnabled } from "@/modules/ai/config";
import { BackLink, NoHouseholdNote, recipeSession, recipesHref } from "../../_recipes/recipe-page";
import { NewRecipeForm } from "../../_recipes/new-recipe-form";
import { AppShell } from "../../app-shell";

export const viewport = { viewportFit: "cover" };

export default async function NewRecipePage({ searchParams }: { searchParams: Promise<{ dom?: string | string[] }> }) {
  const { user, households } = await recipeSession();
  const { dom } = await searchParams;
  const wanted = Array.isArray(dom) ? dom[0] : dom;
  const household = wanted ? households.find(({ id }) => id === wanted) : households[0];

  return (
    <AppShell module="przepisy" userName={user.name} households={households} household={household}
      householdHref={(item) => `/przepisy/nowy?dom=${encodeURIComponent(item.id)}`}>
      <main className="page recipe-edit-page">
        <header className="recipe-header">
          <BackLink href={recipesHref(household)}>Przepisy</BackLink>
          <div className="page-title">
            <h1>Nowy przepis</h1>
            {household && <p>{household.name}</p>}
          </div>
          {wanted && !household && <p className="form-error">To gospodarstwo jest niedostępne.</p>}
        </header>
        {household ? <NewRecipeForm householdId={household.id} cancelHref={recipesHref(household)} aiReading={aiEnabled()} /> : <NoHouseholdNote />}
      </main>
    </AppShell>
  );
}

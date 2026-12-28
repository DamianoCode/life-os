import { MealPlanImport } from "../../_meal-plan/plan-import";
import { BackLink, recipeSession, type Household } from "../../_recipes/recipe-page";
import { AppShell } from "../../app-shell";
import { ModuleIcon } from "../../icons";
import Link from "next/link";

export const metadata = { title: "Import jadłospisu" };
export const viewport = { viewportFit: "cover" };

const importHref = (household: Household) => `/jadlospis/import?dom=${encodeURIComponent(household.id)}`;

export default async function MealPlanImportPage({ searchParams }: { searchParams: Promise<{ dom?: string | string[] }> }) {
  const { user, households } = await recipeSession();
  const { dom } = await searchParams;
  const wanted = Array.isArray(dom) ? dom[0] : dom;
  const household = wanted ? households.find(({ id }) => id === wanted) : households[0];
  const planHref = household ? `/jadlospis?dom=${encodeURIComponent(household.id)}` : "/jadlospis";

  return (
    <AppShell module="jadlospis" userId={user.id} userName={user.name} households={households} household={household} householdHref={importHref}>
      <main className="page plan-import-page">
        <header className="recipe-header">
          <BackLink href={planHref}>Jadłospis</BackLink>
          <div className="page-title">
            <h1>Import jadłospisu</h1>
            {household && <p>{household.name}</p>}
          </div>
          {wanted && !household && <p className="form-error">To gospodarstwo jest niedostępne.</p>}
        </header>
        {household ? (
          <MealPlanImport key={household.id} householdId={household.id} importHref={importHref(household)} planHref={planHref} />
        ) : (
          <div className="panel recipe-empty">
            <span className="recipe-empty-icon" aria-hidden="true"><ModuleIcon module="jadlospis" size={24} /></span>
            <h2>Jadłospis jest wspólny dla gospodarstwa</h2>
            <p>Utwórz gospodarstwo albo dołącz do istniejącego, a zaimportowany tydzień zobaczą wszyscy domownicy.</p>
            <Link className="primary recipe-empty-action" href="/gospodarstwo">Utwórz gospodarstwo</Link>
          </div>
        )}
      </main>
    </AppShell>
  );
}

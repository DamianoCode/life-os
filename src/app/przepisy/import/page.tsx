import Link from "next/link";
import { cookbookImportEnabled } from "@/modules/kitchen/cookbook/config";
import { CookbookImport } from "../../_recipes/cookbook-import";
import { BackLink, NoHouseholdNote, recipeSession, recipesHref, type Household } from "../../_recipes/recipe-page";
import { AppShell } from "../../app-shell";

export const metadata = { title: "Import z książki" };
export const viewport = { viewportFit: "cover" };

const importHref = (household: Household) => `/przepisy/import?dom=${encodeURIComponent(household.id)}`;

export default async function CookbookImportPage({ searchParams }: { searchParams: Promise<{ dom?: string | string[] }> }) {
  const { user, households } = await recipeSession();
  const { dom } = await searchParams;
  const wanted = Array.isArray(dom) ? dom[0] : dom;
  const household = wanted ? households.find(({ id }) => id === wanted) : households[0];
  const listHref = recipesHref(household);
  const enabled = cookbookImportEnabled();

  return (
    <AppShell module="przepisy" userId={user.id} userName={user.name} households={households} household={household} householdHref={importHref}>
      <main className="page cookbook-import-page">
        <header className="recipe-header">
          <BackLink href={listHref}>Przepisy</BackLink>
          <div className="page-title">
            <h1>Import z książki</h1>
            {household && <p>{household.name}</p>}
          </div>
          {wanted && !household && <p className="form-error">To gospodarstwo jest niedostępne.</p>}
        </header>
        {!household ? <NoHouseholdNote /> : !enabled ? (
          <div className="panel recipe-empty">
            <h2>Import z książki jest wyłączony</h2>
            <p>Odczyt przepisów z e-booków wymaga dostawcy AI skonfigurowanego przez właściciela aplikacji.</p>
            <Link className="secondary recipe-empty-action" href={listHref}>Wróć do przepisów</Link>
          </div>
        ) : (
          <CookbookImport key={household.id} userId={user.id} householdId={household.id} recipesHref={listHref} importHref={importHref(household)} />
        )}
      </main>
    </AppShell>
  );
}

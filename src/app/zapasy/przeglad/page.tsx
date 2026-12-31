import { randomUUID } from "node:crypto";
import { todayInWarsaw } from "@/lib/warsaw-date";
import type { IngredientUnit } from "@/modules/kitchen/vocabulary";
import { getPantrySnapshot } from "@/modules/pantry/snapshot";
import type { PantryLocation } from "@/modules/pantry/vocabulary";
import { PantryReview } from "../../_pantry/pantry-review";
import { recipeSession, type Household } from "../../_recipes/recipe-page";
import { AppShell } from "../../app-shell";
import { HouseholdStart } from "../../household-start";
import { ModuleIcon } from "../../icons";

export const metadata = { title: "Przegląd zapasów" };
export const viewport = { viewportFit: "cover" };

const first = (value: string | string[] | undefined) => Array.isArray(value) ? value[0] : value;
const reviewHref = (household?: Household) =>
  household ? `/zapasy/przeglad?dom=${encodeURIComponent(household.id)}` : "/zapasy/przeglad";

/**
 * The weekly check at the fridge: every batch with its quantity in one form, saved together. No auto refresh here:
 * the quantities and revisions on screen are what the save compares against.
 */
export default async function PantryReviewPage({ searchParams }: { searchParams: Promise<{ dom?: string | string[] }> }) {
  const { user, households } = await recipeSession();
  const dom = first((await searchParams).dom);
  const household = dom ? households.find(({ id }) => id === dom) : households[0];
  const snapshot = household ? await getPantrySnapshot(user.id, household.id) : null;
  const pantryHref = household ? `/zapasy?dom=${encodeURIComponent(household.id)}` : "/zapasy";

  return (
    <AppShell module="zapasy" userId={user.id} userName={user.name} households={households} household={household} householdHref={reviewHref}>
      <main className="page shopping-page pantry-page pantry-review-page">
        <header className="shopping-header">
          <div className="page-title">
            <h1>Przegląd zapasów</h1>
            {household && <p>{household.name}</p>}
          </div>
          {/* A plain link: leaving with unsaved changes goes through the browser's beforeunload question. */}
          <a className="quiet pantry-review-back" href={pantryHref}>
            <svg className="icon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false" fill="none"
              stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m15 6-6 6 6 6" /></svg>
            Wróć do zapasów
          </a>
          {dom && !household && <p className="form-error">To gospodarstwo jest niedostępne.</p>}
        </header>
        {!household ? (
          <div className="panel recipe-empty">
            <span className="recipe-empty-icon" aria-hidden="true"><ModuleIcon module="zapasy" size={24} /></span>
            <h2>Przegląd robi się dla gospodarstwa</h2>
            <p>Zapasy są wspólne dla domowników.</p>
            <HouseholdStart then="a potem sprawdźcie razem, co jest w domu." />
          </div>
        ) : !snapshot ? (
          <p className="form-error">Nie udało się wczytać zapasów tego gospodarstwa.</p>
        ) : (
          <PantryReview householdId={household.id} today={todayInWarsaw()} requestKey={randomUUID()}
            rows={snapshot.rows.map(({ id, name, quantity, unit, location, expiresOn, revision, createdAt, updatedAt, packageQuantity, packageUnit }) => ({
              id, name, quantity: Number(quantity), unit: unit as IngredientUnit | null, location: location as PantryLocation,
              expiresOn, revision, createdAt: createdAt.toISOString(), updatedAt: updatedAt.toISOString(), packageQuantity, packageUnit,
            }))} />
        )}
      </main>
    </AppShell>
  );
}

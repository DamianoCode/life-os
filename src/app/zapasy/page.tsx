import Link from "next/link";
import { todayInWarsaw } from "@/lib/warsaw-date";
import type { IngredientUnit } from "@/modules/kitchen/vocabulary";
import { getPantrySnapshot } from "@/modules/pantry/snapshot";
import type { PantryLocation } from "@/modules/pantry/vocabulary";
import { PantryBoard } from "../_pantry/pantry-board";
import { PantryQuickAdd } from "../_pantry/pantry-quick-add";
import { recipeSession, type Household } from "../_recipes/recipe-page";
import { AutoRefresh } from "../_shopping/auto-refresh";
import { AppShell } from "../app-shell";
import { HouseholdStart } from "../household-start";
import { ModuleIcon } from "../icons";

export const metadata = { title: "Zapasy" };
export const viewport = { viewportFit: "cover" };

const first = (value: string | string[] | undefined) => Array.isArray(value) ? value[0] : value;
const pantryHref = (household?: Household) => household ? `/zapasy?dom=${encodeURIComponent(household.id)}` : "/zapasy";

export default async function PantryPage({ searchParams }: { searchParams: Promise<{ dom?: string | string[] }> }) {
  const { user, households } = await recipeSession();
  const dom = first((await searchParams).dom);
  const household = dom ? households.find(({ id }) => id === dom) : households[0];
  const today = todayInWarsaw();
  const snapshot = household ? await getPantrySnapshot(user.id, household.id) : null;

  return (
    <AppShell module="zapasy" userId={user.id} userName={user.name} households={households} household={household} householdHref={pantryHref}>
      <main className="page shopping-page pantry-page">
        <header className="shopping-header">
          <div className="page-title">
            <h1>Zapasy</h1>
            {household && <p>{household.name}</p>}
          </div>
          {household && snapshot && (
            <Link className="secondary pantry-review-link" href={`/zapasy/przeglad?dom=${encodeURIComponent(household.id)}`}>
              <svg className="icon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false" fill="none"
                stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M9 5h-2.5A1.5 1.5 0 0 0 5 6.5v13A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5v-13A1.5 1.5 0 0 0 17.5 5H15M9 3.5h6V6.5H9zM8.5 12l2 2 4-4M8.5 17.5h7" />
              </svg>
              Przegląd zapasów
            </Link>
          )}
          {dom && !household && <p className="form-error">To gospodarstwo jest niedostępne.</p>}
        </header>
        {!household ? (
          <div className="panel recipe-empty">
            <span className="recipe-empty-icon" aria-hidden="true"><ModuleIcon module="zapasy" size={24} /></span>
            <h2>Zapasy są wspólne dla gospodarstwa</h2>
            <HouseholdStart then="a domownicy zobaczą, co jest w lodówce i szafkach." />
          </div>
        ) : !snapshot ? (
          <p className="form-error">Nie udało się wczytać zapasów tego gospodarstwa.</p>
        ) : (
          <div className="shopping-layout">
            <AutoRefresh />
            <PantryQuickAdd householdId={household.id} />
            <PantryBoard householdId={household.id} today={today} shoppingHref={`/zakupy?dom=${encodeURIComponent(household.id)}`}
              rows={snapshot.rows.map(({ id, name, quantity, unit, location, expiresOn, revision, createdAt, updatedAt, packageQuantity, packageUnit }) => ({
                id, name, quantity: Number(quantity), unit: unit as IngredientUnit | null, location: location as PantryLocation,
                expiresOn, revision, createdAt: createdAt.toISOString(), updatedAt: updatedAt.toISOString(), packageQuantity, packageUnit,
              }))} />
          </div>
        )}
      </main>
    </AppShell>
  );
}

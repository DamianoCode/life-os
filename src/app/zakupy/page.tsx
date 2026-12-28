import { randomUUID } from "node:crypto";
import Link from "next/link";
import { offlineWorkerEnabled } from "@/lib/offline-worker";
import { householdDay } from "@/modules/budget/plan";
import { receiptFormOptions } from "@/modules/budget/receipt/config";
import { getBudgetSnapshot } from "@/modules/budget/snapshot";
import { pricesHref } from "@/modules/kitchen/prices/href";
import { readListPrices } from "@/modules/kitchen/prices/service";
import { readShoppingList } from "@/modules/kitchen/shopping";
import { guessLocation } from "@/modules/pantry/locations";
import { recipeSession, type Household } from "../_recipes/recipe-page";
import { ShoppingList } from "../_shopping/shopping-list";
import { AppShell } from "../app-shell";
import { ModuleIcon } from "../icons";

export const metadata = { title: "Zakupy" };
export const viewport = { viewportFit: "cover" };

const first = (value: string | string[] | undefined) => Array.isArray(value) ? value[0] : value;
const shoppingHref = (household?: Household) => household ? `/zakupy?dom=${encodeURIComponent(household.id)}` : "/zakupy";

export default async function ShoppingPage({ searchParams }: { searchParams: Promise<{ dom?: string | string[] }> }) {
  const dom = first((await searchParams).dom);
  // Back to this list after signing in: ticks may be waiting here to be sent.
  const { user, households } = await recipeSession(dom ? `/zakupy?dom=${encodeURIComponent(dom)}` : "/zakupy");
  const household = dom ? households.find(({ id }) => id === dom) : households[0];
  const today = householdDay();
  const month = today.slice(0, 7);
  const [list, budget, prices] = household ? await Promise.all([
    readShoppingList(user.id, household.id),
    getBudgetSnapshot(user.id, household.id, month, month),
    // Only a hint: without it the list is complete.
    readListPrices(user.id, household.id, today).catch((error: unknown) => {
      console.warn("[ceny] Lista bez cen:", error instanceof Error ? error.name : "nieznany błąd");
      return {};
    }),
  ]) : [null, null, {}];

  return (
    <AppShell module="zakupy" userId={user.id} userName={user.name} households={households} household={household} householdHref={shoppingHref}>
      <main className="page shopping-page">
        <header className="shopping-header">
          <div className="page-title">
            <h1>Zakupy</h1>
            {household && <p>{household.name}</p>}
          </div>
          {household && <Link className="secondary shopping-prices-link" href={pricesHref(household.id)}>Ceny</Link>}
          {dom && !household && <p className="form-error">To gospodarstwo jest niedostępne.</p>}
        </header>
        {!household || !list ? (
          <div className="panel recipe-empty">
            <span className="recipe-empty-icon" aria-hidden="true"><ModuleIcon module="zakupy" size={24} /></span>
            <h2>Lista zakupów jest wspólna dla gospodarstwa</h2>
            <p>Utwórz gospodarstwo albo dołącz do istniejącego, a domownicy zobaczą tę samą listę i swoje zakupy na bieżąco.</p>
            <Link className="primary recipe-empty-action" href="/gospodarstwo">Utwórz gospodarstwo</Link>
          </div>
        ) : (
          <div className="shopping-layout">
            <ShoppingList prices={prices} key={`${user.id}:${household.id}`} userId={user.id} householdId={household.id} householdName={household.name} readAt={list.readAt} savedOffline={offlineWorkerEnabled()} recipesHref={`/przepisy?dom=${encodeURIComponent(household.id)}`}
              transferKey={randomUUID()}
              items={list.items.map(({
                id, name, quantity, unit, boughtQuantity, boughtUnit, aisle, checked, checkedAt, updatedAt, recipeTitle, transferredAt,
                settled, expense, expenseId,
              }) => ({
                id, name, quantity, unit, bought: boughtQuantity === null ? null : { quantity: boughtQuantity, unit: boughtUnit }, aisle, checked, checkedAt: checkedAt?.toISOString() ?? null, updatedAt: updatedAt.toISOString(), recipeTitle,
                transferred: transferredAt !== null, pantryLocation: guessLocation(name), settled, expense, expenseId,
              }))}
              expense={budget && {
                householdId: household.id, month, today, requestKey: randomUUID(), currentUserId: user.id,
                payers: budget.overview.payers, goals: budget.budget.savings, availableMinor: budget.overview.availableMinor,
                receipt: receiptFormOptions(),
              }} />
          </div>
        )}
      </main>
    </AppShell>
  );
}

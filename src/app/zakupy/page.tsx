import { randomUUID } from "node:crypto";
import Link from "next/link";
import { householdDay } from "@/modules/budget/plan";
import { receiptFormOptions } from "@/modules/budget/receipt/config";
import { getBudgetSnapshot } from "@/modules/budget/snapshot";
import { listShoppingItems } from "@/modules/kitchen/shopping";
import { guessLocation } from "@/modules/pantry/locations";
import { recipeSession, type Household } from "../_recipes/recipe-page";
import { AutoRefresh } from "../_shopping/auto-refresh";
import { QuickAdd } from "../_shopping/quick-add";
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
  const [items, budget] = household ? await Promise.all([
    listShoppingItems(user.id, household.id),
    getBudgetSnapshot(user.id, household.id, month, month),
  ]) : [[], null];

  return (
    <AppShell module="zakupy" userName={user.name} households={households} household={household} householdHref={shoppingHref}>
      <main className="page shopping-page">
        <header className="shopping-header">
          <div className="page-title">
            <h1>Zakupy</h1>
            {household && <p>{household.name}</p>}
          </div>
          {dom && !household && <p className="form-error">To gospodarstwo jest niedostępne.</p>}
        </header>
        {!household ? (
          <div className="panel recipe-empty">
            <span className="recipe-empty-icon" aria-hidden="true"><ModuleIcon module="zakupy" size={24} /></span>
            <h2>Lista zakupów jest wspólna dla gospodarstwa</h2>
            <p>Utwórz gospodarstwo albo dołącz do istniejącego, a domownicy zobaczą tę samą listę i swoje zakupy na bieżąco.</p>
            <Link className="primary recipe-empty-action" href="/gospodarstwo">Utwórz gospodarstwo</Link>
          </div>
        ) : (
          <div className="shopping-layout">
            <AutoRefresh />
            <QuickAdd householdId={household.id} />
            <ShoppingList key={`${user.id}:${household.id}`} userId={user.id} householdId={household.id} recipesHref={`/przepisy?dom=${encodeURIComponent(household.id)}`}
              transferKey={randomUUID()}
              items={items.map(({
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

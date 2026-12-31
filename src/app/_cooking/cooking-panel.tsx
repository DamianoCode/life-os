import { randomUUID } from "node:crypto";
import { CookingAccessError, findEntryCooking, getCooking, getCookingDish } from "@/modules/cooking/service";
import { matchKey } from "@/modules/kitchen/match-key";
import { sortBatchesFefo } from "@/modules/pantry/group";
import { lastPackages } from "@/modules/pantry/package";
import { getPantrySnapshot } from "@/modules/pantry/snapshot";
import { CookingSheet, type CookedView, type CookView } from "./cooking-sheet";

type Show = { entryId: string } | { recipeId: string; servings?: number } | { cookingId: string; recipeId: string };

async function readView(userId: string, show: Show): Promise<CookView | CookedView | null> {
  const cookingId = "cookingId" in show ? show.cookingId : "entryId" in show ? await findEntryCooking(userId, show.entryId) : null;
  if (cookingId) {
    const cooking = await getCooking(userId, cookingId);
    // The address of one recipe does not show another one's cooking.
    return "recipeId" in show && cooking.recipeId !== show.recipeId ? null : { kind: "cooked", cooking };
  }
  const source = "entryId" in show ? { entryId: show.entryId } : { recipeId: show.recipeId };
  const dish = await getCookingDish(userId, source);
  const rows = (await getPantrySnapshot(userId, dish.householdId))?.rows ?? [];
  const products = new Set(dish.ingredients.map(({ name, shoppingName }) => matchKey(shoppingName ?? name)));
  return {
    kind: "cook", requestKey: randomUUID(), source, title: dish.title, hasRecipe: dish.recipeId !== null,
    servings: ("servings" in show && show.servings) || dish.servings, recipeServings: dish.recipeServings, ingredients: dish.ingredients,
    batches: sortBatchesFefo(rows).filter(({ name, quantity }) => quantity > 0 && products.has(matchKey(name)))
      .map(({ id, revision, name, quantity, unit, packageQuantity, packageUnit, expiresOn }) => ({ id, revision, name, quantity, unit, packageQuantity, packageUnit, expiresOn })),
    lastSizes: Object.fromEntries([...lastPackages(rows)].filter(([key]) => products.has(key))),
  };
}

/** The "Ugotowane" sheet an address asks for; nothing when what it names is gone or belongs to others. */
export async function CookingPanel({ userId, show, today, place, closeHref, returnFocus }: {
  userId: string; show: Show; today: string; place?: string; closeHref: string; returnFocus?: string;
}) {
  const view = await readView(userId, show).catch((error: unknown) => {
    if (error instanceof CookingAccessError) return null;
    throw error;
  });
  return view && <CookingSheet view={view} today={today} place={place} closeHref={closeHref} returnFocus={returnFocus} />;
}

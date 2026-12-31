import type { StockBatch } from "@/modules/kitchen/amounts";
import type { RecipeDetail } from "@/modules/kitchen/recipes";
import { getPantrySnapshot } from "@/modules/pantry/snapshot";
import { stockOf } from "./stock-line";

/** What the household has of this recipe's products, for the recipe's page and its preview in the meal plan. */
export async function recipePantry(
  userId: string, { householdId, ingredients }: Pick<RecipeDetail, "householdId" | "ingredients">,
): Promise<{ stock: StockBatch[]; href: string } | undefined> {
  const inStock = (await getPantrySnapshot(userId, householdId))?.rows.filter(({ quantity }) => quantity > 0) ?? [];
  // An empty pantry is one nobody keeps: then the recipe says nothing about it.
  if (inStock.length === 0) return undefined;
  return { stock: stockOf(ingredients, inStock), href: `/zapasy?dom=${encodeURIComponent(householdId)}` };
}

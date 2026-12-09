import { and, eq } from "drizzle-orm";
import type { AppTransaction } from "../../../db/database";
import { cookbookImports } from "../../../db/kitchen-schema";
import { asKitchenUser, KitchenAccessError, requireKitchenMembership } from "../access";
import { createRecipeInTx } from "../recipes";
import type { RecipeInput } from "../validation";
import type { CookbookSaveInput } from "./save-input";

export type CookbookSaveResult = {
  /** The same request key was saved before: nothing was added now; `created` and `book` are from then. */
  replayed: boolean;
  created: number;
  book: string;
};

type InsertRecipe = (tx: AppTransaction, userId: string, householdId: string, input: RecipeInput) => Promise<string>;

/**
 * Saves the chosen recipes of a cookbook import: all of them or none, in one transaction. The request
 * key is claimed first (as in the meal plan import), so a repeated request (a double click, a retry
 * after a lost answer) adds nothing and reports the first save. A key of another household is an
 * access error. `insert` is for tests (a failure after some recipes are in).
 */
export function saveCookbookImport(
  userId: string,
  input: CookbookSaveInput,
  { insert = createRecipeInTx }: { insert?: InsertRecipe } = {},
): Promise<CookbookSaveResult> {
  const { householdId, requestKey, book, recipes } = input;
  return asKitchenUser(userId, async (tx) => {
    await requireKitchenMembership(tx, householdId);
    const [claimed] = await tx.insert(cookbookImports)
      .values({ requestKey, householdId, createdByUserId: userId, sourceBook: book, recipeCount: recipes.length })
      .onConflictDoNothing({ target: cookbookImports.requestKey })
      .returning({ requestKey: cookbookImports.requestKey });
    if (!claimed) {
      // Row-level security hides other households' imports, and the household filter keeps it explicit.
      const [saved] = await tx.select({ sourceBook: cookbookImports.sourceBook, recipeCount: cookbookImports.recipeCount })
        .from(cookbookImports)
        .where(and(eq(cookbookImports.requestKey, requestKey), eq(cookbookImports.householdId, householdId)));
      if (!saved) throw new KitchenAccessError();
      return { replayed: true, created: saved.recipeCount, book: saved.sourceBook };
    }
    for (const recipe of recipes) await insert(tx, userId, householdId, recipe);
    return { replayed: false, created: recipes.length, book };
  });
}

import { createHash } from "node:crypto";
import { and, count, eq, gt, sql } from "drizzle-orm";
import type { AppTransaction } from "../../../db/database";
import { cookbookImports, recipes as recipeTable } from "../../../db/kitchen-schema";
import { RowLimitError, rowLimits } from "../../../db/row-limit";
import { asKitchenUser, KitchenAccessError, requireKitchenMembership } from "../access";
import { createRecipesInTx, findRecipesByTitleKey, recipeTitleKey } from "../recipes";
import type { RecipeInput } from "../validation";
import { cookbookSavesPerDay } from "./limits";
import type { CookbookSaveInput } from "./save-input";

export type CookbookDuplicate = { title: string; existing: string };

export type CookbookSaveResult =
  /** Saved now, or (`replayed`) the same recipes were saved before under this key: nothing was added now. */
  | { kind: "saved"; replayed: boolean; created: number; book: string }
  /** The key was used before for other recipes: nothing is saved (the screen asks to check the list). */
  | { kind: "key_reused" }
  /** These titles are already in the household's recipes (perhaps saved from another tab meanwhile). */
  | { kind: "duplicates"; duplicates: CookbookDuplicate[] }
  /** The person has saved `cookbookSavesPerDay` imports in the last 24 hours. */
  | { kind: "daily_limit" }
  /** The household's recipes would not fit; `left` is how many more it may have. */
  | { kind: "recipe_limit"; left: number };

type InsertRecipes = (tx: AppTransaction, userId: string, householdId: string, inputs: readonly RecipeInput[]) => Promise<string[]>;

/** SHA-256 of what is saved (book and recipes as checked), so a repeated key can be told from a reused one. */
export function cookbookContentHash(input: Pick<CookbookSaveInput, "book" | "recipes">): string {
  return createHash("sha256").update(JSON.stringify({ book: input.book, recipes: input.recipes })).digest("hex");
}

/**
 * Saves the chosen recipes of a cookbook import: all of them or none, in one transaction.
 *
 * 1. Membership, then a household lock, so two imports of one household (two tabs) do not both pass
 *    the duplicate check below and then add the same recipe twice.
 * 2. The request key: the same key with the same content is a repeat (a double click, a retry after a
 *    lost answer) and adds nothing; the same key with other content is refused. A key of another
 *    household is an access error.
 * 3. The limits: saves per person in 24 hours (also across households, so under a lock of the person) and recipes per
 *    household. The database counts the recipes once more when they are written (`rowLimits`); here the answer can say
 *    how many still fit.
 * 4. Titles the household has now (also after an edit in the preview or a save from another tab):
 *    unless the person chose to save them anyway (`allowDuplicates`), nothing is saved and the list
 *    goes back. The meal plan import never adds a recipe whose title exists; here the person decides.
 * 5. The recipes, in two multi-row INSERTs. `insert` is for tests (a failure after some recipes are in).
 */
export function saveCookbookImport(
  userId: string,
  input: CookbookSaveInput,
  { insert = createRecipesInTx }: { insert?: InsertRecipes } = {},
): Promise<CookbookSaveResult> {
  const { householdId, requestKey, book, recipes, allowDuplicates } = input;
  const contentHash = cookbookContentHash(input);
  return asKitchenUser(userId, async (tx): Promise<CookbookSaveResult> => {
    await requireKitchenMembership(tx, householdId);
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`cookbook-import:${householdId}`}, 0))`);

    const [earlier] = await tx.select({ householdId: cookbookImports.householdId, sourceBook: cookbookImports.sourceBook, recipeCount: cookbookImports.recipeCount, contentHash: cookbookImports.contentHash })
      .from(cookbookImports).where(eq(cookbookImports.requestKey, requestKey));
    if (earlier) {
      if (earlier.householdId !== householdId) throw new KitchenAccessError();
      if (earlier.contentHash !== contentHash) return { kind: "key_reused" };
      return { kind: "saved", replayed: true, created: earlier.recipeCount, book: earlier.sourceBook };
    }

    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`cookbook-import-person:${userId}`}, 0))`);
    const [{ saves }] = await tx.select({ saves: count() }).from(cookbookImports)
      .where(and(eq(cookbookImports.createdByUserId, userId), gt(cookbookImports.createdAt, sql`now() - interval '24 hours'`)));
    if (saves >= cookbookSavesPerDay) return { kind: "daily_limit" };
    const left = await recipesLeft(tx, householdId);
    if (recipes.length > left) return { kind: "recipe_limit", left };

    const allowed = new Set(allowDuplicates);
    const keys = new Set(recipes.map(({ title }) => recipeTitleKey(title)).filter((key) => !allowed.has(key)));
    const existing = await findRecipesByTitleKey(tx, householdId, keys, { lock: true });
    if (existing.size > 0) {
      const duplicates = recipes.flatMap(({ title }) => {
        const match = existing.get(recipeTitleKey(title));
        return match ? [{ title: title.trim(), existing: match.title }] : [];
      });
      return { kind: "duplicates", duplicates };
    }

    // A key of another household is hidden by row-level security above; the primary key still refuses it here.
    const [claimed] = await tx.insert(cookbookImports)
      .values({ requestKey, householdId, createdByUserId: userId, sourceBook: book, recipeCount: recipes.length, contentHash })
      .onConflictDoNothing({ target: cookbookImports.requestKey })
      .returning({ requestKey: cookbookImports.requestKey });
    if (!claimed) throw new KitchenAccessError();
    await insert(tx, userId, householdId, recipes);
    return { kind: "saved", replayed: false, created: recipes.length, book };
  }).catch((error: unknown): Promise<CookbookSaveResult> => {
    // Someone added recipes another way in the meantime.
    if (!(error instanceof RowLimitError) || error.table !== "recipes") throw error;
    return asKitchenUser(userId, async (tx) => ({ kind: "recipe_limit", left: await recipesLeft(tx, householdId) }));
  });
}

async function recipesLeft(tx: AppTransaction, householdId: string): Promise<number> {
  const [{ used }] = await tx.select({ used: count() }).from(recipeTable).where(eq(recipeTable.householdId, householdId));
  return Math.max(0, rowLimits.recipes.max - used);
}


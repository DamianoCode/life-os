import { and, asc, count, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import type { AppTransaction } from "../../db/database";
import { recipes } from "../../db/kitchen-schema";
import { mealPlanEntries, mealPlanImports } from "../../db/meal-plan-schema";
import { itemNameKey } from "../kitchen/merge";
import { createRecipeInTx } from "../kitchen/recipes";
import { parseMealPlanImport, type MealPlanImport } from "./import-format";
import { asMealPlanUser, lockMealPlan, MealPlanAccessError, requireMealPlanMembership } from "./service";
import { addMealPlanEntrySchema, mealPlanTitleSchema } from "./validation";
import type { MealSlot } from "./vocabulary";
import { weekOf } from "./week";

type ExistingMatch = { recipeId: string; title: string };
type PreviewRecipe =
  | ({ kind: "existing" } & ExistingMatch)
  | { kind: "new"; key: string; title: string }
  | { kind: "none" };
type PreviewMeal = { slot: MealSlot; title: string; recipe: PreviewRecipe; servings: number; note: string | null };

export type MealPlanImportPreview = {
  days: { date: string; meals: PreviewMeal[] }[];
  newRecipes: { key: string; title: string; servings: number; ingredientCount: number; existingMatch: ExistingMatch | null }[];
  conflicts: { date: string; count: number }[];
  weeks: string[];
};

type PreviewResult = { ok: false; errors: string[] } | { ok: true; preview: MealPlanImportPreview };

const commitSchema = z.object({
  requestKey: z.uuid(),
  raw: z.string(),
  mode: z.enum(["append", "replace"]),
  createRecipes: z.array(z.string().min(1)).max(40),
});

export type CommitMealPlanImportInput = z.input<typeof commitSchema>;
export type CommitMealPlanImportResult = { replayed: boolean; created: number; entries: number; weeks: string[] };

export class MealPlanImportValidationError extends Error {
  constructor(readonly errors: string[]) {
    super(errors.join("\n"));
  }
}

function importedWeeks(plan: MealPlanImport): string[] {
  return [...new Set(plan.days.map(({ date }) => weekOf(date)))].sort();
}

async function resolveImport(tx: AppTransaction, householdId: string, plan: MealPlanImport, lockRecipes: boolean) {
  const fileRecipes = new Map(plan.recipes.map((recipe) => [itemNameKey(recipe.title), recipe]));
  const keys = new Set([...fileRecipes.keys(), ...plan.unresolved.map(({ key }) => key)]);
  const existing = new Map<string, ExistingMatch & { servings: number }>();
  if (keys.size > 0) {
    const query = tx.select({ recipeId: recipes.id, title: recipes.title, servings: recipes.servings })
      .from(recipes).where(eq(recipes.householdId, householdId)).orderBy(asc(recipes.createdAt), asc(recipes.id));
    // Keep references valid through the bulk insert even if a recipe deletion starts concurrently.
    const rows = await (lockRecipes ? query.for("key share") : query);
    for (const recipe of rows) {
      const key = itemNameKey(recipe.title);
      if (keys.has(key) && !existing.has(key)) existing.set(key, recipe);
    }
  }

  const errors = plan.unresolved.filter(({ key }) => !existing.has(key)).map(({ date, meal, title }) =>
    `Dzień ${date}, posiłek ${meal}: brak przepisu „${title}” w pliku i w książce przepisów.`);
  if (errors.length > 0) return { ok: false, errors } as const;

  const newRecipes = [...fileRecipes].map(([key, recipe]) => {
    const match = existing.get(key);
    return {
      key, title: recipe.title, servings: recipe.servings, ingredientCount: recipe.ingredients.length,
      existingMatch: match ? { recipeId: match.recipeId, title: match.title } : null,
    };
  });
  const days = plan.days.map(({ date, meals }) => ({
    date,
    meals: meals.map((meal): PreviewMeal => {
      const { slot, note = null } = meal;
      if (meal.recipe === undefined) {
        return { slot, title: mealPlanTitleSchema.parse(meal.title), recipe: { kind: "none" }, servings: meal.servings ?? 2, note };
      }
      const key = itemNameKey(meal.recipe);
      const match = existing.get(key);
      if (match) {
        const { recipeId, title, servings } = match;
        return { slot, title, recipe: { kind: "existing", recipeId, title }, servings: meal.servings ?? servings, note };
      }
      const { title, servings } = fileRecipes.get(key)!; // Unresolved references were checked above.
      return { slot, title, recipe: { kind: "new", key, title }, servings: meal.servings ?? servings, note };
    }),
  }));
  return { ok: true, days, newRecipes, fileRecipes, existing } as const;
}

function onImportedDays(householdId: string, plan: MealPlanImport) {
  return and(eq(mealPlanEntries.householdId, householdId), inArray(mealPlanEntries.day, plan.days.map(({ date }) => date)));
}

export function previewMealPlanImport(userId: string, householdId: string, raw: string): Promise<PreviewResult> {
  return asMealPlanUser(userId, async (tx) => {
    await requireMealPlanMembership(tx, householdId);
    const parsed = parseMealPlanImport(raw);
    if (!parsed.ok) return parsed;
    const { plan } = parsed;
    const resolved = await resolveImport(tx, householdId, plan, false);
    if (!resolved.ok) return resolved;

    const conflicts = await tx.select({ date: mealPlanEntries.day, count: count() })
      .from(mealPlanEntries).where(onImportedDays(householdId, plan))
      .groupBy(mealPlanEntries.day).orderBy(asc(mealPlanEntries.day));
    return { ok: true, preview: { days: resolved.days, newRecipes: resolved.newRecipes, conflicts, weeks: importedWeeks(plan) } };
  });
}

async function claimImport(tx: AppTransaction, userId: string, householdId: string, requestKey: string): Promise<boolean> {
  const [claimed] = await tx.insert(mealPlanImports)
    .values({ requestKey, householdId, createdByUserId: userId })
    .onConflictDoNothing({ target: mealPlanImports.requestKey })
    .returning({ requestKey: mealPlanImports.requestKey });
  if (claimed) return true;

  const [existing] = await tx.select({ requestKey: mealPlanImports.requestKey }).from(mealPlanImports)
    .where(and(eq(mealPlanImports.requestKey, requestKey), eq(mealPlanImports.householdId, householdId)));
  if (!existing) throw new MealPlanAccessError();
  return false;
}

export function commitMealPlanImport(
  userId: string,
  householdId: string,
  input: CommitMealPlanImportInput,
): Promise<CommitMealPlanImportResult> {
  return asMealPlanUser(userId, async (tx) => {
    await requireMealPlanMembership(tx, householdId);
    const { requestKey, raw, mode, createRecipes } = commitSchema.parse(input);
    await lockMealPlan(tx, householdId);
    if (!await claimImport(tx, userId, householdId, requestKey)) {
      return { replayed: true, created: 0, entries: 0, weeks: [] };
    }

    const parsed = parseMealPlanImport(raw);
    if (!parsed.ok) throw new MealPlanImportValidationError(parsed.errors);
    const { plan } = parsed;
    const resolved = await resolveImport(tx, householdId, plan, true);
    if (!resolved.ok) throw new MealPlanImportValidationError(resolved.errors);

    const selected = new Set(createRecipes);
    if ([...selected].some((key) => !resolved.fileRecipes.has(key))) {
      throw new MealPlanImportValidationError(["Wybrany przepis nie występuje w pliku. Odśwież podgląd importu."]);
    }
    const createdRecipes = new Map<string, string>();
    for (const [key, recipe] of resolved.fileRecipes) {
      if (selected.has(key) && !resolved.existing.has(key)) {
        createdRecipes.set(key, await createRecipeInTx(tx, userId, householdId, recipe));
      }
    }

    const filter = onImportedDays(householdId, plan);
    const positions = new Map<string, number>();
    if (mode === "replace") {
      await tx.delete(mealPlanEntries).where(filter);
    } else {
      const cells = await tx.select({ day: mealPlanEntries.day, slot: mealPlanEntries.slot, count: count() })
        .from(mealPlanEntries).where(filter).groupBy(mealPlanEntries.day, mealPlanEntries.slot);
      for (const { day, slot, count } of cells) positions.set(`${day}:${slot}`, count);
    }

    const entries = resolved.days.flatMap(({ date, meals }) => meals.map(({ slot, recipe, title, servings, note }) => {
      const recipeId = recipe.kind === "existing" ? recipe.recipeId
        : recipe.kind === "new" ? createdRecipes.get(recipe.key) : undefined;
      const cell = `${date}:${slot}`;
      const position = positions.get(cell) ?? 0;
      positions.set(cell, position + 1);
      const entry = addMealPlanEntrySchema.parse({ day: date, slot, position, recipeId, title, servings, note });
      return { ...entry, title: mealPlanTitleSchema.parse(entry.title), position, servings, householdId, createdByUserId: userId };
    }));
    if (entries.length > 0) await tx.insert(mealPlanEntries).values(entries);
    return { replayed: false, created: createdRecipes.size, entries: entries.length, weeks: importedWeeks(plan) };
  });
}

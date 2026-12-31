import type { MealSlot } from "@/modules/meal-plan/vocabulary";

/** One planned meal as the week screen shows it. */
export type PlanEntry = {
  id: string;
  day: string;
  slot: MealSlot;
  position: number;
  recipeId: string | null;
  /** The stored title; for a recipe entry a copy of the recipe's title when it was planned. */
  title: string;
  /** The recipe's current title, `null` when the recipe is gone (the entry then keeps its own title). */
  recipeTitle: string | null;
  /** The recipe's photo; `null` without one, also for a dish without a recipe. */
  photoId: string | null;
  servings: number;
  note: string | null;
  /** Already sent to the shopping list ("na liście"). */
  onList: boolean;
  /** Cooked, and what it used is gone from the pantry. */
  cooked: boolean;
  /** Shown before the server confirmed it (an optimistic add); not editable yet. */
  pending?: boolean;
};

export type PlanRecipe = { id: string; title: string; servings: number; prepMinutes: number | null; photoId: string | null };

export type PlanChange =
  | { type: "add"; entry: PlanEntry; index: number }
  | { type: "move"; id: string; day: string; slot: MealSlot; index: number }
  | { type: "update"; id: string; servings?: number; note?: string | null; title?: string }
  | { type: "delete"; id: string };

export const entryTitle = (entry: Pick<PlanEntry, "title" | "recipeTitle">) => entry.recipeTitle ?? entry.title;

const sameCell = (entry: PlanEntry, day: string, slot: MealSlot) => entry.day === day && entry.slot === slot;

/** The entries of one cell in their order. */
export function cellEntries(entries: readonly PlanEntry[], day: string, slot: MealSlot): PlanEntry[] {
  return entries.filter((entry) => sameCell(entry, day, slot)).sort((a, b) => a.position - b.position);
}

/** Puts `entry` into its cell at `index` (clamped) and numbers that cell again from 0. */
function insert(entries: readonly PlanEntry[], entry: PlanEntry, index: number): PlanEntry[] {
  const target = cellEntries(entries, entry.day, entry.slot);
  target.splice(Math.min(Math.max(index, 0), target.length), 0, entry);
  const positions = new Map(target.map((item, position) => [item, position]));
  return [...entries.filter((item) => !sameCell(item, entry.day, entry.slot)), ...target]
    .map((item) => positions.has(item) ? { ...item, position: positions.get(item)! } : item);
}

function renumber(entries: readonly PlanEntry[], day: string, slot: MealSlot): PlanEntry[] {
  const positions = new Map(cellEntries(entries, day, slot).map((item, position) => [item.id, position]));
  return entries.map((item) => sameCell(item, day, slot) ? { ...item, position: positions.get(item.id)! } : item);
}

/**
 * The optimistic week: the same rules as the server. A move's `index` counts the target cell without the moved
 * entry; an add's `index` counts the whole cell. Positions in each touched cell are renumbered from 0.
 */
export function applyPlanChange(entries: readonly PlanEntry[], change: PlanChange): PlanEntry[] {
  switch (change.type) {
    case "add":
      return insert(entries, change.entry, change.index);
    case "move": {
      const entry = entries.find(({ id }) => id === change.id);
      if (!entry) return [...entries];
      const rest = renumber(entries.filter(({ id }) => id !== change.id), entry.day, entry.slot);
      return insert(rest, { ...entry, day: change.day, slot: change.slot }, change.index);
    }
    case "update":
      return entries.map((entry) => entry.id !== change.id ? entry : {
        ...entry,
        ...(change.servings !== undefined && { servings: change.servings }),
        ...(change.note !== undefined && { note: change.note }),
        ...(change.title !== undefined && { title: change.title }),
      });
    case "delete": {
      const entry = entries.find(({ id }) => id === change.id);
      if (!entry) return [...entries];
      return renumber(entries.filter(({ id }) => id !== change.id), entry.day, entry.slot);
    }
  }
}

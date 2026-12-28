import { addDays } from "@/lib/iso-day";
import { listRecipesWithIngredients } from "@/modules/kitchen/recipes";
import { listMealPlan, listRecipeUses } from "@/modules/meal-plan/service";
import { getPantrySnapshot } from "@/modules/pantry/snapshot";
import { dayLoad } from "@/modules/week-review/load";
import { proposedSlots, proposeMeals, repeatFreeDays, type Rejection } from "@/modules/week-review/meals";
import type { MealDay } from "./meals-step";
import { readWeek } from "./review-data";
import { reasonText } from "./review-text";

/** The days still ahead with their planned dishes and proposals. */
export async function readMeals(userId: string, householdId: string, monday: string, today: string, rejections: readonly Rejection[]): Promise<MealDay[]> {
  const sunday = addDays(monday, 6);
  const [{ days, byDay }, recipes, pantry, planned, uses] = await Promise.all([
    readWeek(userId, householdId, monday, today),
    listRecipesWithIngredients(userId, householdId),
    getPantrySnapshot(userId, householdId),
    listMealPlan(userId, householdId, addDays(monday, -repeatFreeDays), sunday),
    listRecipeUses(userId, householdId, monday),
  ]);
  const ahead = days.filter((day) => day >= today);
  const busyEvenings = new Set(ahead.filter((day) => dayLoad(byDay.get(day) ?? []).busyEvening));
  const dishes = planned.map(({ id, day, slot, recipeId, recipeTitle, title }) => ({ id, day, slot, recipeId, title: recipeTitle ?? title }));
  const proposals = new Map(proposeMeals({
    days: ahead, monday, recipes, pantry: pantry?.rows ?? [], planned: dishes, uses, rejections, busyEvenings,
  }).map((proposal) => [`${proposal.day}:${proposal.slot}`, proposal]));
  return ahead.map((day) => ({
    day, busyEvening: busyEvenings.has(day),
    cells: proposedSlots.map((slot) => {
      const proposal = proposals.get(`${day}:${slot}`);
      return {
        slot,
        planned: dishes.filter((dish) => dish.day === day && dish.slot === slot).map(({ id, title, recipeId }) => ({ id, title, recipeId })),
        proposal: proposal ? {
          recipeId: proposal.recipe.id, title: proposal.recipe.title, prepMinutes: proposal.recipe.prepMinutes,
          reasons: proposal.reasons.map((reason) => reasonText(reason, sunday, monday)),
        } : null,
        changed: rejections.some((item) => item.day === day && item.slot === slot),
      };
    }),
  }));
}

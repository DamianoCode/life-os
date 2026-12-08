export const mealSlots = ["sniadanie", "obiad", "kolacja", "przekaska"] as const;
export type MealSlot = (typeof mealSlots)[number];

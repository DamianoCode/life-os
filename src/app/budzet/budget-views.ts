export const budgetViews = ["przeglad", "wydatki", "cele", "plan"] as const;
export type BudgetView = (typeof budgetViews)[number];

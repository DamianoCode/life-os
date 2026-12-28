export const budgetViews = ["przeglad", "wydatki", "oplaty", "cele", "plan"] as const;
export type BudgetView = (typeof budgetViews)[number];

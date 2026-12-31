export const budgetViews = ["przeglad", "wydatki", "oplaty", "cele", "plan"] as const;
export type BudgetView = (typeof budgetViews)[number];

export function budgetMonthHref(householdId: string, month: string, view: BudgetView) {
  return `/budzet?dom=${encodeURIComponent(householdId)}&miesiac=${month}${view === "przeglad" ? "" : `&widok=${view}`}`;
}

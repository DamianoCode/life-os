import type { BudgetPlan } from "./service";

export function getExpenseComparison({ expenses, monthAdjustments, limits }: Pick<BudgetPlan, "expenses" | "monthAdjustments" | "limits">) {
  const totalsByCategory = new Map<string, bigint>();
  const add = (category: string, amount: bigint) => totalsByCategory.set(category, (totalsByCategory.get(category) ?? 0n) + amount);
  for (const expense of expenses) add(expense.category, expense.amountMinor);
  for (const adjustment of monthAdjustments) add(adjustment.category, -adjustment.amountMinor);
  const comparison = limits.map(({ category, amount }) => ({
    category, limit: amount, spent: totalsByCategory.get(category) ?? 0n,
  }));
  const totalSpent = comparison.reduce((total, item) => total + item.spent, 0n);
  const totalLimit = comparison.reduce((total, item) => total + item.limit, 0n);
  const totalAdjusted = monthAdjustments.reduce((total, item) => total + item.amountMinor, 0n);
  return { comparison, totalSpent, totalLimit, totalAdjusted };
}

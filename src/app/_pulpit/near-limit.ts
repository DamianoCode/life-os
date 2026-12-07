import type { CategoryCode } from "../../modules/budget/plan";
import { nearLimitPercent } from "../../modules/budget/summary";

export type CategoryUse = { category: CategoryCode; limit: bigint; spent: bigint };
export type CategoryTone = "ok" | "near" | "full" | "over";
export type RankedCategory = CategoryUse & { tone: CategoryTone; remaining: bigint; percent: number };

/** Spent share of the limit in whole percent (can exceed 100). */
function percentOf(spent: bigint, limit: bigint) {
  return Number((spent * 100n) / limit);
}

/**
 * Categories closest to their limit, most strained first: over the limit before exactly used up before the rest,
 * then by share of the limit spent. Only categories with a limit and some spending count. At most `max` rows.
 */
export function categoriesNearLimit(rows: readonly CategoryUse[], max = 3): RankedCategory[] {
  return rows
    .filter(({ limit, spent }) => limit > 0n && spent > 0n)
    .map((row) => {
      const remaining = row.limit - row.spent;
      const percent = percentOf(row.spent, row.limit);
      const tone: CategoryTone = remaining < 0n ? "over" : remaining === 0n ? "full" : percent >= nearLimitPercent ? "near" : "ok";
      return { ...row, remaining, percent, tone };
    })
    .sort((a, b) => b.percent - a.percent || Number(a.remaining - b.remaining))
    .slice(0, Math.max(0, max));
}

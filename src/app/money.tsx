import { formatAmount } from "@/modules/budget/plan";

/**
 * An amount with tabular digits, so columns line up, and a proportional decimal comma:
 * the typeface's tabular comma is a full figure wide and splits "3702,34" visually.
 */
export function Money({ amount }: { amount: bigint }) {
  const text = formatAmount(amount);
  const comma = text.lastIndexOf(",");
  if (comma < 0) return <span className="money">{text}</span>;
  return <span className="money">{text.slice(0, comma)}<span className="money-sep">,</span>{text.slice(comma + 1)}</span>;
}

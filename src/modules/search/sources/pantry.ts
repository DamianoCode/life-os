import { eq } from "drizzle-orm";
import { expiryHint, pantryLocationLabels, productDomId } from "../../../app/_pantry/pantry-text";
import { pantryItems } from "../../../db/pantry-schema";
import { formatQuantity } from "../../kitchen/ingredients";
import { groupPantry } from "../../pantry/group";
import { mark, score } from "../query";
import { best, type SearchSource } from "../source";
import { foundHref } from "../types";

/** Products as the pantry shows them: every batch of one together. Matched here, a home has a few hundred at most. */
export const pantrySource: SearchSource = {
  kind: "pantry",
  householdOnly: true,
  async find({ tx, householdId, query, limit, today }) {
    const rows = await tx.select().from(pantryItems).where(eq(pantryItems.householdId, householdId!));
    const products = groupPantry(rows, today).sort((left, right) => Number(left.total <= 0) - Number(right.total <= 0));
    return best(products, ({ name }) => score(query, name), limit, (product, rank) => {
      const expiry = expiryHint(product.nearestExpiry, product.status, today);
      return {
        rank, id: product.key, title: mark(query, product.name),
        details: product.total > 0
          ? [formatQuantity(product.total, product.unit), pantryLocationLabels[product.location], ...(expiry ? [`termin: ${expiry}`] : [])] : ["skończyło się"],
        href: foundHref("/zapasy", { dom: householdId! }, productDomId(product.key)),
      };
    });
  },
};

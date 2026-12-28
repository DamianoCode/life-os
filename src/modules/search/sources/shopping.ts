import { desc, eq } from "drizzle-orm";
import { shoppingListItems } from "../../../db/kitchen-schema";
import { formatQuantity } from "../../kitchen/ingredients";
import { aisleLabels } from "../../kitchen/vocabulary";
import { mark, score } from "../query";
import { best, type SearchSource } from "../source";
import { foundHref } from "../types";

/** The shopping list, bought items too. One household's list is short, so it is matched here. */
export const shoppingSource: SearchSource = {
  kind: "shopping",
  householdOnly: true,
  async find({ tx, householdId, query, limit }) {
    const items = await tx.select({
      id: shoppingListItems.id, name: shoppingListItems.name, quantity: shoppingListItems.quantity, unit: shoppingListItems.unit,
      aisle: shoppingListItems.aisle, checked: shoppingListItems.checked,
    }).from(shoppingListItems).where(eq(shoppingListItems.householdId, householdId!))
      .orderBy(shoppingListItems.checked, desc(shoppingListItems.createdAt), shoppingListItems.id);
    return best(items, ({ name }) => score(query, name), limit, (item, rank) => ({
      rank, id: item.id, title: mark(query, item.name),
      details: [formatQuantity(item.quantity, item.unit), aisleLabels[item.aisle]].filter(Boolean),
      done: item.checked ? "kupione" : undefined,
      href: foundHref("/zakupy", { dom: householdId! }, `zakup-${item.id}`),
    }));
  },
};

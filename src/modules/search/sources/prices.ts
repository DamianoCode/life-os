import { priceTexts, unknownShop } from "../../../app/_prices/price-text";
import { taskDateLabel } from "../../../app/_tasks/task-dates";
import { readProductSummaries } from "../../kitchen/prices/service";
import { mark, score, snippet } from "../query";
import { best, type SearchSource } from "../source";

/** Products from receipts, also by the names joined to them, with the last price. */
export const priceSource: SearchSource = {
  kind: "price",
  householdOnly: true,
  async find({ tx, householdId, query, titlesOnly, limit, today }) {
    const rank = (name: string, otherNames: string[]) => score(query, name, titlesOnly ? [] : otherNames);
    const products = await readProductSummaries(tx, householdId!, today, (name, otherNames) => rank(name, otherNames) !== null);
    return best(products, ({ name, otherNames }) => rank(name, otherNames), limit, ({ id, name, otherNames, last, base }, value) => ({
      rank: value, id, title: mark(query, name), snippet: snippet(query, name, otherNames),
      amount: { text: priceTexts(last, base).main, marks: [] },
      details: [taskDateLabel(last.day, today), last.shop ?? unknownShop],
      href: `/zakupy/ceny/${id}`,
    }));
  },
};

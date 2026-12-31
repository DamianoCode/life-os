import { normalizeQuantityInput } from "../kitchen/validation";
import { cookSchema } from "./validation";

const blankToNull = (value: FormDataEntryValue | null) => typeof value === "string" && value.trim() === "" ? null : value;
const wholeNumber = (value: FormDataEntryValue | null) => typeof value === "string" && /^\d+$/.test(value.trim()) ? Number(value) : value;

/**
 * The "Ugotowane" sheet. Per ingredient: `row` (its id), `take_<id>`, `amount_<id>` in `unit_<id>`. Per batch without a
 * package size: `pq_<id>` and `pu_<id>`. `seen`: `<batch id>:<revision>` of every batch shown.
 */
export function parseCookForm(form: FormData) {
  const entryId = form.get("entryId");
  return cookSchema.safeParse({
    requestKey: form.get("requestKey"),
    source: entryId === null ? { recipeId: form.get("recipeId") } : { entryId },
    servings: wholeNumber(form.get("servings")),
    rows: form.getAll("row").map((id) => {
      const include = form.get(`take_${id}`) === "on";
      // What stands in a row that is left out does not matter, not even when it is nonsense.
      const quantity = include ? normalizeQuantityInput(form.get(`amount_${id}`)) : null;
      return { id, include, amount: quantity === null ? null : { quantity, unit: blankToNull(form.get(`unit_${id}`)) } };
    }),
    sizes: [...form.entries()].flatMap(([key, value]) => {
      const quantity = key.startsWith("pq_") ? normalizeQuantityInput(value) : null;
      return quantity === null ? [] : [{ batchId: key.slice(3), quantity, unit: form.get(`pu_${key.slice(3)}`) }];
    }),
    seen: form.getAll("seen").map((value) => {
      const [id, revision] = String(value).split(":");
      return { id, revision: wholeNumber(revision ?? null) };
    }),
  });
}

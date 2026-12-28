import { z } from "zod";
import { parseIngredientList } from "./ingredients";
import { normalizeQuantityInput, recipeInputSchema } from "./validation";

const fieldMessages = {
  title: "Wpisz nazwę przepisu o długości do 120 znaków.",
  servings: "Podaj liczbę porcji od 1 do 50.",
  prepMinutes: "Podaj czas od 1 do 1440 minut albo zostaw to pole puste.",
  instructions: "Instrukcja może mieć do 20 000 znaków.",
  sourceUrl: "Podaj poprawny adres HTTP lub HTTPS o długości do 2000 znaków.",
  sourceBook: "Tytuł książki może mieć do 200 znaków.",
  sourcePage: "Podaj stronę od 1 do 10 000 albo zostaw to pole puste.",
  ingredients: "Sprawdź nazwy, ilości, jednostki i notatki składników. Przepis może mieć do 200 składników.",
};

type RecipeField = keyof typeof fieldMessages;
export type RecipeFieldErrors = Partial<Record<RecipeField, string>>;
export type RecipeFormResult =
  | { success: true; data: z.output<typeof recipeInputSchema> }
  | { success: false; fieldErrors: RecipeFieldErrors };

function blankToNull(value: FormDataEntryValue | null) {
  return typeof value === "string" && value.trim() === "" ? null : value;
}

function integerField(value: FormDataEntryValue | null) {
  return typeof value === "string" && /^\d+$/.test(value.trim()) ? Number(value) : value;
}

function readIngredients(form: FormData): unknown {
  const json = blankToNull(form.get("ingredients"));
  if (json === null) {
    const text = form.get("ingredientsText");
    if (text === null) return [];
    return typeof text === "string" ? parseIngredientList(text, { recipeLine: true }) : undefined;
  }
  if (typeof json !== "string") return undefined;

  let rows: unknown;
  try {
    rows = JSON.parse(json);
  } catch {
    return undefined;
  }
  if (!Array.isArray(rows)) return undefined;

  return rows.flatMap((row: unknown): unknown[] => {
    if (row === null || typeof row !== "object" || !("name" in row)) return [row];
    if (typeof row.name === "string" && !row.name.trim()) return [];
    if (!("quantity" in row) || typeof row.quantity !== "string") return [row];

    return [{ ...row, quantity: normalizeQuantityInput(row.quantity) }];
  });
}

export function parseRecipeForm(form: FormData): RecipeFormResult {
  const ingredients = readIngredients(form);
  const result = recipeInputSchema.safeParse({
    title: form.get("title"),
    servings: integerField(form.get("servings")),
    prepMinutes: integerField(blankToNull(form.get("prepMinutes"))),
    instructions: form.get("instructions"),
    sourceUrl: blankToNull(form.get("sourceUrl")),
    sourceBook: blankToNull(form.get("sourceBook")),
    sourcePage: integerField(blankToNull(form.get("sourcePage"))),
    ingredients,
  });
  if (result.success) return { success: true, data: result.data };

  const fieldErrors: RecipeFieldErrors = {};
  for (const { path: [key] } of result.error.issues) {
    if (typeof key === "string" && Object.hasOwn(fieldMessages, key)) {
      const field = key as RecipeField;
      fieldErrors[field] = fieldMessages[field];
    }
  }
  if (ingredients === undefined) fieldErrors.ingredients = "Nie udało się odczytać listy składników.";
  return { success: false, fieldErrors };
}

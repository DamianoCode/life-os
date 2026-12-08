import { z } from "zod";
import { parseIngredientLine } from "../kitchen/ingredients";
import { itemNameKey } from "../kitchen/merge";
import { recipeIngredientSchema, recipeInputSchema, recipeServingsSchema } from "../kitchen/validation";
import { mealPlanDaySchema, mealPlanTitleSchema } from "./validation";
import { mealSlots } from "./vocabulary";

export const mealPlanImportMaxBytes = 256 * 1024;
export const mealPlanImportSizeError = "JSON może mieć najwyżej 256 KB.";
const duplicateDateError = "Data występuje więcej niż raz.";

export function mealPlanImportTooLarge(raw: string): boolean {
  return raw.length > mealPlanImportMaxBytes || new TextEncoder().encode(raw).byteLength > mealPlanImportMaxBytes;
}

const validText = z.string().refine((value) => !/[\0\uD800-\uDFFF]/u.test(value), "Tekst zawiera niedozwolony znak.");
const title = validText.pipe(mealPlanTitleSchema);
const recipeTitle = title.refine((value) => itemNameKey(value).length > 0, "Podaj tytuł przepisu.");
const mealSchema = z.object({
  slot: z.enum(mealSlots),
  recipe: recipeTitle.optional(),
  title: title.optional(),
  servings: recipeServingsSchema.optional(),
  note: validText.max(200).optional(),
}).refine(({ recipe, title }) => (recipe === undefined) !== (title === undefined), {
  message: "Podaj dokładnie jedno pole: recipe (przepis) albo title (nazwa dania).",
});

const ingredientFields = z.object({
  name: validText.pipe(recipeIngredientSchema.shape.name),
  quantity: recipeIngredientSchema.shape.quantity.unwrap().optional(),
  unit: recipeIngredientSchema.shape.unit.unwrap().optional(),
  note: validText.pipe(recipeIngredientSchema.shape.note.unwrap().unwrap()).optional(),
});

const ingredientSchema = z.preprocess(
  (value) => {
    if (typeof value !== "string") return value;
    if (!validText.safeParse(value).success) return { name: value };
    const parsed = parseIngredientLine(value, { preserveInvalidValues: true });
    return parsed ? {
      name: parsed.name, quantity: parsed.quantity ?? undefined, unit: parsed.unit ?? undefined, note: parsed.note ?? undefined,
    } : { name: "" };
  },
  ingredientFields,
).transform(({ quantity, unit, ...ingredient }) => ({
  ...ingredient, quantity: quantity ?? null, unit: unit ?? null,
}));

const recipeSchema = z.object({
  title: recipeTitle,
  servings: recipeServingsSchema,
  prepMinutes: recipeInputSchema.shape.prepMinutes.unwrap().unwrap().optional(),
  ingredients: z.array(ingredientSchema).max(60),
  instructions: validText.pipe(recipeInputSchema.shape.instructions).default(""),
  sourceUrl: validText.pipe(recipeInputSchema.shape.sourceUrl.unwrap().unwrap()).optional(),
});

export const mealPlanImportSchema = z.object({
  format: z.literal("life-os/jadlospis"),
  version: z.literal(1),
  days: z.array(z.object({
    date: mealPlanDaySchema,
    meals: z.array(mealSchema).max(12),
  })).min(1).max(14),
  recipes: z.array(recipeSchema).max(40).default([]),
}).superRefine(({ days, recipes }, ctx) => {
  const dates = new Set<string>();
  for (const [index, day] of days.entries()) {
    if (dates.has(day.date)) {
      ctx.addIssue({ code: "custom", path: ["days", index, "date"], message: duplicateDateError });
    }
    dates.add(day.date);
  }
  const recipeKeys = new Set<string>();
  for (const [index, recipe] of recipes.entries()) {
    const key = itemNameKey(recipe.title);
    if (recipeKeys.has(key)) {
      ctx.addIssue({ code: "custom", path: ["recipes", index, "title"], message: "Tytuł przepisu powtarza się w pliku." });
    }
    recipeKeys.add(key);
  }
});

export type MealPlanImportReference = { date: string; meal: number; title: string; key: string };
export type MealPlanImport = z.output<typeof mealPlanImportSchema> & { unresolved: MealPlanImportReference[] };
export type MealPlanImportParseResult = { ok: true; plan: MealPlanImport } | { ok: false; errors: string[] };

function importPath(path: PropertyKey[], input: unknown): string {
  const [section, index, field, entry, detail] = path;
  if (section === "days" && typeof index === "number") {
    const days = (input as { days?: { date?: unknown }[] }).days;
    const date = days?.[index]?.date;
    const day = typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : index + 1;
    const label = typeof entry === "number" ? `Dzień ${day}, posiłek ${entry + 1}` : `Dzień ${day}`;
    const property = typeof entry === "number" ? detail : field;
    return property === undefined ? label : `${label} (${String(property)})`;
  }
  if (section === "recipes" && typeof index === "number") {
    const label = typeof entry === "number" ? `Przepis ${index + 1}, składnik ${entry + 1}` : `Przepis ${index + 1}`;
    const property = typeof entry === "number" ? detail : field;
    return property === undefined ? label : `${label} (${String(property)})`;
  }
  return section === undefined ? "JSON" : `Pole ${String(section)}`;
}

const fieldErrors: Record<string, string> = {
  format: "Oczekiwano formatu „life-os/jadlospis”.",
  version: "Oczekiwano wersji 1.",
  days: "Podaj listę od 1 do 14 dni.",
  date: "Podaj datę w formacie RRRR-MM-DD z lat 2000–2100.",
  meals: "Podaj listę maksymalnie 12 posiłków.",
  slot: "Dozwolone wartości to sniadanie, obiad, kolacja i przekaska.",
  recipe: "Podaj tytuł przepisu o długości od 1 do 120 znaków.",
  title: "Podaj nazwę o długości od 1 do 120 znaków.",
  servings: "Podaj całkowitą liczbę porcji od 1 do 50.",
  note: "Podaj tekst o długości do 200 znaków.",
  recipes: "Podaj listę maksymalnie 40 przepisów.",
  prepMinutes: "Podaj całkowity czas przygotowania od 1 do 1440 minut.",
  ingredients: "Podaj listę maksymalnie 60 składników.",
  name: "Podaj nazwę składnika o długości od 1 do 120 znaków.",
  quantity: "Podaj dodatnią ilość do 9 999 999,999 z dokładnością do trzech miejsc po przecinku.",
  unit: "Podaj jednostkę z listy: szt, g, kg, ml, l, lyzka, lyzeczka, szklanka, opak, szczypta.",
  instructions: "Podaj tekst o długości do 20 000 znaków.",
  sourceUrl: "Podaj adres HTTP lub HTTPS o długości do 2000 znaków.",
};

function importIssue(issue: z.core.$ZodIssue, input: unknown): string {
  const field = issue.path.at(-1);
  const message = issue.code === "custom" && (field !== "date" || issue.message === duplicateDateError)
    ? issue.message
    : fieldErrors[String(field)] ?? "Oczekiwano obiektu z danymi.";
  return `${importPath(issue.path, input)}: ${message}`;
}

export function parseMealPlanImport(raw: string): MealPlanImportParseResult {
  if (mealPlanImportTooLarge(raw)) return { ok: false, errors: [mealPlanImportSizeError] };
  let input: unknown;
  try {
    input = JSON.parse(raw.replace(/^\uFEFF/, ""));
  } catch {
    return { ok: false, errors: ["JSON ma nieprawidłową składnię."] };
  }
  const result = mealPlanImportSchema.safeParse(input);
  if (!result.success) return { ok: false, errors: result.error.issues.map((issue) => importIssue(issue, input)) };

  const recipeKeys = new Set(result.data.recipes.map(({ title }) => itemNameKey(title)));
  const unresolved: MealPlanImportReference[] = [];
  for (const { date, meals } of result.data.days) {
    for (const [index, meal] of meals.entries()) {
      if (meal.recipe === undefined) continue;
      const key = itemNameKey(meal.recipe);
      if (!recipeKeys.has(key)) unresolved.push({ date, meal: index + 1, title: meal.recipe, key });
    }
  }
  return { ok: true, plan: { ...result.data, unresolved } };
}

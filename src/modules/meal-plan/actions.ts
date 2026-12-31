"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { ZodError } from "zod";
import { RowLimitError } from "../../db/row-limit";
import { auth } from "../../lib/auth";
import { householdIdSchema } from "../kitchen/validation";
import { commitMealPlanImport, MealPlanImportValidationError, previewMealPlanImport, type MealPlanImportPreview } from "./import";
import { mealPlanImportMaxBytes, mealPlanImportSizeError, mealPlanImportTooLarge } from "./import-format";
import {
  parseAddMealPlanEntryForm, parseAddWeekToShoppingForm, parseMealPlanEntryId, parseMoveMealPlanEntryForm,
  parseUpdateMealPlanEntryForm,
} from "./meal-plan-form";
import {
  addMealPlanEntry, deleteMealPlanEntry, MealPlanAccessError, moveMealPlanEntry, updateMealPlanEntry,
} from "./service";
import { addWeekToShopping, weekCooked } from "./shopping";
import { weekDays } from "./week";
import { weekLabel } from "../../app/_meal-plan/plan-text";

export type MealPlanFormState = { error?: string; notice?: string; entryId?: string };
export type MealPlanShoppingState = { error?: string; notice?: string; added?: number };
export type MealPlanImportPreviewState = {
  requestKey: string;
  error?: string;
  errors?: string[];
  preview?: MealPlanImportPreview;
  raw?: string;
};
export type MealPlanImportCommitState = { error?: string; notice?: string; weeks?: string[] };

const householdUnavailable = "Utracono dostęp do tego gospodarstwa.";
const entryUnavailable = "Ten wpis jest już niedostępny.";
const plurals = new Intl.PluralRules("pl");

async function currentUserId() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/logowanie");
  return session.user.id;
}

async function applyMealPlanChange(
  operation: () => Promise<MealPlanFormState>,
  accessError: string,
): Promise<MealPlanFormState> {
  try {
    const state = await operation();
    revalidatePath("/jadlospis");
    revalidatePath("/kalendarz");
    revalidatePath("/");
    return state;
  } catch (error) {
    if (error instanceof MealPlanAccessError) return { error: accessError };
    if (error instanceof RowLimitError) return { error: error.message };
    if (error instanceof ZodError) {
      const issue = error.issues[0];
      return { error: issue?.code === "custom" ? issue.message : "Sprawdź dane wpisu." };
    }
    throw error;
  }
}

export async function addMealPlanEntryAction(_: MealPlanFormState, form: FormData): Promise<MealPlanFormState> {
  const userId = await currentUserId();
  const input = parseAddMealPlanEntryForm(form);
  if (!input.success) return { error: "Podaj nazwę dania lub wybierz przepis i sprawdź liczbę porcji oraz termin." };

  const { householdId, ...entry } = input.data;
  return applyMealPlanChange(async () => {
    const { id } = await addMealPlanEntry(userId, householdId, entry);
    return { entryId: id };
  }, householdUnavailable);
}

export async function moveMealPlanEntryAction(_: MealPlanFormState, form: FormData): Promise<MealPlanFormState> {
  const userId = await currentUserId();
  const input = parseMoveMealPlanEntryForm(form);
  if (!input.success) return { error: "Nieprawidłowe miejsce w jadłospisie." };

  return applyMealPlanChange(async () => {
    await moveMealPlanEntry(userId, input.data);
    return {};
  }, entryUnavailable);
}

export async function updateMealPlanEntryAction(_: MealPlanFormState, form: FormData): Promise<MealPlanFormState> {
  const userId = await currentUserId();
  const input = parseUpdateMealPlanEntryForm(form);
  if (!input.success) return { error: "Sprawdź nazwę dania, liczbę porcji i notatkę." };

  return applyMealPlanChange(async () => {
    await updateMealPlanEntry(userId, input.data);
    return { notice: "Zapisano zmiany." };
  }, entryUnavailable);
}

export async function deleteMealPlanEntryAction(_: MealPlanFormState, form: FormData): Promise<MealPlanFormState> {
  const userId = await currentUserId();
  const input = parseMealPlanEntryId(form);
  if (!input.success) return { error: entryUnavailable };

  return applyMealPlanChange(async () => {
    await deleteMealPlanEntry(userId, input.data);
    return { notice: "Usunięto z jadłospisu." };
  }, entryUnavailable);
}

export async function addWeekToShoppingAction(_: MealPlanShoppingState, form: FormData): Promise<MealPlanShoppingState> {
  const userId = await currentUserId();
  const input = parseAddWeekToShoppingForm(form);
  if (!input.success) return { error: "Sprawdź tydzień, wpisy i wybrane pozycje." };

  const { householdId, ...week } = input.data;
  try {
    const { added, alreadyAdded, cooked } = await addWeekToShopping(userId, householdId, week);
    if (cooked) {
      revalidatePath("/jadlospis");
      return { error: weekCooked };
    }
    if (alreadyAdded) {
      return { error: "Ten tydzień jest już na liście zakupów. Zaznacz „Uwzględnij już dodane”, aby dodać ponownie." };
    }

    revalidatePath("/jadlospis");
    revalidatePath("/zakupy");
    revalidatePath("/");
    const plural = plurals.select(added);
    const label = plural === "one" ? "pozycję" : plural === "few" ? "pozycje" : "pozycji";
    return { added, notice: `Dodano ${added} ${label} do listy zakupów.` };
  } catch (error) {
    if (error instanceof MealPlanAccessError) return { error: "Wybrane wpisy są już niedostępne." };
    if (error instanceof RowLimitError) return { error: error.message };
    if (error instanceof ZodError) return { error: "Sprawdź ilości. Łączna ilość pozycji może być zbyt duża." };
    throw error;
  }
}

export async function previewMealPlanImportAction(
  _: MealPlanImportPreviewState, form: FormData,
): Promise<MealPlanImportPreviewState> {
  const userId = await currentUserId();
  const requestKey = randomUUID();
  const household = householdIdSchema.safeParse(form.get("householdId"));
  if (!household.success) return { requestKey, error: householdUnavailable };

  const file = form.get("file");
  let raw = form.get("json");
  if (file instanceof File && file.size > 0) {
    if (file.size > mealPlanImportMaxBytes) return { requestKey, errors: [mealPlanImportSizeError] };
    try {
      raw = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(await file.arrayBuffer());
    } catch {
      return { requestKey, errors: ["Nie udało się odczytać pliku w kodowaniu UTF-8."] };
    }
  }
  if (typeof raw !== "string") return { requestKey, error: "Dodaj plik lub wklej JSON." };
  if (mealPlanImportTooLarge(raw)) return { requestKey, errors: [mealPlanImportSizeError] };
  if (raw.trim() === "") return { requestKey, error: "Dodaj plik lub wklej JSON." };

  try {
    const result = await previewMealPlanImport(userId, household.data, raw);
    if (!result.ok) return { requestKey, errors: result.errors };
    return { requestKey, preview: result.preview, raw: raw.replace(/^\uFEFF/, "") };
  } catch (error) {
    if (error instanceof MealPlanAccessError) return { requestKey, error: householdUnavailable };
    throw error;
  }
}

export async function commitMealPlanImportAction(
  _: MealPlanImportCommitState, form: FormData,
): Promise<MealPlanImportCommitState> {
  const userId = await currentUserId();
  const household = householdIdSchema.safeParse(form.get("householdId"));
  if (!household.success) return { error: householdUnavailable };

  const requestKey = form.get("requestKey");
  const raw = form.get("raw");
  const mode = form.get("mode");
  const createRecipes = form.getAll("create");
  if (typeof requestKey !== "string" || typeof raw !== "string" || (mode !== "append" && mode !== "replace")
    || !createRecipes.every((key): key is string => typeof key === "string")) {
    return { error: "Sprawdź dane importu i otwórz podgląd ponownie." };
  }
  if (mealPlanImportTooLarge(raw)) return { error: mealPlanImportSizeError };

  try {
    const { replayed, entries, weeks } = await commitMealPlanImport(userId, household.data, { requestKey, raw, mode, createRecipes });
    revalidatePath("/jadlospis");
    revalidatePath("/kalendarz");
    revalidatePath("/przepisy");
    revalidatePath("/");
    if (replayed) return { notice: "Ten import był już zapisany." };

    const plural = plurals.select(entries);
    const meals = plural === "one" ? "danie" : plural === "few" ? "dania" : "dań";
    const period = weeks.length === 1 ? "tygodnia" : "tygodni";
    const ranges = weeks.map((week) => weekLabel(weekDays(week))).join(", ");
    return { notice: `Zaimportowano ${entries} ${meals} z ${period} ${ranges}.`, weeks };
  } catch (error) {
    if (error instanceof MealPlanAccessError) return { error: householdUnavailable };
    if (error instanceof RowLimitError) return { error: error.message };
    if (error instanceof MealPlanImportValidationError) return { error: error.errors.join(" ") };
    if (error instanceof ZodError) return { error: "Sprawdź dane importu i otwórz podgląd ponownie." };
    throw error;
  }
}

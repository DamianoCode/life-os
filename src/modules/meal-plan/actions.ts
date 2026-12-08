"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { ZodError } from "zod";
import { auth } from "../../lib/auth";
import {
  parseAddMealPlanEntryForm, parseAddWeekToShoppingForm, parseMealPlanEntryId, parseMoveMealPlanEntryForm,
  parseUpdateMealPlanEntryForm,
} from "./meal-plan-form";
import {
  addMealPlanEntry, deleteMealPlanEntry, MealPlanAccessError, moveMealPlanEntry, updateMealPlanEntry,
} from "./service";
import { addWeekToShopping } from "./shopping";

export type MealPlanFormState = { error?: string; notice?: string; entryId?: string };
export type MealPlanShoppingState = { error?: string; notice?: string; added?: number };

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
    revalidatePath("/");
    return state;
  } catch (error) {
    if (error instanceof MealPlanAccessError) return { error: accessError };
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
    const { added, alreadyAdded } = await addWeekToShopping(userId, householdId, week);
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
    if (error instanceof ZodError) return { error: "Sprawdź ilości. Łączna ilość pozycji może być zbyt duża." };
    throw error;
  }
}

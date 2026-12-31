"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { RowLimitError } from "../../db/row-limit";
import { auth } from "../../lib/auth";
import { taskDateLabel } from "../../app/_tasks/task-dates";
import { cellLabel } from "../../app/_meal-plan/plan-text";
import { todayInWarsaw } from "../../lib/warsaw-date";
import { applyShoppingChanges } from "../kitchen/changes/service";
import { KitchenAccessError } from "../kitchen/access";
import { addTextError, parseShoppingTextForm } from "../kitchen/shopping-form";
import { parseAddWeekToShoppingForm, parseMealPlanEntryId } from "../meal-plan/meal-plan-form";
import { deleteMealPlanEntry, fillEmptyMeals, MealPlanAccessError } from "../meal-plan/service";
import { addWeekToShopping, weekCooked } from "../meal-plan/shopping";
import {
  deleteTask, handOverTask, moveTask, setTaskStatus, skipTask, TaskAccessError, TaskAssigneeError, TaskConflictError,
} from "../tasks/service";
import { reviewHref } from "./href";
import { parseDecision, parseDish, parseDishes, parseMeal, parseScope, parseStep, type TaskDecision } from "./input";
import { completeStep, dismissReview, finishReview, rejectDish, reopenMeal, WeekReviewAccessError, type ReviewScope } from "./service";

/** Every action saves at once, so leaving the review in the middle loses nothing. */
export type ReviewFormState = { error?: string; notice?: string };

const noAccess = "To gospodarstwo jest już niedostępne.";
const wrongForm = "Coś się nie zgadza. Odśwież stronę i spróbuj jeszcze raz.";

async function currentUserId() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/logowanie");
  return session.user.id;
}

function revalidate(...paths: string[]) {
  for (const path of ["/przeglad", "/", ...paths]) revalidatePath(path);
}

/** Runs `operation` for a signed-in person and the review their form names. `undefined` = nothing to say. */
async function inReview(form: FormData, operation: (scope: ReviewScope) => Promise<ReviewFormState>): Promise<ReviewFormState> {
  const userId = await currentUserId();
  const scope = parseScope(form);
  if (!scope.success) return { error: wrongForm };
  try {
    return await operation({ userId, ...scope.data });
  } catch (error) {
    if (error instanceof WeekReviewAccessError || error instanceof MealPlanAccessError || error instanceof KitchenAccessError) return { error: noAccess };
    if (error instanceof RowLimitError) return { error: error.message };
    throw error;
  }
}

const isShared = (scope: ReviewScope): scope is ReviewScope & { householdId: string } => scope.householdId !== undefined;

/** Signs the step and leads to the next one. */
async function goOn(scope: ReviewScope, form: FormData): Promise<ReviewFormState> {
  const input = parseStep(form);
  if (!input.success) return { error: wrongForm };
  await completeStep(scope, input.data.step, input.data.status);
  revalidate();
  redirect(reviewHref({ ...scope, step: input.data.next }));
}

/** "Dalej" and "Pomiń". */
export async function completeStepAction(_: ReviewFormState, form: FormData): Promise<ReviewFormState> {
  return inReview(form, (scope) => goOn(scope, form));
}

/** "Gotowe" */
export async function finishReviewAction(_: ReviewFormState, form: FormData): Promise<ReviewFormState> {
  return inReview(form, async (scope) => {
    await finishReview(scope);
    revalidate();
    return {};
  });
}

/** "Nie w tym tygodniu" on the Pulpit. */
export async function dismissReviewAction(_: ReviewFormState, form: FormData): Promise<ReviewFormState> {
  return inReview(form, async ({ userId, week }) => {
    await dismissReview(userId, week);
    revalidatePath("/");
    return {};
  });
}

/** What was decided about a task: the row shows it, and the next decision starts from there. */
export type TaskDecisionResult = { op: TaskDecision["op"]; notice: string; day?: string; person?: string };
/** Decisions of this visit by task, and what to say about the last one. */
export type TaskDecisionsState = ReviewFormState & { results: Record<string, TaskDecisionResult>; last?: string };

async function decide(userId: string, input: TaskDecision): Promise<Omit<TaskDecisionResult, "op">> {
  const { id, seenDay, op } = input;
  switch (op) {
    case "move":
      await moveTask(userId, { id, seenDay, day: input.day });
      return { day: input.day, notice: `przełożone: ${taskDateLabel(input.day, todayInWarsaw())}` };
    case "give":
      await handOverTask(userId, { id, person: input.person, seenPerson: input.seenPerson });
      return { person: input.person, notice: "oddane" };
    case "done":
      await setTaskStatus(userId, { id, status: "DONE", seenDay });
      return { notice: "zrobione" };
    case "skip":
      return { notice: await skipTask(userId, { id, seenDay }) === "ended" ? "pominięte, to był ostatni raz" : "pominięte tym razem" };
    case "delete":
      await deleteTask(userId, { id, seenDay, ...(input.series ? { scope: "series" } : {}) });
      return { notice: "usunięte" };
  }
}

/** One decision about an overdue, undated or planned task. */
export async function decideTaskAction({ results }: TaskDecisionsState, form: FormData): Promise<TaskDecisionsState> {
  const userId = await currentUserId();
  const input = parseDecision(form);
  if (!input.success) return { results, error: wrongForm };
  const { op, id } = input.data;
  const title = z.string().max(200).catch("Zadanie").parse(form.get("title"));
  // What an earlier decision here set still holds.
  const saved = (result: Omit<TaskDecisionResult, "op">): TaskDecisionsState =>
    ({ results: { ...results, [id]: { ...results[id], op, ...result } }, last: id, notice: `${title}: ${result.notice}.` });
  const refused = (error: string): TaskDecisionsState => ({ results, last: id, error: `${title}: ${error}` });
  try {
    const result = await decide(userId, input.data);
    revalidate("/zadania", "/kalendarz");
    return saved(result);
  } catch (error) {
    // Gone after "Usuń" or after skipping the last time: a repeated request finds nothing, which is what it wanted.
    if (error instanceof TaskAccessError && (op === "delete" || op === "skip")) return saved({ notice: op === "delete" ? "usunięte" : "pominięte tym razem" });
    if (error instanceof TaskConflictError || error instanceof TaskAccessError) {
      revalidate("/zadania", "/kalendarz");
      return refused("ktoś w międzyczasie zmienił to zadanie, więc nic nie nadpisano.");
    }
    if (error instanceof RowLimitError) return refused(error.message);
    if (error instanceof TaskAssigneeError) return refused("tej osobie nie można go oddać.");
    throw error;
  }
}

/** "Inne danie", and "Usuń" (`closed`). */
export async function rejectDishAction(_: ReviewFormState, form: FormData): Promise<ReviewFormState> {
  return inReview(form, async (scope) => {
    const dish = parseDish(form);
    if (!isShared(scope) || !dish.success) return { error: wrongForm };
    await rejectDish(scope, { ...dish.data, closed: form.has("closed") });
    revalidatePath("/przeglad");
    return {};
  });
}

/** "Zaproponuj coś" on a meal left empty. */
export async function reopenMealAction(_: ReviewFormState, form: FormData): Promise<ReviewFormState> {
  return inReview(form, async (scope) => {
    const meal = parseMeal(form);
    if (!isShared(scope) || !meal.success) return { error: wrongForm };
    await reopenMeal(scope, meal.data);
    revalidatePath("/przeglad");
    return {};
  });
}

/**
 * Plans the proposed dishes the person saw, one (`only`) or all of them. With `advance` it goes on to the next step, unless
 * some meal could not be planned: then it stays and says which.
 */
export async function planDishesAction(_: ReviewFormState, form: FormData): Promise<ReviewFormState> {
  return inReview(form, async (scope) => {
    const dishes = parseDishes(form);
    if (!isShared(scope) || !dishes.success) return { error: wrongForm };
    const result = await fillEmptyMeals(scope.userId, scope.householdId, dishes.data);
    revalidate("/jadlospis", "/kalendarz");
    const cells = (outcome: string) => result.filter((meal) => meal.outcome === outcome).map(({ day, slot }) => cellLabel(day, slot).toLowerCase()).join("; ");
    const taken = cells("taken");
    const gone = cells("gone");
    if (taken || gone) {
      return { error: [
        taken && `Ktoś w międzyczasie zaplanował tu coś innego: ${taken}. Zostaje jego wybór.`,
        gone && `Tego przepisu już nie ma: ${gone}.`,
      ].filter(Boolean).join(" ") };
    }
    return form.has("only") ? { notice: "Zaplanowane." } : goOn(scope, form);
  });
}

/** Takes a planned dish out of the meal plan again. */
export async function removePlannedDishAction(_: ReviewFormState, form: FormData): Promise<ReviewFormState> {
  const userId = await currentUserId();
  const id = parseMealPlanEntryId(form);
  if (!id.success) return { error: wrongForm };
  try {
    await deleteMealPlanEntry(userId, id.data);
  } catch (error) {
    // Already removed, here or on the other phone.
    if (!(error instanceof MealPlanAccessError)) throw error;
  }
  revalidate("/jadlospis", "/kalendarz");
  return { notice: "Usunięto z jadłospisu." };
}

/** "Do listy zakupów" of Jadłospis, then the next step. The dishes remember that they are on the list, so nothing goes there twice. */
export async function addReviewShoppingAction(_: ReviewFormState, form: FormData): Promise<ReviewFormState> {
  // This form is the meal plan's own: `week` is an ISO week there, and the review's Monday comes as `monday`.
  const input = parseAddWeekToShoppingForm(form);
  const own = new FormData();
  for (const [name, value] of form) if (!["week", "householdId"].includes(name)) own.append(name, value);
  own.set("week", String(form.get("monday") ?? ""));
  own.set("dom", String(form.get("householdId") ?? ""));
  return inReview(own, async (scope) => {
    if (!input.success || !isShared(scope)) return { error: "Sprawdź ilości zaznaczonych produktów." };
    const { householdId, ...week } = input.data;
    try {
      const { alreadyAdded, cooked } = await addWeekToShopping(scope.userId, householdId, week);
      revalidate("/jadlospis", "/zakupy");
      if (cooked) return { error: weekCooked };
      if (alreadyAdded) return { notice: "Te dania są już na liście zakupów. Nic nie dopisano drugi raz." };
    } catch (error) {
      if (error instanceof z.ZodError) return { error: "Sprawdź ilości. Łączna ilość pozycji może być zbyt duża." };
      if (error instanceof MealPlanAccessError) {
        revalidate("/jadlospis");
        return { error: "Jadłospis zmienił się w międzyczasie. Sprawdź listę jeszcze raz." };
      }
      throw error;
    }
    return goOn(scope, own);
  });
}

/** A key per product of one form, the same each time the form is sent. */
function changeId(requestKey: string, index: number) {
  const hash = createHash("sha256").update(`${requestKey}:${index}`).digest("hex");
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

/** Quick add with a key from the form: sent again after a lost answer, it adds nothing twice (the list's own change keys). */
export async function addToListAction(_: ReviewFormState & { key?: string }, form: FormData): Promise<ReviewFormState & { key?: string }> {
  const userId = await currentUserId();
  const key = z.uuid().safeParse(form.get("requestKey"));
  const input = parseShoppingTextForm(form);
  if (!key.success) return { error: wrongForm };
  if (!input.success) return { error: addTextError };
  try {
    const results = await applyShoppingChanges(userId, input.data.householdId, input.data.items.map((item, index) => {
      const id = changeId(key.data, index);
      return { id, change: { kind: "add", id, ...item } };
    }));
    revalidate("/zakupy");
    if (results.some(({ status }) => status !== "saved")) return { error: "Nie wszystko się dopisało. Łączna ilość może być zbyt duża." };
    return { key: key.data, notice: `Dopisane: ${input.data.items.map(({ name }) => name).join(", ")}.` };
  } catch (error) {
    if (error instanceof KitchenAccessError) return { error: noAccess };
    if (error instanceof RowLimitError) return { error: error.message };
    throw error;
  }
}

"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { isAPIError } from "better-auth/api";
import { z } from "zod";
import { RowLimitError } from "@/db/row-limit";
import { auth } from "@/lib/auth";
import { HOUSEHOLDS_PER_PERSON } from "@/lib/auth-options";
import { todayInWarsaw } from "@/lib/warsaw-date";
import { reminderField } from "@/modules/notifications/reminder";
import {
  submittedTask, taskDetailsError, taskPeopleInput, taskRepeatErrors, taskRepeatInput, type SubmittedTaskValues, type TaskRepeatErrors,
} from "@/modules/tasks/repeat-form";
import {
  addSteps, addTask, changeStep, deleteTask, setTaskStatus, skipTask, TaskAccessError, TaskAssigneeError, TaskConflictError, TaskDoneError,
  TaskNoteConflictError, TaskReopenError, TaskRepeatEndError, TaskStepError, TaskStepLimitError, TaskTimeError, TaskTurnsError, updateTask,
} from "@/modules/tasks/service";
import {
  changeStepSchema, deleteTaskSchema, newStepsSchema, newTaskSchema, skipTaskSchema, taskStatusSchema, updateTaskSchema,
} from "@/modules/tasks/validation";
import { taskDateLabel } from "./_tasks/task-dates";

export type FormState = { error?: string; notice?: string };
/** A refused task form: errors of its repeat fields and, for a page without JavaScript, what was sent. */
export type TaskFormState = FormState & {
  repeatErrors?: TaskRepeatErrors; values?: SubmittedTaskValues;
  /** The note someone else has saved in the meantime ("" when they removed it). */
  otherNote?: string;
};

const taskUnavailable = "To zadanie jest już niedostępne.";
const taskChanged = "Ktoś w międzyczasie ukończył to zadanie albo zmienił jego powtarzanie lub osoby. Nic nie zapisano. Odśwież stronę i spróbuj ponownie.";
const repeatEndsEarly = "Koniec powtarzania nie może być przed pierwszym terminem.";
const assigneeUnavailable = "Tę osobę można przypisać tylko, gdy jest domownikiem.";

const taskDone = "Ktoś w międzyczasie ukończył to zadanie. Podpunktów ukończonego zadania nie można zmieniać.";

/** What the person can correct in the form; `undefined` for anything else. */
function taskInputError(error: unknown): TaskFormState | undefined {
  if (error instanceof RowLimitError) return { error: error.message };
  if (error instanceof TaskAssigneeError) return { error: assigneeUnavailable };
  if (error instanceof TaskRepeatEndError) return { error: "Sprawdź powtarzanie zadania.", repeatErrors: { repeatUntil: repeatEndsEarly } };
  if (error instanceof TaskTimeError) return { error: "Wybierz też dzień. Godzina bez dnia nie działa." };
  if (error instanceof TaskTurnsError) {
    return error.reason === "people" ? { error: "„Na zmianę” wymaga co najmniej dwóch osób." }
      : { error: "„Na zmianę” działa tylko w zadaniu, które się powtarza. Wybierz rodzaj powtarzania.", repeatErrors: {} };
  }
}

function revalidateTasks() {
  revalidatePath("/");
  revalidatePath("/zadania");
  revalidatePath("/kalendarz");
}

async function authenticatedRequest() {
  const requestHeaders = await headers();
  const session = await auth.api.getSession({ headers: requestHeaders });
  if (!session) redirect("/logowanie");
  return { requestHeaders, userId: session.user.id };
}

export async function createTaskAction(_: TaskFormState, form: FormData): Promise<TaskFormState> {
  const { userId } = await authenticatedRequest();
  const scope = form.get("scope");
  const values = {
    scope, title: form.get("title"), plannedFor: form.get("plannedFor"), plannedTime: form.get("plannedTime") ?? undefined,
    reminder: reminderField(form), note: form.get("note") ?? undefined, steps: form.get("steps") ?? undefined, repeat: taskRepeatInput(form, todayInWarsaw()),
  };
  const input = newTaskSchema.safeParse(scope === "household"
    ? { ...values, householdId: form.get("householdId"), ...taskPeopleInput(form) }
    : values);
  const refused = (state: TaskFormState): TaskFormState => ({ ...state, values: submittedTask(form) });

  if (!input.success) {
    const repeatErrors = taskRepeatErrors(input.error);
    return refused({
      error: repeatErrors ? "Sprawdź powtarzanie zadania."
        : taskDetailsError(input.error) ?? "Wpisz nazwę i sprawdź dzień oraz widoczność zadania.",
      repeatErrors,
    });
  }
  try {
    await addTask(userId, input.data);
  } catch (error) {
    if (error instanceof TaskAccessError) return refused({ error: "Utracono dostęp do tego gospodarstwa." });
    const wrong = taskInputError(error);
    if (wrong) return refused(wrong);
    throw error;
  }
  revalidateTasks();
  return { notice: "Dodano zadanie." };
}

export async function updateTaskAction(_: TaskFormState, form: FormData): Promise<TaskFormState> {
  const { userId } = await authenticatedRequest();
  const input = updateTaskSchema.safeParse({
    id: form.get("id"),
    title: form.get("title"),
    plannedFor: form.get("plannedFor") ?? undefined,
    plannedTime: form.get("plannedTime") ?? undefined,
    reminder: reminderField(form),
    note: form.get("note") ?? undefined,
    ...taskPeopleInput(form),
    repeat: taskRepeatInput(form, todayInWarsaw()),
    seenRepeat: form.get("seenRepeat") ?? undefined,
    seenWho: form.get("seenWho") ?? undefined,
    seenTitle: form.get("seenTitle") ?? undefined,
    seenDay: form.get("seenDay") ?? undefined,
    seenTime: form.get("seenTime") ?? undefined,
    seenReminder: reminderField(form, "seenReminder"),
    seenNote: form.get("seenNote") ?? undefined,
    restart: form.has("repeatRestart") || undefined,
  });
  const refused = (state: TaskFormState): TaskFormState => ({ ...state, values: submittedTask(form) });
  if (!input.success) {
    const repeatErrors = taskRepeatErrors(input.error);
    return refused({
      error: repeatErrors ? "Sprawdź powtarzanie zadania."
        : taskDetailsError(input.error) ?? "Wpisz nazwę i sprawdź dzień oraz przypisanie zadania.",
      repeatErrors,
    });
  }
  try {
    await updateTask(userId, input.data);
  } catch (error) {
    if (error instanceof TaskAccessError) return { error: taskUnavailable };
    if (error instanceof TaskConflictError) return refused({ error: taskChanged });
    if (error instanceof TaskNoteConflictError) {
      // The next try knows the other note, so saving again is a decision, not an accident.
      const otherNote = error.note ?? "";
      return {
        error: "Ktoś w międzyczasie zmienił notatkę. Nic nie zapisano. Popraw swoją notatkę i zapisz jeszcze raz.",
        otherNote, values: { ...submittedTask(form), seenNote: otherNote },
      };
    }
    const wrong = taskInputError(error);
    if (wrong) return refused(wrong);
    throw error;
  }
  revalidateTasks();
  return { notice: "Zapisano zmiany." };
}

const skipNotices = {
  skipped: "Pominięto. Zadanie przeszło na następny termin.",
  ended: "Pominięto ostatni termin. Powtarzanie się skończyło.",
  unchanged: "To zadanie ma już inny termin. Nic nie pominięto.",
};

/** "Pomiń tym razem", also as "Tylko to" when deleting. */
export async function skipTaskAction(_: FormState, form: FormData): Promise<FormState> {
  const { userId } = await authenticatedRequest();
  const input = skipTaskSchema.safeParse({ id: form.get("id"), seenDay: form.get("seenDay") ?? undefined });
  if (!input.success) return { error: "Nieprawidłowe zadanie do pominięcia." };
  let outcome;
  try {
    outcome = await skipTask(userId, input.data);
  } catch (error) {
    if (error instanceof RowLimitError) return { error: error.message };
    if (error instanceof TaskAccessError) return { error: taskUnavailable };
    throw error;
  }
  revalidateTasks();
  return { notice: skipNotices[outcome] };
}

/** A repeating task asks which: "only" skips this occurrence, "series" stops the whole repeat. */
export async function deleteTaskAction(state: FormState, form: FormData): Promise<FormState> {
  if (form.get("scope") === "only") return skipTaskAction(state, form);
  const { userId } = await authenticatedRequest();
  const input = deleteTaskSchema.safeParse({ id: form.get("id"), scope: form.get("scope") ?? undefined });
  if (!input.success) return { error: "Nieprawidłowe zadanie do usunięcia." };
  try {
    await deleteTask(userId, input.data);
  } catch (error) {
    if (error instanceof TaskAccessError) return { error: taskUnavailable };
    if (error instanceof TaskConflictError) return { error: taskChanged };
    throw error;
  }
  revalidateTasks();
  return { notice: "Usunięto zadanie." };
}

function reopenMessage({ reason, day }: TaskReopenError) {
  const next = day ? `Następne wystąpienie (${taskDateLabel(day, todayInWarsaw())})` : "Następne wystąpienie";
  return reason === "changed"
    ? `Nie przywrócono. ${next} ktoś już zmienił, więc zostaje na liście. Jeśli trzeba, zmień jego dzień.`
    : "Nie przywrócono. To zadanie wykonano już później jeszcze raz. Przywrócić można tylko ostatnie wykonanie.";
}

export async function setTaskStatusAction(_: FormState, form: FormData): Promise<FormState> {
  const { userId } = await authenticatedRequest();
  const input = taskStatusSchema.safeParse({ id: form.get("id"), status: form.get("status") });
  if (!input.success) return { error: "Nieprawidłowa zmiana zadania." };
  try {
    await setTaskStatus(userId, input.data);
  } catch (error) {
    if (error instanceof TaskAccessError) return { error: taskUnavailable };
    if (error instanceof TaskReopenError) return { error: reopenMessage(error) };
    if (error instanceof RowLimitError) return { error: error.message };
    throw error;
  }
  revalidateTasks();
  return {};
}

/** After a change of steps a page without JavaScript shows the task open; a refused text comes back, so it is not lost. */
export type StepFormState = FormState & { keepOpen?: true; value?: string };

function stepError(error: unknown): FormState | undefined {
  if (error instanceof TaskAccessError) return { error: taskUnavailable };
  if (error instanceof TaskDoneError) return { error: taskDone };
  if (error instanceof TaskStepError) return { error: "Ktoś w międzyczasie usunął ten podpunkt." };
  if (error instanceof TaskStepLimitError) {
    return { error: error.left > 0 ? `Zadanie może mieć do 50 podpunktów. Zmieści się jeszcze: ${error.left}.` : "Zadanie ma już 50 podpunktów. Więcej się nie zmieści." };
  }
}

/** One or many steps, one per line. */
export async function addStepsAction(_: StepFormState, form: FormData): Promise<StepFormState> {
  const { userId } = await authenticatedRequest();
  const text = form.get("steps");
  const refused = (state: FormState): StepFormState => ({ ...state, keepOpen: true, value: typeof text === "string" ? text.slice(0, 20_000) : "" });
  const input = newStepsSchema.safeParse({ taskId: form.get("taskId"), steps: text });
  if (!input.success) return refused({ error: input.error.issues[0]?.message });
  try {
    await addSteps(userId, input.data);
  } catch (error) {
    const known = stepError(error);
    if (known) return refused(known);
    throw error;
  }
  revalidateTasks();
  return { keepOpen: true };
}

/** Ticks, renames, moves or deletes one step. After a refusal the page shows the steps as they are now. */
export async function changeStepAction(_: StepFormState, form: FormData): Promise<StepFormState> {
  const { userId } = await authenticatedRequest();
  const input = changeStepSchema.safeParse({
    taskId: form.get("taskId"), id: form.get("id"), op: form.get("op") ?? "rename",
    title: form.get("title") ?? undefined, seenTitle: form.get("seenTitle") ?? undefined,
  });
  if (!input.success) {
    return { error: input.error.issues.find(({ path }) => path[0] === "title")?.message ?? "Nieprawidłowa zmiana podpunktu.", keepOpen: true };
  }
  try {
    await changeStep(userId, input.data);
  } catch (error) {
    const known = stepError(error);
    if (!known) throw error;
    revalidateTasks();
    return { ...known, keepOpen: true };
  }
  revalidateTasks();
  return { keepOpen: true };
}

export async function createHouseholdAction(_: FormState, form: FormData): Promise<FormState> {
  const { requestHeaders } = await authenticatedRequest();
  const name = z.string().trim().min(2).max(64).safeParse(form.get("name"));
  if (!name.success) return { error: "Nazwa gospodarstwa musi mieć od 2 do 64 znaków." };

  let id: string;
  try {
    const household = await auth.api.createOrganization({
      headers: requestHeaders,
      body: { name: name.data, slug: `dom-${randomUUID()}`, keepCurrentActiveOrganization: true },
    });
    if (!household) return { error: "Nie udało się utworzyć gospodarstwa." };
    id = household.id;
  } catch (error) {
    const code = isAPIError(error) ? error.body?.code : undefined;
    if (code === "YOU_ARE_NOT_ALLOWED_TO_CREATE_A_NEW_ORGANIZATION") {
      return { error: "Nowe gospodarstwo założysz, gdy pozwoli Ci na to administrator aplikacji. Do istniejącego dołączysz z zaproszenia." };
    }
    if (code === "YOU_HAVE_REACHED_THE_MAXIMUM_NUMBER_OF_ORGANIZATIONS") {
      return { error: `Można należeć najwyżej do ${HOUSEHOLDS_PER_PERSON} gospodarstw i tyle założyć w ciągu doby.` };
    }
    return { error: "Nie udało się utworzyć gospodarstwa. Spróbuj ponownie." };
  }
  redirect(`/?dom=${encodeURIComponent(id)}`);
}

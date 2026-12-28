"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { todayInWarsaw } from "@/lib/warsaw-date";
import {
  submittedTask, taskRepeatErrors, taskRepeatInput, type SubmittedTaskValues, type TaskRepeatErrors,
} from "@/modules/tasks/repeat-form";
import {
  addTask, deleteTask, setTaskStatus, skipTask, TaskAccessError, TaskAssigneeError, TaskConflictError, TaskReopenError,
  TaskRepeatEndError, updateTask,
} from "@/modules/tasks/service";
import { deleteTaskSchema, newTaskSchema, skipTaskSchema, taskStatusSchema, updateTaskSchema } from "@/modules/tasks/validation";
import { taskDateLabel } from "./_tasks/task-dates";

export type FormState = { error?: string; notice?: string };
/** A refused task form: errors of its repeat fields and, for a page without JavaScript, what was sent. */
export type TaskFormState = FormState & { repeatErrors?: TaskRepeatErrors; values?: SubmittedTaskValues };

const taskUnavailable = "To zadanie jest już niedostępne.";
const taskChanged = "Ktoś w międzyczasie ukończył to zadanie albo zmienił jego powtarzanie. Nic nie zapisano. Odśwież stronę i spróbuj ponownie.";
const repeatEndsEarly = "Koniec powtarzania nie może być przed pierwszym terminem.";
const assigneeUnavailable = "Tę osobę można przypisać tylko, gdy jest domownikiem.";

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
  const values = { scope, title: form.get("title"), plannedFor: form.get("plannedFor"), repeat: taskRepeatInput(form, todayInWarsaw()) };
  const input = newTaskSchema.safeParse(scope === "household"
    ? { ...values, householdId: form.get("householdId"), assignedUserId: form.get("assignedUserId") ?? undefined }
    : values);
  const refused = (state: TaskFormState): TaskFormState => ({ ...state, values: submittedTask(form) });

  if (!input.success) {
    const repeatErrors = taskRepeatErrors(input.error);
    return refused({
      error: repeatErrors ? "Sprawdź powtarzanie zadania." : "Wpisz nazwę i sprawdź dzień oraz widoczność zadania.", repeatErrors,
    });
  }
  try {
    await addTask(userId, input.data);
  } catch (error) {
    if (error instanceof TaskAccessError) return refused({ error: "Utracono dostęp do tego gospodarstwa." });
    if (error instanceof TaskAssigneeError) return refused({ error: assigneeUnavailable });
    if (error instanceof TaskRepeatEndError) return refused({ error: "Sprawdź powtarzanie zadania.", repeatErrors: { repeatUntil: repeatEndsEarly } });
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
    assignedUserId: form.get("assignedUserId") ?? undefined,
    repeat: taskRepeatInput(form, todayInWarsaw()),
    seenRepeat: form.get("seenRepeat") ?? undefined,
    seenDay: form.get("seenDay") ?? undefined,
    restart: form.has("repeatRestart") || undefined,
  });
  const refused = (state: TaskFormState): TaskFormState => ({ ...state, values: submittedTask(form) });
  if (!input.success) {
    const repeatErrors = taskRepeatErrors(input.error);
    return refused({
      error: repeatErrors ? "Sprawdź powtarzanie zadania." : "Wpisz nazwę i sprawdź dzień oraz przypisanie zadania.", repeatErrors,
    });
  }
  try {
    await updateTask(userId, input.data);
  } catch (error) {
    if (error instanceof TaskAccessError) return { error: taskUnavailable };
    if (error instanceof TaskAssigneeError) return refused({ error: assigneeUnavailable });
    if (error instanceof TaskConflictError) return refused({ error: taskChanged });
    if (error instanceof TaskRepeatEndError) return refused({ error: "Sprawdź powtarzanie zadania.", repeatErrors: { repeatUntil: repeatEndsEarly } });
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
    throw error;
  }
  revalidateTasks();
  return {};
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
  } catch {
    return { error: "Nie udało się utworzyć gospodarstwa. Spróbuj ponownie." };
  }
  redirect(`/?dom=${encodeURIComponent(id)}`);
}

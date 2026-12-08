"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { addTask, deleteTask, setTaskStatus, TaskAccessError, TaskAssigneeError, updateTask } from "@/modules/tasks/service";
import { deleteTaskSchema, newTaskSchema, taskStatusSchema, updateTaskSchema } from "@/modules/tasks/validation";

export type FormState = { error?: string; notice?: string };

const taskUnavailable = "To zadanie jest już niedostępne.";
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

export async function createTaskAction(_: FormState, form: FormData): Promise<FormState> {
  const { userId } = await authenticatedRequest();
  const scope = form.get("scope");
  const values = { scope, title: form.get("title"), plannedFor: form.get("plannedFor") };
  const input = newTaskSchema.safeParse(scope === "household"
    ? { ...values, householdId: form.get("householdId"), assignedUserId: form.get("assignedUserId") ?? undefined }
    : values);

  if (!input.success) return { error: "Wpisz nazwę i sprawdź dzień oraz widoczność zadania." };
  try {
    await addTask(userId, input.data);
  } catch (error) {
    if (error instanceof TaskAccessError) return { error: "Utracono dostęp do tego gospodarstwa." };
    if (error instanceof TaskAssigneeError) return { error: assigneeUnavailable };
    throw error;
  }
  revalidateTasks();
  return { notice: "Dodano zadanie." };
}

export async function updateTaskAction(_: FormState, form: FormData): Promise<FormState> {
  const { userId } = await authenticatedRequest();
  const input = updateTaskSchema.safeParse({
    id: form.get("id"),
    title: form.get("title"),
    plannedFor: form.get("plannedFor") ?? undefined,
    assignedUserId: form.get("assignedUserId") ?? undefined,
  });
  if (!input.success) return { error: "Wpisz nazwę i sprawdź dzień oraz przypisanie zadania." };
  try {
    await updateTask(userId, input.data);
  } catch (error) {
    if (error instanceof TaskAccessError) return { error: taskUnavailable };
    if (error instanceof TaskAssigneeError) return { error: assigneeUnavailable };
    throw error;
  }
  revalidateTasks();
  return { notice: "Zapisano zmiany." };
}

export async function deleteTaskAction(_: FormState, form: FormData): Promise<FormState> {
  const { userId } = await authenticatedRequest();
  const input = deleteTaskSchema.safeParse({ id: form.get("id") });
  if (!input.success) return { error: "Nieprawidłowe zadanie do usunięcia." };
  try {
    await deleteTask(userId, input.data);
  } catch (error) {
    if (error instanceof TaskAccessError) return { error: taskUnavailable };
    throw error;
  }
  revalidateTasks();
  return { notice: "Usunięto zadanie." };
}

export async function setTaskStatusAction(_: FormState, form: FormData): Promise<FormState> {
  const { userId } = await authenticatedRequest();
  const input = taskStatusSchema.safeParse({ id: form.get("id"), status: form.get("status") });
  if (!input.success) return { error: "Nieprawidłowa zmiana zadania." };
  try {
    await setTaskStatus(userId, input.data);
  } catch (error) {
    if (error instanceof TaskAccessError) return { error: taskUnavailable };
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

"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "../../lib/auth";
import {
  calendarEventFormErrors, parseCalendarEventId, parseCreateCalendarEventForm, parseUpdateCalendarEventForm,
  type CalendarEventFormState,
} from "./event-form";
import { CalendarEventAccessError, createCalendarEvent, deleteCalendarEvent, updateCalendarEvent } from "./events";

export type { CalendarEventFormState } from "./event-form";

async function currentUserId() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/logowanie");
  return session.user.id;
}

async function applyCalendarEventChange(
  operation: () => Promise<CalendarEventFormState>,
  accessError?: string,
): Promise<CalendarEventFormState> {
  try {
    const state = await operation();
    revalidatePath("/kalendarz");
    revalidatePath("/");
    return state;
  } catch (error) {
    if (error instanceof CalendarEventAccessError) return { error: accessError ?? error.message };
    throw error;
  }
}

export async function createCalendarEventAction(
  _: CalendarEventFormState, form: FormData,
): Promise<CalendarEventFormState> {
  const userId = await currentUserId();
  const input = parseCreateCalendarEventForm(form);
  if (!input.success) return calendarEventFormErrors(input.error);
  const { householdId, ...event } = input.data;
  return applyCalendarEventChange(async () => {
    const { id } = await createCalendarEvent(userId, householdId, event);
    return { eventId: id, notice: "Dodano wydarzenie." };
  }, "Utracono dostęp do tego gospodarstwa.");
}

export async function updateCalendarEventAction(
  _: CalendarEventFormState, form: FormData,
): Promise<CalendarEventFormState> {
  const userId = await currentUserId();
  const input = parseUpdateCalendarEventForm(form);
  if (!input.success) return calendarEventFormErrors(input.error);
  return applyCalendarEventChange(async () => {
    await updateCalendarEvent(userId, input.data);
    return { eventId: input.data.id, notice: "Zapisano wydarzenie." };
  });
}

export async function deleteCalendarEventAction(
  _: CalendarEventFormState, form: FormData,
): Promise<CalendarEventFormState> {
  const userId = await currentUserId();
  const id = parseCalendarEventId(form);
  if (!id.success) return calendarEventFormErrors(id.error);
  return applyCalendarEventChange(async () => {
    await deleteCalendarEvent(userId, id.data);
    return { notice: "Usunięto wydarzenie." };
  });
}

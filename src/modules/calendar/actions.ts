"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { RowLimitError } from "../../db/row-limit";
import { auth } from "../../lib/auth";
import {
  calendarEventFormErrors, dropNotice, parseCreateCalendarEventForm, savedDayHref, submittedValues, parseDeleteCalendarEventForm, parseUpdateCalendarEventForm,
  type CalendarEventFormState,
} from "./event-form";
import {
  CalendarEventAccessError, CalendarEventConflictError, CalendarEventInputError, createCalendarEvent, deleteCalendarEvent, updateCalendarEvent,
} from "./events";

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
    if (state.confirm === undefined) {
      revalidatePath("/kalendarz");
      revalidatePath("/");
    }
    return state;
  } catch (error) {
    if (error instanceof CalendarEventAccessError) return { error: accessError ?? error.message };
    if (error instanceof RowLimitError) return { error: error.message };
    if (error instanceof CalendarEventConflictError) return { error: error.message, conflict: true };
    if (error instanceof CalendarEventInputError) {
      return error.field
        ? { error: "Sprawdź dane wydarzenia.", fieldErrors: { [error.field]: error.message } }
        : { error: error.message };
    }
    throw error;
  }
}

export async function createCalendarEventAction(
  _: CalendarEventFormState, form: FormData,
): Promise<CalendarEventFormState> {
  const userId = await currentUserId();
  const input = parseCreateCalendarEventForm(form);
  if (!input.success) return keepValues(calendarEventFormErrors(input.error), form);
  const { householdId, ...event } = input.data;
  return keepValues(await applyCalendarEventChange(async () => {
    const { id } = await createCalendarEvent(userId, householdId, event);
    return { eventId: id, notice: "Dodano wydarzenie." };
  }, "Utracono dostęp do tego gospodarstwa."), form);
}

export async function updateCalendarEventAction(
  _: CalendarEventFormState, form: FormData,
): Promise<CalendarEventFormState> {
  const userId = await currentUserId();
  const input = parseUpdateCalendarEventForm(form);
  if (!input.success) return keepValues(calendarEventFormErrors(input.error), form);
  let savedDay = input.data.day;
  const state = await applyCalendarEventChange(async () => {
    const result = await updateCalendarEvent(userId, input.data);
    if (result.status === "confirm") {
      const { dropped, restored, token } = result;
      return { error: dropNotice(dropped, restored), confirm: { dropped, restored, token } };
    }
    savedDay = result.day;
    return { eventId: input.data.id, notice: "Zapisano wydarzenie." };
  });
  // A saved edit goes back to the day it was saved on, with or without JavaScript. The opened address may name an
  // occurrence that no longer exists ("To i następne", "Wszystkie"), and the form there was opened on an older revision.
  if (state.eventId && !state.error) redirect(savedDayHref(form.get("calendarBase"), savedDay));
  return keepValues(state, form);
}

/** A refused save keeps what was sent, so the form (also without JavaScript) shows it again. */
function keepValues(state: CalendarEventFormState, form: FormData): CalendarEventFormState {
  return state.error ? { ...state, values: submittedValues(form) } : state;
}

export async function deleteCalendarEventAction(
  _: CalendarEventFormState, form: FormData,
): Promise<CalendarEventFormState> {
  const userId = await currentUserId();
  const input = parseDeleteCalendarEventForm(form);
  if (!input.success) return calendarEventFormErrors(input.error);
  return applyCalendarEventChange(async () => {
    await deleteCalendarEvent(userId, input.data);
    return { notice: "Usunięto wydarzenie." };
  });
}

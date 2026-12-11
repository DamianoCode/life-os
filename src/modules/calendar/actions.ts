"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "../../lib/auth";
import {
  calendarEventFormErrors, dropNotice, parseCreateCalendarEventForm, savedDayHref, parseDeleteCalendarEventForm, parseUpdateCalendarEventForm,
  type CalendarEventFormState,
} from "./event-form";
import {
  CalendarEventAccessError, CalendarEventInputError, createCalendarEvent, deleteCalendarEvent, updateCalendarEvent,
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
    if (state.confirmDrop === undefined) {
      revalidatePath("/kalendarz");
      revalidatePath("/");
    }
    return state;
  } catch (error) {
    if (error instanceof CalendarEventAccessError) return { error: accessError ?? error.message };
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
  const state = await applyCalendarEventChange(async () => {
    const result = await updateCalendarEvent(userId, input.data);
    if (result.status === "confirm") return { error: dropNotice(result.drop), confirmDrop: result.drop };
    return {
      eventId: input.data.id,
      notice: result.dropped > 0 ? `Zapisano wydarzenie. Usunięto zmienione wydarzenia, które nie pasowały: ${result.dropped}.` : "Zapisano wydarzenie.",
    };
  });
  // "To i następne" and "Wszystkie" may leave the opened occurrence behind (a new series, a moved one), so the
  // address naming it would show "nie ma już": go to the saved day instead, with or without JavaScript.
  const replacesOccurrence = input.data.occurrence !== null && input.data.scope !== "only";
  if (replacesOccurrence && state.eventId && !state.error) redirect(savedDayHref(form.get("calendarBase"), input.data.day));
  return state;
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

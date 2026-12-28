/**
 * "Przypomnienie" of a task or an event with a time: how many minutes before it, `null` for the default. Pure, for the
 * forms too.
 *
 * The defaults differ on purpose. A task's time says when to do it, so it reminds at that time. An event's time is when
 * to be there already, so it reminds a quarter of an hour earlier.
 */
export const noReminder = -1;
export const defaultReminder = { task: 0, event: 15 } as const;
export type ReminderKind = keyof typeof defaultReminder;

export const reminderChoices = [
  { minutes: noReminder, label: "Bez przypomnienia" },
  { minutes: 0, label: "O czasie" },
  { minutes: 5, label: "5 minut wcześniej" },
  { minutes: 15, label: "15 minut wcześniej" },
  { minutes: 30, label: "30 minut wcześniej" },
  { minutes: 60, label: "Godzinę wcześniej" },
  { minutes: 120, label: "2 godziny wcześniej" },
  { minutes: 1440, label: "Dzień wcześniej" },
] as const;

export const reminderMinutes: readonly number[] = reminderChoices.map(({ minutes }) => minutes);
export const longestReminder = Math.max(...reminderMinutes);
export const reminderMessage = "Wybierz przypomnienie z listy.";

/** The minutes before that hold for the task or event, or `null` when it does not remind. */
export function reminderLead(kind: ReminderKind, saved: number | null): number | null {
  const minutes = saved ?? defaultReminder[kind];
  return minutes < 0 ? null : minutes;
}

/** The form's field: absent (an all-day event, an older page) leaves the reminder as it is. */
export function reminderField(form: FormData, name = "reminder"): number | undefined {
  const value = form.get(name);
  if (typeof value !== "string" || value === "") return undefined;
  return /^-?\d{1,5}$/.test(value) ? Number(value) : Number.NaN;
}

import { defaultReminder, reminderChoices, type ReminderKind } from "@/modules/notifications/reminder";

/** "Przypomnienie" of a task or an event with a time. The one it has now is always on the list. */
export function ReminderField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <label className="reminder-field">Przypomnienie
      <select name="reminder" value={value} onChange={(change) => onChange(change.target.value)}>
        {reminderChoices.map(({ minutes, label }) => <option key={minutes} value={minutes}>{label}</option>)}
        {!reminderChoices.some(({ minutes }) => String(minutes) === value) && <option value={value}>{value} minut wcześniej</option>}
      </select>
    </label>
  );
}

export const reminderValue = (kind: ReminderKind, saved: number | null | undefined) => String(saved ?? defaultReminder[kind]);

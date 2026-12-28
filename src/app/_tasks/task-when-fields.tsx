import { useState } from "react";
import { ReminderField } from "@/app/_notifications/reminder-field";
import { useHydrated } from "@/app/use-hydrated";

/**
 * The day and, beside it, the time: one line, so adding a task does not get longer. A time goes away with its day. The
 * reminder shows once there is a time to remind of (without JavaScript always).
 */
export function TaskWhenFields({ dayLabel, day, time, reminder, onChange }: {
  dayLabel: string; day: string; time: string;
  /** The reminder the form starts with. */
  reminder: string;
  onChange: (day: string, time: string) => void;
}) {
  const hydrated = useHydrated();
  const [chosen, setChosen] = useState(reminder);
  return (
    <>
      <div className="task-when">
        <label>{dayLabel} <span className="optional">(opcjonalnie)</span>
          <input name="plannedFor" type="date" value={day}
            onChange={(change) => onChange(change.target.value, change.target.value ? time : "")} />
        </label>
        <label>Godzina
          <input name="plannedTime" type="time" value={time} onChange={(change) => onChange(day, change.target.value)} />
        </label>
      </div>
      {(time !== "" || !hydrated) && <ReminderField value={chosen} onChange={setChosen} />}
    </>
  );
}

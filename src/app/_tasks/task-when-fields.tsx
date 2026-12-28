/** The day and, beside it, the time: one line, so adding a task does not get longer. A time goes away with its day. */
export function TaskWhenFields({ dayLabel, day, time, onChange }: {
  dayLabel: string; day: string; time: string; onChange: (day: string, time: string) => void;
}) {
  return (
    <div className="task-when">
      <label>{dayLabel} <span className="optional">(opcjonalnie)</span>
        <input name="plannedFor" type="date" value={day}
          onChange={(change) => onChange(change.target.value, change.target.value ? time : "")} />
      </label>
      <label>Godzina
        <input name="plannedTime" type="time" value={time} onChange={(change) => onChange(day, change.target.value)} />
      </label>
    </div>
  );
}

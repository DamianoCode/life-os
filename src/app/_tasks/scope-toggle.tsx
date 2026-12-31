import type { TaskScope } from "@/modules/tasks/scope";

const labels: Record<TaskScope, string> = { personal: "Prywatne", household: "Wspólne" };

/** Who will see a new entry, both answers always in view. With `onChange` the owner holds the choice, otherwise the form does. */
export function ScopeToggle({ name, scope, householdName, showLegend = false, onChange }: {
  name: string;
  /** The choice; the first one when the form holds it. */
  scope: TaskScope;
  householdName: string;
  showLegend?: boolean;
  onChange?: (scope: TaskScope) => void;
}) {
  return (
    <fieldset className="scope-field">
      <legend className={showLegend ? undefined : "sr-only"}>Widoczność <span className="optional">(wspólne: {householdName})</span></legend>
      <div className="task-scope-toggle">
        {(Object.keys(labels) as TaskScope[]).map((option) => (
          <label key={option}>
            <input type="radio" name={name} value={option}
              {...(onChange ? { checked: scope === option, onChange: () => onChange(option) } : { defaultChecked: scope === option })} />
            <span>{labels[option]}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

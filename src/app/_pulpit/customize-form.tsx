import type { PulpitLayout } from "@/modules/pulpit/cards";
import { chooseCardsAction } from "@/modules/pulpit/actions";
import { pulpitWidgetCatalog } from "./widget-catalog";

/** "Dostosuj" without JavaScript: which cards to show. New ones find their place by themselves. */
export function CustomizeForm({ layout, householdId }: { layout: PulpitLayout; householdId?: string }) {
  return (
    <noscript>
      <form action={chooseCardsAction} className="panel field-stack pulpit-choose" aria-label="Dostosuj Pulpit">
        <h2>Dostosuj Pulpit</h2>
        {householdId && <input type="hidden" name="dom" value={householdId} />}
        <div className="pulpit-choose-list">
          {[...pulpitWidgetCatalog].sort((a, b) => a.order - b.order).map(({ id, label, description }) => (
            <label key={id}>
              <input type="checkbox" name="widgets" value={id} defaultChecked={layout.some((card) => card.id === id)} />
              <span>{label}<small>{description}</small></span>
            </label>
          ))}
        </div>
        <div className="pulpit-choose-actions">
          <button className="primary">Zapisz układ</button>
          <button className="quiet" name="intent" value="default">Przywróć domyślne</button>
        </div>
      </form>
    </noscript>
  );
}

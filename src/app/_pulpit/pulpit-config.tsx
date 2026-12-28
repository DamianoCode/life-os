"use client";

import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { FormMessage } from "@/app/forms";
import { resetDashboardLayoutAction, saveDashboardLayoutAction } from "@/modules/pulpit/actions";
import { pulpitWidgetCatalog, type PulpitWidgetId } from "./widget-catalog";

type Row = { id: PulpitWidgetId; on: boolean };

/** Enabled widgets in their saved order, then the hidden ones in catalog order. */
function rowsFor(layout: readonly PulpitWidgetId[]): Row[] {
  const hidden = [...pulpitWidgetCatalog].sort((a, b) => a.order - b.order).filter(({ id }) => !layout.includes(id));
  return [...layout.map((id) => ({ id, on: true })), ...hidden.map(({ id }) => ({ id, on: false }))];
}

const infoById = new Map(pulpitWidgetCatalog.map((info) => [info.id, info]));

/**
 * "Dostosuj": which Pulpit widgets to show and in what order. A sheet like "Dodaj zadanie", built on
 * <details> and a plain form: the checkboxes are the submitted `widgets` field, so their order on the page is the
 * saved order. Without JavaScript the toggles and both buttons still work; moving rows needs JavaScript.
 */
export function PulpitConfig({ layout, hasHousehold, defaultOpen = false }: {
  /** The saved layout, in order. */
  layout: readonly PulpitWidgetId[];
  /** Without a household, budget widgets get a note that they only show with one. */
  hasHousehold: boolean;
  /** Opened from the empty Pulpit's "Dostosuj Pulpit" link (`?dostosuj=1`). */
  defaultOpen?: boolean;
}) {
  const [saveState, save, saving] = useActionState(saveDashboardLayoutAction, {});
  const [resetState, reset, resetting] = useActionState(resetDashboardLayoutAction, {});
  const [last, setLast] = useState<"save" | "reset">("save");
  const pending = saving || resetting;

  // Follow the saved layout after a save or reset (and from another device) without remounting the sheet.
  const layoutKey = layout.join(",");
  const [syncedKey, setSyncedKey] = useState(layoutKey);
  const [rows, setRows] = useState(() => rowsFor(layout));
  if (syncedKey !== layoutKey) {
    setSyncedKey(layoutKey);
    setRows(rowsFor(layout));
  }

  const [moved, setMoved] = useState<{ id: PulpitWidgetId; direction: "up" | "down"; tick: number }>();
  const [announcement, setAnnouncement] = useState("");
  const sheetRef = useRef<HTMLDetailsElement>(null);
  // Move buttons only do something with JavaScript, so they appear once it runs.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);

  // Keep focus on the moved row: on the same button, or on the other one once the row reaches an end.
  useEffect(() => {
    if (!moved) return;
    const row = sheetRef.current?.querySelector(`[data-config-row="${moved.id}"]`);
    const same = row?.querySelector<HTMLButtonElement>(`[data-move="${moved.direction}"]`);
    const other = row?.querySelector<HTMLButtonElement>(`[data-move="${moved.direction === "up" ? "down" : "up"}"]`);
    (same && !same.disabled ? same : other)?.focus();
  }, [moved]);

  function move(index: number, direction: "up" | "down") {
    const target = direction === "up" ? index - 1 : index + 1;
    if (target < 0 || target >= rows.length) return;
    const next = [...rows];
    [next[index], next[target]] = [next[target], next[index]];
    setRows(next);
    const id = rows[index].id;
    setMoved((current) => ({ id, direction, tick: (current?.tick ?? 0) + 1 }));
    setAnnouncement(`${infoById.get(id)?.label}: pozycja ${target + 1} z ${rows.length}.`);
  }

  function close() {
    if (!sheetRef.current) return;
    sheetRef.current.open = false;
    sheetRef.current.querySelector("summary")?.focus({ preventScroll: true });
  }

  return (
    <details ref={sheetRef} className="expense-entry expense-sheet pulpit-config" open={defaultOpen} onKeyDown={(event) => {
      if (event.key === "Escape" && sheetRef.current?.open) {
        event.preventDefault();
        close();
      }
    }}>
      <summary className="quiet pulpit-config-button">
        <svg className="icon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"
          fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
          <path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" />
        </svg>
        <span>Dostosuj</span>
      </summary>
      <div className="sheet-backdrop" aria-hidden="true" onClick={close} />
      <form className="form-panel field-stack pulpit-config-form" action={save} aria-label="Dostosuj Pulpit" onSubmit={(event) => {
        // With JavaScript, run the action ourselves: a form action would reset the form afterwards and the
        // checkboxes would jump back to how the page was first rendered. Without it the browser posts the form.
        event.preventDefault();
        const submitter = (event.nativeEvent as SubmitEvent).submitter;
        const data = new FormData(event.currentTarget, submitter);
        const isReset = submitter?.dataset.action === "reset";
        setLast(isReset ? "reset" : "save");
        startTransition(() => (isReset ? reset : save)(data));
      }}>
        <div className="sheet-header">
          <span className="sheet-handle" aria-hidden="true" />
          <h2>Dostosuj Pulpit</h2>
          <button type="button" className="quiet sheet-close" onClick={close}>Zamknij</button>
        </div>
        <p className="pulpit-config-intro">
          Zaznacz, co ma być na Pulpicie, i ułóż kolejność. Powitanie, pole dodawania i „Na dziś” są zawsze na miejscu.
          Ustawienie dotyczy Twojego konta we wszystkich gospodarstwach.
        </p>
        <fieldset className="pulpit-config-fieldset" disabled={pending}>
          <legend className="sr-only">Karty Pulpitu</legend>
          <ol className="pulpit-config-list">
            {rows.map(({ id, on }, index) => {
              const info = infoById.get(id);
              if (!info) return null;
              const descriptionId = `pulpit-config-${id}-description`;
              return (
                <li key={id} className="pulpit-config-row" data-config-row={id} data-on={on || undefined}>
                  <label className="pulpit-config-toggle">
                    <input type="checkbox" name="widgets" value={id} checked={on} aria-describedby={descriptionId}
                      onChange={(event) => {
                        const checked = event.currentTarget.checked;
                        setRows((current) => current.map((row) => row.id === id ? { ...row, on: checked } : row));
                      }} />
                    <span className="pulpit-config-label">{info.label}</span>
                  </label>
                  <p id={descriptionId} className="pulpit-config-description">
                    {info.description}
                    {info.requiresHousehold && !hasHousehold && <span className="pulpit-config-requires"> Pokaże się, gdy będziesz mieć gospodarstwo.</span>}
                  </p>
                  {ready && <div className="pulpit-config-move">
                    <button type="button" className="quiet" data-move="up" disabled={index === 0}
                      aria-label={`${info.label}: w górę`} onClick={() => move(index, "up")}>
                      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false" fill="none"
                        stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M6 15l6-6 6 6" /></svg>
                    </button>
                    <button type="button" className="quiet" data-move="down" disabled={index === rows.length - 1}
                      aria-label={`${info.label}: w dół`} onClick={() => move(index, "down")}>
                      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false" fill="none"
                        stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6" /></svg>
                    </button>
                  </div>}
                </li>
              );
            })}
          </ol>
        </fieldset>
        <p className="sr-only" aria-live="polite">{announcement}</p>
        <FormMessage state={last === "save" ? saveState : resetState} />
        <div className="pulpit-config-actions">
          <button className="primary" disabled={pending}>
            {saving ? "Zapisywanie…" : "Zapisz układ"}
          </button>
          <button className="quiet" formAction={reset} formNoValidate data-action="reset" disabled={pending}>
            {resetting ? "Przywracanie…" : "Przywróć domyślne"}
          </button>
        </div>
      </form>
    </details>
  );
}

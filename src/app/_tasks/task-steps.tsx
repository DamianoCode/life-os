"use client";

import { startTransition, useEffect, useOptimistic, useRef, useState, type SubmitEvent } from "react";
import type { StepFormState } from "@/app/actions";
import { FormMessage } from "@/app/forms";
import { StrokeIcon } from "@/app/icons";
import { useHydrated } from "@/app/use-hydrated";
import { taskLimits } from "@/modules/tasks/details";
import type { ChangeStep } from "@/modules/tasks/validation";
import { CheckIcon } from "./task-icons";

export type TaskStepData = { id: string; title: string; done: boolean };
export type StepForm = [StepFormState, (form: FormData) => void, boolean];

type Change = { id: string; op: ChangeStep["op"]; title?: string };

/** What the server will do with a change, shown at once. */
function changed(steps: TaskStepData[], { id, op, title }: Change): TaskStepData[] {
  if (op === "delete") return steps.filter((step) => step.id !== id);
  const next = steps.map((step) => step.id !== id ? step
    : op === "done" || op === "todo" ? { ...step, done: op === "done" } : { ...step, title: title?.trim() || step.title });
  const from = next.findIndex((step) => step.id === id);
  const to = op === "up" ? from - 1 : op === "down" ? from + 1 : from;
  if (from >= 0 && next[to]) [next[from], next[to]] = [next[to], next[from]];
  return next;
}

/**
 * The steps of an open task: ticked with one touch, added below, and renamed, moved or deleted in "Zmień podpunkty".
 * Each change is a plain form about one step, so it works without JavaScript and two people never overwrite each other.
 */
export function TaskSteps({ taskId, title, steps: saved, change: [state, action, pending], add }: {
  taskId: string; title: string; steps: TaskStepData[]; change: StepForm; add: StepForm;
}) {
  const hydrated = useHydrated();
  const [steps, show] = useOptimistic(saved, changed);
  const [announcement, setAnnouncement] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  /** Where the focus goes once the list has changed: a moved step's button or the neighbour of a deleted one. */
  const refocus = useRef<{ id: string; op: string } | null>(null);

  useEffect(() => {
    if (!refocus.current) return;
    const { id, op } = refocus.current;
    const row = rootRef.current?.querySelector(`[data-step-row="${id}"]`);
    const same = row?.querySelector<HTMLButtonElement>(`button[value="${op}"]`);
    (same && !same.disabled ? same : row?.querySelector<HTMLButtonElement>('button[name="op"]:not(:disabled, [hidden])'))?.focus();
    if (!pending) refocus.current = null;
  }, [steps, pending]);

  function submit(event: SubmitEvent<HTMLFormElement>) {
    // Not React's form action: it would reset the names being typed. Without JavaScript the browser posts the form.
    event.preventDefault();
    const data = new FormData(event.currentTarget, event.nativeEvent.submitter);
    const id = String(data.get("id"));
    if (!data.has("op")) data.set("op", "rename"); // Leaving the field sends the form without a button.
    const op = String(data.get("op")) as Change["op"];
    const index = steps.findIndex((step) => step.id === id);
    if (op === "up" || op === "down") {
      refocus.current = { id, op };
      setAnnouncement(`${steps[index]?.title}: pozycja ${index + (op === "up" ? 0 : 2)} z ${steps.length}.`);
    } else if (op === "delete") {
      const neighbour = steps[index + 1] ?? steps[index - 1];
      refocus.current = neighbour ? { id: neighbour.id, op } : null;
      if (!neighbour) rootRef.current?.querySelector("textarea")?.focus();
      setAnnouncement(`Usunięto podpunkt ${steps[index]?.title}.`);
    }
    startTransition(() => {
      show({ id, op, title: data.get("title")?.toString() });
      action(data);
    });
  }

  const doneCount = steps.filter(({ done }) => done).length;
  const ids = (step: TaskStepData) => (
    <>
      <input type="hidden" name="taskId" value={taskId} />
      <input type="hidden" name="id" value={step.id} />
    </>
  );
  return (
    <div ref={rootRef} className="task-steps" role="group" aria-busy={pending} aria-label={`Podpunkty zadania ${title}`}>
      {steps.length > 0 && (
        <>
          <p className="task-steps-heading">Podpunkty <span>{doneCount} z {steps.length}</span></p>
          <ul className="task-step-list">
            {steps.map((step) => (
              <li key={step.id}>
                <form action={action} onSubmit={submit}>
                  {ids(step)}
                  <input type="hidden" name="op" value={step.done ? "todo" : "done"} />
                  <button className="task-step" role="checkbox" aria-checked={step.done}>
                    <span className="task-step-box"><CheckIcon size={14} /></span><span>{step.title}</span>
                  </button>
                </form>
              </li>
            ))}
          </ul>
        </>
      )}
      <FormMessage state={state} />
      <AddSteps taskId={taskId} title={title} add={add} />
      {steps.length > 0 && (
        <details className="task-steps-edit">
          <summary className="quiet">
            <span className="task-steps-edit-start">Zmień podpunkty</span><span className="task-steps-edit-end">Gotowe</span>
          </summary>
          <ol>
            {steps.map((step, index) => (
              <li key={step.id} data-step-row={step.id}>
                <form action={action} onSubmit={submit} aria-label={`Podpunkt ${step.title}`}>
                  {ids(step)}
                  <input type="hidden" name="seenTitle" value={step.title} />
                  <input key={step.title} name="title" maxLength={taskLimits.stepTitle} defaultValue={step.title} autoComplete="off"
                    aria-label={`Nazwa podpunktu ${index + 1}`} enterKeyHint="done" onBlur={(event) => {
                      const field = event.currentTarget;
                      if (field.form?.contains(event.relatedTarget)) return; // An arrow sends the name along.
                      if (!field.value.trim()) field.value = step.title;
                      else if (field.value.trim() !== step.title) field.form?.requestSubmit();
                    }} />
                  {/* The form's first button, so Enter saves the name. With JavaScript leaving the field does it too. */}
                  <button className="secondary" name="op" value="rename" hidden={hydrated}>Zapisz</button>
                  <span className="task-step-buttons">
                    <button className="quiet task-icon-button" name="op" value="up" disabled={index === 0} aria-label={`${step.title}: w górę`}>
                      <StrokeIcon size={18}><path d="M6 15l6-6 6 6" /></StrokeIcon>
                    </button>
                    <button className="quiet task-icon-button" name="op" value="down" disabled={index === steps.length - 1}
                      aria-label={`${step.title}: w dół`}>
                      <StrokeIcon size={18}><path d="M6 9l6 6 6-6" /></StrokeIcon>
                    </button>
                    <button className="quiet task-icon-button task-step-delete" name="op" value="delete" aria-label={`Usuń podpunkt ${step.title}`}>
                      <StrokeIcon size={18}><path d="M6 6l12 12M18 6L6 18" /></StrokeIcon>
                    </button>
                  </span>
                </form>
              </li>
            ))}
          </ol>
        </details>
      )}
      <p className="sr-only" aria-live="polite">{announcement}</p>
    </div>
  );
}

/** One field: Enter adds a step and the next can follow straight away. Each line of a pasted list is its own step. */
function AddSteps({ taskId, title, add: [state, action, pending] }: { taskId: string; title: string; add: StepForm }) {
  const [text, setText] = useState(state.value ?? "");
  const answered = useRef(state);
  const fieldRef = useRef<HTMLTextAreaElement>(null);

  // A refused text comes back, before whatever was typed since.
  useEffect(() => {
    if (state === answered.current) return;
    answered.current = state;
    if (state.value) setText((typed) => typed ? `${state.value}\n${typed}` : state.value ?? "");
  }, [state]);

  const lines = text.split("\n").length;
  return (
    <form action={action} className="task-step-add" aria-label={`Dodaj podpunkt do zadania ${title}`} onSubmit={(event) => {
      event.preventDefault();
      // The field keeps the focus, so the phone's keyboard stays up for the next step.
      fieldRef.current?.focus();
      if (!text.trim()) return;
      const data = new FormData(event.currentTarget);
      setText("");
      startTransition(() => action(data));
    }}>
      <input type="hidden" name="taskId" value={taskId} />
      <textarea ref={fieldRef} name="steps" value={text} rows={Math.min(8, lines)} maxLength={10_000} placeholder="Dodaj podpunkt" autoComplete="off"
        aria-label="Nowy podpunkt" enterKeyHint="enter" onChange={(change) => setText(change.target.value)} onKeyDown={(event) => {
          if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
          event.preventDefault();
          event.currentTarget.form?.requestSubmit();
        }} />
      <button className="secondary" aria-busy={pending}>Dodaj</button>
      {lines > 1 && <p className="cal-hint">Każda linia to osobny podpunkt.</p>}
      <FormMessage state={state} />
    </form>
  );
}

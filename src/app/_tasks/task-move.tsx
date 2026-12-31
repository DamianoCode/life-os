"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { FormMessage } from "@/app/forms";
import { addDays } from "@/lib/iso-day";
import { decideTaskAction, type TaskDecisionsState } from "@/modules/week-review/actions";
import { connectionError, useOnlineAction } from "../_shopping/use-online-action";
import { DayTiles } from "./day-tiles";
import { ChevronIcon } from "./task-icons";
import { sayAboutTask } from "./task-notice";
import type { TaskRowData } from "./task-row";

/** The task being moved. Its row is drawn anew in the group of the new day, and focus has to follow it there. */
let moving: { id: string; day: string; byKeyboard: boolean } | null = null;

type MoveState = ReturnType<typeof useMoveTask>;

/** Kept by the row, so that a page without JavaScript comes back with the answer in an open row. */
export function useMoveTask() {
  const [state, action, pending] = useOnlineAction<TaskDecisionsState>(decideTaskAction, { results: {} },
    ({ results }) => ({ results, error: connectionError }),
    ({ error, notice }) => sayAboutTask({ text: error ?? notice ?? "", error: error !== undefined }));
  // Only an answer that came with the page itself; any other is said by `sayAboutTask`.
  const [posted] = useState({ error: state.error, notice: state.notice });
  return { action, pending, posted };
}

/** "Dziś", "Jutro", "Wybierz dzień": one tap moves the task and saves it. A repeating task moves only this once. */
export function MoveTask({ task, today, move: { action, pending, posted } }: { task: TaskRowData; today: string; move: MoveState }) {
  const ref = useRef<HTMLDivElement>(null);
  const [tapped, setTapped] = useState<string | null>(null);
  const tomorrow = addDays(today, 1);
  const current = pending && tapped ? tapped : task.plannedFor;

  useEffect(() => {
    if (moving?.id !== task.id || moving.day !== task.plannedFor) return;
    const { byKeyboard } = moving;
    moving = null;
    if (document.activeElement && document.activeElement !== document.body) return;
    // A finger or a mouse stays where it was, ready for the next task.
    ref.current?.closest("details")?.querySelector("summary")?.focus({ preventScroll: !byKeyboard });
  }, [task.id, task.plannedFor]);

  function submit(event: FormEvent<HTMLFormElement>) {
    const { submitter } = event.nativeEvent as SubmitEvent;
    const day = String(new FormData(event.currentTarget, submitter).get("day"));
    if (pending || day === task.plannedFor) return event.preventDefault();
    setTapped(day);
    moving = { id: task.id, day, byKeyboard: document.activeElement?.matches(":focus-visible") ?? false };
  }

  const fields = (
    <>
      <input type="hidden" name="op" value="move" />
      <input type="hidden" name="id" value={task.id} />
      <input type="hidden" name="title" value={task.title} />
      <input type="hidden" name="seenDay" value={task.plannedFor ?? ""} />
    </>
  );

  return (
    <div ref={ref} className="task-move" role="group" aria-label={`Przełóż zadanie ${task.title}`}>
      <span className="task-move-label" aria-hidden="true">{task.plannedFor ? "Przełóż na" : "Zaplanuj na"}</span>
      <form action={action} onSubmit={submit} className="task-move-near">
        {fields}
        <button className="secondary" name="day" value={today} aria-pressed={current === today}>Dziś</button>
        <button className="secondary" name="day" value={tomorrow} aria-pressed={current === tomorrow}>Jutro</button>
      </form>
      <details className="task-move-other">
        <summary className="secondary">Wybierz dzień<ChevronIcon /></summary>
        <div className="task-move-days">
          <form action={action} onSubmit={submit} aria-label="Najbliższe dni">
            {fields}
            <DayTiles days={Array.from({ length: 7 }, (_, index) => ({ day: addDays(today, index + 2) }))} current={current} />
          </form>
          <form action={action} onSubmit={submit} className="task-move-date">
            {fields}
            <label>Inny dzień<input type="date" name="day" min={today} required /></label>
            <button className="secondary">Przełóż</button>
          </form>
        </div>
      </details>
      {task.series && <p className="task-move-once">Przesuwa tylko ten jeden raz.</p>}
      <FormMessage state={posted} />
    </div>
  );
}

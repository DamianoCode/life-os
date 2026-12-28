export class TaskAccessError extends Error {}
export class TaskAssigneeError extends Error {}
/** The repeat ends before its first day. */
export class TaskRepeatEndError extends Error {}
/** Someone completed the occurrence or changed the repeat after the form was opened; nothing was written. */
export class TaskConflictError extends Error {}
/** A completed occurrence cannot come back: its series has gone on (`day`: the open occurrence's day, if any). */
export class TaskReopenError extends Error {
  constructor(readonly reason: "newer" | "changed", readonly day: string | null) {
    super();
  }
}
/** A time without a day. */
export class TaskTimeError extends Error {}
/** "Na zmianę" in a task that does not repeat, or with fewer than two people. */
export class TaskTurnsError extends Error {
  constructor(readonly reason: "repeat" | "people") {
    super();
  }
}
/** Someone changed the note after the form was opened; `note` is what it says now. Nothing was written. */
export class TaskNoteConflictError extends Error {
  constructor(readonly note: string | null) {
    super();
  }
}
/** The task was completed, so its steps no longer change. */
export class TaskDoneError extends Error {}
/** The step is gone. */
export class TaskStepError extends Error {}
/** Too many steps; `left` is how many still fit. */
export class TaskStepLimitError extends Error {
  constructor(readonly left: number) {
    super();
  }
}

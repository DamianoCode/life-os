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

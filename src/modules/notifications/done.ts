import { TaskAccessError, TaskConflictError } from "../tasks/errors";
import { setTaskStatus } from "../tasks/service";

/** Completes the task the notification was about; `day` is the one it was planned for then. */
export async function completeFromNotification(userId: string, taskId: string, day: string | null): Promise<"done" | "changed" | "gone"> {
  try {
    await setTaskStatus(userId, { id: taskId, status: "DONE", seenDay: day });
    return "done";
  } catch (error) {
    if (error instanceof TaskConflictError) return "changed";
    if (error instanceof TaskAccessError) return "gone";
    throw error;
  }
}

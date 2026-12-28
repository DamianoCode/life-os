import Link from "next/link";
import { todayInWarsaw } from "@/lib/warsaw-date";
import { agendaTasks } from "@/modules/tasks/grouping";
import { getOpenTaskSnapshot } from "@/modules/tasks/snapshot";
import { taskCount } from "./task-dates";
import { TaskRows } from "./task-groups";

/**
 * What needs doing now: overdue tasks, then today's, private and (with a household) shared ones.
 * Loads its own data, so any page (e.g. Pulpit) can drop it in.
 */
export async function TaskAgenda({ userId, household, limit = 6 }: {
  userId: string;
  household?: { id: string; name: string };
  limit?: number;
}) {
  const today = todayInWarsaw();
  const { rows, people } = await getOpenTaskSnapshot(userId, household?.id);
  const all = agendaTasks(rows, today);
  const shown = all.slice(0, Math.max(0, limit));
  const href = household ? `/zadania?dom=${encodeURIComponent(household.id)}` : "/zadania";

  return (
    <section className="panel task-agenda" aria-labelledby="task-agenda-heading">
      <div className="panel-heading">
        <h2 id="task-agenda-heading">Na dziś</h2>
        <Link className="panel-more" href={href}>Wszystkie zadania ›</Link>
      </div>
      {shown.length === 0
        ? <p className="task-empty">Nic zaległego ani zaplanowanego na dziś.</p>
        : <TaskRows rows={shown} today={today} people={people} markShared={Boolean(household)} />}
      {all.length > shown.length && (
        <p className="task-agenda-more"><Link href={href}>Jeszcze {taskCount(all.length - shown.length)}</Link></p>
      )}
    </section>
  );
}

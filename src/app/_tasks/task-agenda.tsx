import Link from "next/link";
import { todayInWarsaw } from "@/lib/warsaw-date";
import { agendaTasks } from "@/modules/tasks/grouping";
import { getOpenTaskSnapshot } from "@/modules/tasks/snapshot";
import { cardHeading } from "@/modules/pulpit/fit";
import { FitRows } from "../_pulpit/fit-rows";
import { taskFitRow } from "./task-fit";
import { TaskRows } from "./task-groups";

/** More than the tallest card holds. */
const sent = 16;

/**
 * The Pulpit's "Na dziś": what needs doing now. Overdue tasks, then today's, private and (with a household) shared ones,
 * as many as the card has room for.
 */
export async function TaskAgenda({ userId, household }: { userId: string; household?: { id: string; name: string } }) {
  const today = todayInWarsaw();
  const { rows, people } = await getOpenTaskSnapshot(userId, household?.id);
  const all = agendaTasks(rows, today);
  const shown = all.slice(0, sent);
  const href = household ? `/zadania?dom=${encodeURIComponent(household.id)}` : "/zadania";

  return (
    <section className="panel side-card task-agenda" aria-labelledby="task-agenda-heading">
      <div className="panel-heading">
        <h2 id="task-agenda-heading">Na dziś</h2>
        <Link className="panel-more" href={href}>Wszystkie zadania ›</Link>
      </div>
      {shown.length === 0
        ? <p className="task-empty">Nic zaległego ani zaplanowanego na dziś.</p>
        : (
          <FitRows rows={shown.map((task) => taskFitRow(task))} total={all.length} chrome={cardHeading("Na dziś", "Wszystkie zadania ›", -.25)} phone={6} moreHref={href}>
            <TaskRows rows={shown} today={today} people={people} markShared={Boolean(household)} fitFrom={0} />
          </FitRows>
        )}
    </section>
  );
}

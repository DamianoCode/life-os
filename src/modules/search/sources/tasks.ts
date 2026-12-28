import { sql } from "drizzle-orm";
import { taskDateLabel } from "../../../app/_tasks/task-dates";
import { mark, snippet } from "../query";
import type { SearchSource } from "../source";
import { matches, matchesAny, rankOf, together } from "../sql";

type Row = {
  id: string; title: string; note: string | null; steps: string | null; household_id: string | null; planned_for: string | null; planned_time: string | null;
  done_on: string | null; assignee: string | null; repeats: boolean; rank: number; total: number;
};

/** Title, note and steps, done tasks too. Of a repeating task only its open occurrence, or the last one done. */
export const taskSource: SearchSource = {
  kind: "task",
  householdOnly: false,
  async find({ tx, userId, householdId, query, titlesOnly, limit, today }) {
    const steps = titlesOnly ? sql`select null::uuid as task_id, null::text as text where false`
      : sql`select task_id, string_agg(title, E'\\n' order by position) as text from visible_steps where ${matchesAny(query, sql`title`)} group by task_id`;
    const text = titlesOnly ? sql`t.title` : together(sql`t.title`, sql`t.note`, sql`s.text`);
    const { rows } = await tx.execute<Row>(sql`
      with visible_steps as materialized (select task_id, position, title from public.task_steps),
      steps as materialized (${steps}),
      found as (
        select t.id, t.title, t.note, s.text as steps, t.status, t.planned_for, t.planned_time, t.completed_at, t.series_id, l.household_id,
          coalesce(t.completed_at, t.created_at) as moment, ${rankOf(query, sql`t.title`)} as rank,
          row_number() over (partition by coalesce(t.series_id, t.id) order by t.status = 'DONE', t.completed_at desc) as nth
        from public.tasks t join public.task_lists l on l.id = t.task_list_id left join steps s on s.task_id = t.id
        where (l.owner_user_id = ${userId}${householdId ? sql` or l.household_id = ${householdId}` : sql``}) and ${matches(query, text)}
      ),
      shown as (select *, count(*) over ()::int as total from found where nth = 1 order by rank, status = 'DONE', moment desc, id limit ${limit})
      select shown.id, title, note, steps, household_id, planned_for::text, to_char(planned_time, 'HH24:MI') as planned_time,
        to_char(completed_at at time zone 'Europe/Warsaw', 'YYYY-MM-DD') as done_on, assignee.name as assignee, series_id is not null as repeats, rank, total
      from shown left join lateral public.read_task_assignee(shown.id) as assignee on true
      order by rank, status = 'DONE', moment desc, shown.id
    `);
    return {
      total: rows[0]?.total ?? 0,
      hits: rows.map((row) => {
        const day = row.planned_for && taskDateLabel(row.planned_for, today);
        return {
          rank: row.rank, id: row.id, title: mark(query, row.title), snippet: snippet(query, row.title, [row.note, row.steps]),
          details: [
            ...(row.done_on ? [] : [[day, row.planned_time].filter(Boolean).join(", ") || "bez dnia"]),
            ...(row.repeats ? ["powtarza się"] : []), ...(row.assignee ? [row.assignee] : []),
          ],
          done: row.done_on ? `zrobione ${taskDateLabel(row.done_on, today)}` : undefined,
          scope: row.household_id ? "shared" : "private",
          href: `/zadania?${new URLSearchParams({ ...(householdId ? { dom: householdId } : {}), zadanie: row.id })}`,
        };
      }),
    };
  },
};

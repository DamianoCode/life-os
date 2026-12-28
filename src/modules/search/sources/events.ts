import { sql } from "drizzle-orm";
import { repeatSummary } from "../../../app/_calendar/repeat-text";
import { taskDateLabel } from "../../../app/_tasks/task-dates";
import { findNearestOccurrences } from "../../calendar/events";
import { mark, score, snippet } from "../query";
import type { SearchSource } from "../source";
import { matches, matchesAny, rankOf, together } from "../sql";

/** Title, place and note, also of occurrences changed on their own. A series is one result, with its nearest day. */
export const eventSource: SearchSource = {
  kind: "event",
  householdOnly: false,
  async find({ tx, userId, householdId, query, titlesOnly, limit, today }) {
    const text = (alias: "e" | "x") => {
      const title = sql.raw(`${alias}.title`);
      return titlesOnly ? title : together(title, sql.raw(`${alias}.location`), sql.raw(`${alias}.note`));
    };
    // Nearest first, what is still to come before the past; a live series is as near as can be.
    const order = sql`rank, not upcoming, distance, id`;
    const { rows } = await tx.execute<{ id: string; private: boolean; rank: number; total: number }>(sql`
      with changed as materialized (select event_id, title, location, note from public.calendar_event_exceptions where not cancelled),
      changes as materialized (
        select event_id, string_agg(${text("x")}, E'\\n') as text from changed x where ${matchesAny(query, text("x"))} group by event_id
      ),
      found as (
        select e.id, e.visibility = 'private' as private, ${rankOf(query, sql`e.title`)} as rank,
          coalesce(e.repeat_end_day, e.day) >= ${today}::date as upcoming,
          case when e.repeat_end_day >= ${today}::date and e.day <= ${today}::date then 0 else abs(e.day - ${today}::date) end as distance
        from public.calendar_events e left join changes c on c.event_id = e.id
        where ((e.visibility = 'private' and e.owner_user_id = ${userId})
          ${householdId ? sql`or (e.visibility = 'shared' and e.household_id = ${householdId})` : sql``}) and ${matches(query, together(text("e"), sql`c.text`))}
      )
      select id, private, rank, count(*) over ()::int as total from found order by ${order} limit ${limit}
    `);
    const nearest = await findNearestOccurrences(tx, rows.map(({ id }) => id), today,
      ({ title, location, note }) => score(query, title, titlesOnly ? [] : [location, note]) !== null);
    return {
      total: rows[0]?.total ?? 0,
      hits: rows.flatMap((row) => {
        const event = nearest.get(row.id);
        // Every occurrence was deleted, or the words are spread over different ones: nothing to lead to.
        if (!event) return [];
        const repeats = event.rule && repeatSummary(event.seriesDay, event.rule);
        return [{
          rank: row.rank, id: row.id, title: mark(query, event.title), snippet: snippet(query, event.title, [event.location, event.note]),
          details: [
            `${taskDateLabel(event.day, today)}${event.startTime ? `, ${event.startTime}` : ""}`,
            ...(repeats ? [repeats.charAt(0).toLowerCase() + repeats.slice(1)] : []),
          ],
          scope: row.private ? "private" as const : "shared" as const,
          href: `/kalendarz?${new URLSearchParams({
            ...(householdId ? { dom: householdId } : {}), panel: event.day, wydarzenie: row.id, ...(event.rule ? { wystapienie: event.occurrence } : {}),
          })}`,
        }];
      }),
    };
  },
};

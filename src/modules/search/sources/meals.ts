import { sql } from "drizzle-orm";
import { slotLabels } from "../../../app/_meal-plan/plan-text";
import { taskDateLabel } from "../../../app/_tasks/task-dates";
import type { MealSlot } from "../../meal-plan/vocabulary";
import { weekOf } from "../../meal-plan/week";
import { mark, snippet } from "../query";
import type { SearchSource } from "../source";
import { matches, rankOf, together } from "../sql";
import { foundHref } from "../types";

type Row = { id: string; title: string; note: string | null; day: string; slot: MealSlot; rank: number; total: number };

/** Planned dishes, by the recipe's present title, and their notes. Nearest day first, what is still to come before the past. */
export const mealSource: SearchSource = {
  kind: "meal",
  householdOnly: true,
  async find({ tx, householdId, query, titlesOnly, limit, today }) {
    const title = sql`coalesce(r.title, m.title)`;
    const { rows } = await tx.execute<Row>(sql`
      select m.id, ${title} as title, m.note, m.day::text as day, m.slot, ${rankOf(query, title)} as rank, count(*) over ()::int as total
      from public.meal_plan_entries m left join public.recipes r on r.id = m.recipe_id and r.household_id = ${householdId}
      where m.household_id = ${householdId} and ${matches(query, titlesOnly ? title : together(title, sql`m.note`))}
      order by rank, m.day < ${today}::date, abs(m.day - ${today}::date), m.position, m.id limit ${limit}
    `);
    return {
      total: rows[0]?.total ?? 0,
      hits: rows.map((row) => ({
        rank: row.rank, id: row.id, title: mark(query, row.title), snippet: snippet(query, row.title, [row.note]),
        details: [taskDateLabel(row.day, today), slotLabels[row.slot].toLowerCase()],
        href: foundHref("/jadlospis", { dom: householdId!, tydzien: weekOf(row.day) }, `plan-entry-menu-${row.id}`),
      })),
    };
  },
};

import { sql } from "drizzle-orm";
import { prepTimeLabel, servingsLabel } from "../../../app/_recipes/recipe-text";
import { mark, snippet } from "../query";
import type { SearchSource } from "../source";
import { matches, matchesAny, rankOf, together } from "../sql";

type Row = { id: string; title: string; servings: number; prep_minutes: number | null; ingredients: string | null; rank: number; total: number };

/** Title and ingredients. */
export const recipeSource: SearchSource = {
  kind: "recipe",
  householdOnly: true,
  async find({ tx, householdId, query, titlesOnly, limit }) {
    const ingredients = titlesOnly ? sql`select null::uuid as recipe_id, null::text as text where false`
      : sql`select recipe_id, string_agg(name, E'\\n' order by position) as text from visible_ingredients where ${matchesAny(query, sql`name`)} group by recipe_id`;
    const { rows } = await tx.execute<Row>(sql`
      with visible_ingredients as materialized (select recipe_id, position, name from public.recipe_ingredients),
      ingredients as materialized (${ingredients})
      select r.id, r.title, r.servings, r.prep_minutes, i.text as ingredients, ${rankOf(query, sql`r.title`)} as rank, count(*) over ()::int as total
      from public.recipes r left join ingredients i on i.recipe_id = r.id
      where r.household_id = ${householdId} and ${matches(query, together(sql`r.title`, sql`i.text`))}
      order by rank, r.created_at desc, r.id limit ${limit}
    `);
    return {
      total: rows[0]?.total ?? 0,
      hits: rows.map((row) => ({
        rank: row.rank, id: row.id, title: mark(query, row.title), snippet: snippet(query, row.title, [row.ingredients]),
        details: [servingsLabel(row.servings), ...(row.prep_minutes ? [prepTimeLabel(row.prep_minutes)] : [])],
        href: `/przepisy/${row.id}`,
      })),
    };
  },
};

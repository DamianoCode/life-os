import { and, asc, between, eq, gt, sql } from "drizzle-orm";
import { asUser } from "../../../db/database";
import { recipes } from "../../../db/kitchen-schema";
import { mealPlanEntries } from "../../../db/meal-plan-schema";
import { pantryItems } from "../../../db/pantry-schema";
import { addDays } from "../../../lib/iso-day";
import { listEventNotices } from "../../calendar/events";
import { mealSlots } from "../../meal-plan/vocabulary";
import { listDueTasks } from "../../tasks/notices";
import { listMyBills } from "./bills";
import { digestMessage, digestWindow, type DigestContent } from "./digest-text";
import type { NoticeSource } from "./source";
import { clock } from "./when";

/** Products expiring today and in the next days, as many as "Zapasy" marks as urgent. */
const expiryDays = 3;

/** Everything of the person's day, from all their households (RLS). */
export async function readDigest(userId: string, today: string): Promise<DigestContent> {
  const [tasks, events, bills, kitchen] = await Promise.all([
    listDueTasks(userId, today),
    listEventNotices(userId, today, today),
    listMyBills(userId, today, today),
    asUser(userId, async (tx) => ({
      meals: await tx.select({ title: sql<string>`coalesce(${recipes.title}, ${mealPlanEntries.title})` }).from(mealPlanEntries)
        .leftJoin(recipes, eq(mealPlanEntries.recipeId, recipes.id)).where(eq(mealPlanEntries.day, today))
        .orderBy(sql`array_position(array[${sql.join(mealSlots.map((slot) => sql`${slot}`), sql`, `)}]::text[], ${mealPlanEntries.slot})`, asc(mealPlanEntries.position)),
      expiring: await tx.selectDistinct({ name: pantryItems.name, day: sql<string>`${pantryItems.expiresOn}::text` }).from(pantryItems)
        .where(and(between(pantryItems.expiresOn, today, addDays(today, expiryDays)), gt(pantryItems.quantity, 0)))
        .orderBy(sql`2`, asc(pantryItems.name)),
    }), { accessMode: "read only" }),
  ]);
  const withTime = (task: (typeof tasks)[number]) => task.plannedTime ? `${clock(task.plannedTime)} ${task.title}` : task.title;
  return {
    today,
    tasks: tasks.filter(({ plannedFor }) => plannedFor === today).map(withTime),
    overdue: tasks.filter(({ plannedFor }) => plannedFor !== today).map(({ title }) => title),
    events: events.map(({ title, startTime }) => ({ title, time: startTime }))
      .sort((a, b) => (a.time ?? "").localeCompare(b.time ?? "") || a.title.localeCompare(b.title, "pl")),
    bills: bills.map(({ name, dueOn }) => ({ name, overdue: dueOn < today })),
    meals: kitchen.meals.map(({ title }) => title),
    expiring: kitchen.expiring,
  };
}

/** "Poranny skrót", once a day. */
export const dailyDigest: NoticeSource = {
  kind: "digest",
  timed: false,
  async find({ userId, now, settings }) {
    const digest = digestWindow(now, settings);
    return digest === null ? [] : [{
      key: `digest:${digest.today}`, due: digest.due, expires: digest.expires,
      message: async () => digestMessage(await readDigest(userId, digest.today)),
    }];
  },
};

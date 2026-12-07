import { eq, sql } from "drizzle-orm";
import { resolveWidgets, type PulpitWidgetId } from "../../app/_pulpit/widget-catalog";
import { dashboardLayouts } from "../../db/dashboard-schema";
import { asUser } from "../../db/database";
import { dashboardLayoutSchema } from "./validation";

export async function getDashboardLayout(userId: string): Promise<PulpitWidgetId[]> {
  return asUser(userId, async (tx) => {
    const [layout] = await tx.select({ widgets: dashboardLayouts.widgets }).from(dashboardLayouts)
      .where(eq(dashboardLayouts.userId, userId));
    return resolveWidgets(layout?.widgets);
  });
}

export async function saveDashboardLayout(userId: string, widgetIds: PulpitWidgetId[]): Promise<void> {
  const widgets = dashboardLayoutSchema.parse(widgetIds);
  await asUser(userId, (tx) => tx.insert(dashboardLayouts).values({ userId, widgets })
    .onConflictDoUpdate({
      target: dashboardLayouts.userId,
      set: { widgets, updatedAt: sql`now()` },
    }));
}

export async function resetDashboardLayout(userId: string): Promise<void> {
  await asUser(userId, (tx) => tx.delete(dashboardLayouts).where(eq(dashboardLayouts.userId, userId)));
}

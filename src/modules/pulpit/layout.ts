import { eq, sql } from "drizzle-orm";
import { dashboardLayouts } from "../../db/dashboard-schema";
import { asUser } from "../../db/database";
import { defaultLayout, resolveLayout, sameLayout, type PulpitLayout } from "./cards";
import { settle } from "./grid";
import { dashboardLayoutSchema } from "./validation";

export async function getDashboardLayout(userId: string): Promise<PulpitLayout> {
  return asUser(userId, async (tx) => {
    const [layout] = await tx.select({ widgets: dashboardLayouts.widgets }).from(dashboardLayouts)
      .where(eq(dashboardLayouts.userId, userId));
    return resolveLayout(layout?.widgets);
  });
}

/** The default layout leaves no row, so the account also gets what a later version adds to the defaults. */
export async function saveDashboardLayout(userId: string, layout: PulpitLayout): Promise<void> {
  const widgets = settle(dashboardLayoutSchema.parse(layout));
  if (sameLayout(widgets, defaultLayout())) return resetDashboardLayout(userId);
  await asUser(userId, (tx) => tx.insert(dashboardLayouts).values({ userId, widgets })
    .onConflictDoUpdate({
      target: dashboardLayouts.userId,
      set: { widgets, updatedAt: sql`now()` },
    }));
}

export async function resetDashboardLayout(userId: string): Promise<void> {
  await asUser(userId, (tx) => tx.delete(dashboardLayouts).where(eq(dashboardLayouts.userId, userId)));
}

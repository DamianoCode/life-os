import "dotenv/config";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { defaultWidgetIds } from "../../src/app/_pulpit/widget-catalog";
import { appPool } from "../../src/db/database";
import { auth, authDb } from "../../src/lib/auth";
import { getDashboardLayout, resetDashboardLayout, saveDashboardLayout } from "../../src/modules/pulpit/layout";

async function createUser(name: string) {
  const { user } = await auth.api.signUpEmail({
    body: { name, email: `${randomUUID()}@example.test`, password: randomUUID() },
  });
  return user.id;
}

async function queryAsUser(userId: string, query: string, params: unknown[]) {
  const client = await appPool.connect();
  try {
    await client.query("begin");
    await client.query("select set_config('life_os.user_id', $1, true)", [userId]);
    const result = await client.query(query, params);
    await client.query("commit");
    return result;
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}

describe("Pulpit dashboard layout", () => {
  let userA: string;
  let userB: string;

  beforeAll(async () => {
    [userA, userB] = await Promise.all([createUser("Iga testowa"), createUser("Olek testowy")]);
  });

  beforeEach(async () => {
    await Promise.all([resetDashboardLayout(userA), resetDashboardLayout(userB)]);
  });

  afterAll(async () => {
    await Promise.all([appPool.end(), authDb.$client.end()]);
  });

  it("uses the default layout when the account has no saved row", async () => {
    await expect(getDashboardLayout(userA)).resolves.toEqual(defaultWidgetIds);
    await expect(queryAsUser(userA, "select user_id from dashboard_layouts where user_id = $1", [userA]))
      .resolves.toMatchObject({ rows: [] });
  });

  it("keeps order on reload and replaces a previous layout with the latest save", async () => {
    await saveDashboardLayout(userA, ["trend", "month"]);
    await expect(getDashboardLayout(userA)).resolves.toEqual(["trend", "month"]);
    await saveDashboardLayout(userA, ["month", "trend", "upcoming-tasks"]);
    await expect(getDashboardLayout(userA)).resolves.toEqual(["month", "trend", "upcoming-tasks"]);
  });

  it("keeps an empty layout until reset removes the saved row", async () => {
    await saveDashboardLayout(userA, []);
    await expect(getDashboardLayout(userA)).resolves.toEqual([]);
    await expect(queryAsUser(userA, "select widgets from dashboard_layouts where user_id = $1", [userA]))
      .resolves.toMatchObject({ rows: [{ widgets: [] }] });
    await resetDashboardLayout(userA);
    await expect(getDashboardLayout(userA)).resolves.toEqual(defaultWidgetIds);
    await expect(queryAsUser(userA, "select user_id from dashboard_layouts where user_id = $1", [userA]))
      .resolves.toMatchObject({ rows: [] });
  });

  it("isolates two accounts in the service and in direct life_app queries", async () => {
    await saveDashboardLayout(userB, ["trend", "plan-balance"]);
    await expect(getDashboardLayout(userA)).resolves.toEqual(defaultWidgetIds);
    await saveDashboardLayout(userA, ["goals"]);
    await expect(getDashboardLayout(userA)).resolves.toEqual(["goals"]);
    await resetDashboardLayout(userA);
    await expect(getDashboardLayout(userB)).resolves.toEqual(["trend", "plan-balance"]);

    await expect(queryAsUser(userA, "select widgets from dashboard_layouts where user_id = $1", [userB]))
      .resolves.toMatchObject({ rows: [] });
    await expect(queryAsUser(userA, "update dashboard_layouts set widgets = '[]' where user_id = $1", [userB]))
      .resolves.toMatchObject({ rowCount: 0 });
    await expect(queryAsUser(userA, "delete from dashboard_layouts where user_id = $1", [userB]))
      .resolves.toMatchObject({ rowCount: 0 });
    await expect(queryAsUser(userA, "insert into dashboard_layouts (user_id, widgets) values ($1, '[]')", [userB]))
      .rejects.toMatchObject({ code: "42501" });
    await expect(appPool.query("select widgets from dashboard_layouts where user_id = $1", [userB]))
      .resolves.toMatchObject({ rows: [] });
    await expect(getDashboardLayout(userB)).resolves.toEqual(["trend", "plan-balance"]);
  });

  it("filters stale values in the owner's saved array against the current catalog", async () => {
    await queryAsUser(userA, "insert into dashboard_layouts (user_id, widgets) values ($1, $2::jsonb)", [
      userA, JSON.stringify(["trend", { legacy: true }, null, 2, "removed-widget", "trend", "pool"]),
    ]);
    await expect(getDashboardLayout(userA)).resolves.toEqual(["trend", "pool"]);
    await queryAsUser(userA, "update dashboard_layouts set widgets = $2::jsonb where user_id = $1", [
      userA, JSON.stringify(["removed-widget"]),
    ]);
    await expect(getDashboardLayout(userA)).resolves.toEqual(defaultWidgetIds);
  });

  it("rejects non-arrays and oversized arrays in PostgreSQL", async () => {
    for (const widgets of [{ id: "month" }, Array.from({ length: 33 }, () => "month")]) {
      await expect(queryAsUser(
        userA, "insert into dashboard_layouts (user_id, widgets) values ($1, $2::jsonb)", [userA, JSON.stringify(widgets)],
      )).rejects.toMatchObject({ code: "23514", constraint: "dashboard_layout_widgets_array" });
    }
  });
});

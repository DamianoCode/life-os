import "dotenv/config";
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { session } from "../../src/db/auth-schema";
import { appPool, asUser } from "../../src/db/database";
import { tasks } from "../../src/db/task-schema";
import { authDb } from "../../src/lib/auth";
import { person } from "../fixtures/full-home";

afterAll(async () => { await Promise.all([appPool.end(), authDb.$client.end()]); });

describe("a failed query", () => {
  const everything = (error: Error) => [error.message, error.stack, JSON.stringify(error), JSON.stringify(error.cause), String((error.cause as { detail?: string })?.detail)].join("\n");

  it("leaves its values out of the error, for both of the application's databases", async () => {
    const someone = await person("Prywatna");
    const refused = [
      asUser(someone.id, (tx) => tx.insert(tasks).values({ taskListId: randomUUID(), title: "TAJNE", note: "TAJNE", createdByUserId: someone.id })),
      authDb.insert(session).values({ id: "TAJNE", token: "TAJNE", userId: "TAJNE", expiresAt: new Date(), createdAt: new Date(), updatedAt: new Date() }),
    ];
    for (const [query, code] of [[refused[0], "42501"], [refused[1], "23503"]] as const) {
      const error = await query.then(() => { throw new Error("The query was not refused"); }, (reason: Error) => reason);
      expect(error.message).toContain("Failed query: insert into");
      expect(error.cause).toMatchObject({ code });
      expect(everything(error)).not.toContain("TAJNE");
    }
  });

  it("on an idle connection is not an uncaught error", () => {
    for (const pool of [appPool, authDb.$client]) expect(pool.listenerCount("error")).toBeGreaterThan(0);
  });
});

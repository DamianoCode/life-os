import "dotenv/config";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { appPool } from "../../src/db/database";
import { authDb } from "../../src/lib/auth";
import { applicationTables, fullHome, household, month, person, queryAs, today, type FullHome, type Person } from "../fixtures/full-home";

/*
 * What PostgreSQL itself refuses, whatever the application's code asks for: every table and function the application's
 * role can use, tried by people who do not belong to the household. The lists come from the database, so a new table or
 * function without a rule (or without a row in tests/fixtures/full-home.ts) fails here.
 */

type Table = Awaited<ReturnType<typeof applicationTables>>[number];
type Row = Record<string, unknown>;

let full: FullHome;
let tables: Table[];
/** Who must not get in: another household's owner, someone without any, a former member, nobody at all. */
let strangers: [string, string | null][];
let stranger: Person;

beforeAll(async () => {
  const [other, homeless, former] = await Promise.all([person("Obcy"), person("Bez domu"), person("Były")]);
  await household(other, "Obcy dom");
  [full, tables] = await Promise.all([fullHome(former), applicationTables()]);
  stranger = other;
  strangers = [["obcy", other.id], ["bez gospodarstwa", homeless.id], ["były domownik", former.id], ["nikt", null]];
}, 60_000);
afterAll(async () => { await Promise.all([appPool.end(), authDb.$client.end()]); });

const quoted = (name: string) => `"${name}"`;
const rowsOf = async (userId: string | null, table: string) =>
  (await queryAs<{ row: Row }>(userId, `select to_jsonb(t) as row from ${quoted(table)} t`)).rows.map(({ row }) => row);
/** SQLSTATE of the refusal, or how many rows it changed. */
const attempt = (userId: string | null, query: string, params: unknown[] = []) =>
  queryAs(userId, query, params).then(({ rowCount }) => rowCount, (error: { code?: string }) => error.code);

const denied = "42501";
const noTable = ["account", "invitation", "journal_entries", "journal_lines", "ledger_accounts", "member", "organization", "savings_goal_events",
  "savings_goal_plans", "savings_goals", "session", "user", "verification"];

describe("tables", { timeout: 30_000 }, () => {
  it("have row security enabled and forced, or are out of the application's reach", async () => {
    const { rows } = await queryAs<{ name: string; protected: boolean }>(null, `
      select relname as name, relrowsecurity and relforcerowsecurity as protected from pg_class
      where relnamespace = 'public'::regnamespace and relkind in ('r', 'p', 'v', 'm')`);
    const reachable = new Set(tables.map(({ name }) => name));
    expect(rows.filter((table) => reachable.has(table.name) && !table.protected).map(({ name }) => name)).toEqual([]);
    expect(rows.map(({ name }) => name).filter((name) => !reachable.has(name)).sort()).toEqual(noTable);
  });

  it("show a member something in each of them, and the others nothing of it", async () => {
    for (const { name, readable } of tables) {
      expect(readable, name).toBe(true);
      const own = await rowsOf(full.owner.id, name);
      expect(own.length, `${name}: add a row to tests/fixtures/full-home.ts`).toBeGreaterThan(0);
      const seen = new Set(own.map((row) => JSON.stringify(row)));
      for (const [who, id] of strangers) {
        expect((await rowsOf(id, name)).filter((row) => seen.has(JSON.stringify(row))), `${who} reads ${name}`).toEqual([]);
      }
    }
  });

  it("let nobody else change or delete a row", async () => {
    for (const { name, deletable, updatable } of tables) {
      // Every row they could touch, against the ones that are their own.
      for (const [who, id] of strangers) {
        const own = id === null ? 0 : (await rowsOf(id, name)).length;
        if (deletable) expect(await attempt(id, `delete from ${quoted(name)}`), `${who} deletes ${name}`).toBeLessThanOrEqual(own);
        for (const column of updatable) {
          const changed = await attempt(id, `update ${quoted(name)} set ${quoted(column)} = ${quoted(column)}`);
          if (changed !== denied) expect(changed, `${who} updates ${name}.${column}`).toBeLessThanOrEqual(own);
        }
      }
    }
  });

  it("refuse a stranger's new row in the household or in its things, under the member's name and under their own", async () => {
    /** Rows that name nobody else after the change of author: the stranger's own data. */
    const aboutOneself = (row: Row) => !Object.values(row).some((value) => typeof value === "string" && theirs.has(value));
    const theirs = new Set<string>([full.home, full.owner.id, full.partner.id, ...await allIds()]);
    for (const { name, insertable } of tables.filter((table) => table.insertable.length > 0)) {
      for (const row of await rowsOf(full.owner.id, name)) {
        for (const [who, id] of strangers) {
          for (const author of [full.owner.id, id]) {
            const copy = Object.fromEntries(insertable.map((column) => [column, row[column] === full.owner.id ? author : row[column]]));
            if (author === id && aboutOneself({ ...copy, id: null })) continue;
            const columns = insertable.map(quoted).join(", ");
            // The trigger on people taking turns refuses before the policy is asked, with its own code.
            const refusals = name === "task_series_people" ? [denied, "23514"] : [denied];
            expect(await attempt(id, `insert into ${quoted(name)} (${columns}) select ${columns} from jsonb_populate_record(null::${quoted(name)}, $1)`, [copy]),
              `${who} inserts into ${name} as ${author === id ? "themselves" : "the member"}`).toBeOneOf(refusals);
          }
        }
      }
    }
  });

  it("do not let a row move to another household or owner", () => {
    /** Columns that say where a row belongs or point at another row, and may be changed: each checked below or by its key. */
    const known: Record<string, string> = {
      "cooked_meals.undone_by_user_id": "policy: only oneself",
      "price_product_names.product_id": "foreign key with the household",
      "push_subscriptions.session_id": "used only when the session is the same person's (push_recipients)",
      "recurring_bills.payer_user_id": "shown by name from the household's own members only",
      "shopping_list_changes.item_id": "read back only together with the household's list",
      "shopping_list_items.expense_id": "foreign key with the household",
      "tasks.assigned_user_id": "trigger check_task_assignee",
      "tasks.series_id": "foreign key with the list",
      "week_review_steps.user_id": "policy: only oneself",
      "week_reviews.finished_by_user_id": "policy: only oneself",
    };
    const references = tables.flatMap(({ name, updatable }) => updatable.filter((column) => /_id$/.test(column)).map((column) => `${name}.${column}`));
    expect(references.sort()).toEqual(Object.keys(known));
  });
});

async function allIds() {
  const ids: string[] = [];
  for (const { name, insertable } of tables) {
    if (insertable.includes("id")) for (const row of await rowsOf(full.owner.id, name)) ids.push(String(row.id));
  }
  return ids;
}

describe("functions", { timeout: 30_000 }, () => {
  type Routine = { name: string; definer: boolean; path: string[] | null; args: string[]; trigger: boolean; app: boolean; auth: boolean; everyone: boolean };
  const routines = async () => (await queryAs<Routine>(null, `
    select p.proname as name, p.prosecdef as definer, p.proconfig as path, coalesce(p.proargnames[1:p.pronargs], '{}') as args, p.prorettype = 'trigger'::regtype as trigger,
      has_function_privilege('life_app', p.oid, 'execute') as app, has_function_privilege('life_auth', p.oid, 'execute') as auth,
      exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) where grantee = 0) as everyone
    from pg_proc p where p.pronamespace = 'public'::regnamespace order by p.proname, p.pronargs`)).rows;

  it("that run with the owner's rights have a fixed search path and belong to the application's role alone", async () => {
    for (const { name, definer, path, auth, everyone } of await routines()) {
      if (!definer) continue;
      expect({ name, path, auth, everyone }).toEqual({ name, path: ["search_path=pg_catalog"], auth: false, everyone: false });
    }
  });

  it("answer strangers about the household with a refusal or nothing", async () => {
    /** Not about one household: what each gives without being anyone is reviewed here by hand. */
    const byHand: Record<string, string> = {
      calendar_feed_user: "whose a feed link is, for someone who has the link's hash",
      current_household_ids: "one's own households",
      push_recipients: "for the background sender: ids of people and browsers, nothing else",
      release_push_endpoint: "deletes a browser named by its address and both keys",
    };
    const values: Record<string, unknown> = {
      household: full.home, organization: full.home, p_household: full.home, p_month: `${month}-01`, p_from: "2000-01-01", p_until: "2100-01-01",
      p_expense_ids: [full.expense], p_expense: full.expense, p_request_key: crypto.randomUUID(), p_task_id: full.task, p_series_id: full.series,
      p_bill: full.openBill.id, p_term_month: `${month}-01`, p_due_on: `${month}-28`, p_goal: full.goal, p_amount_minor: 100, p_expected_minor: null,
      p_title: "wpis obcego", p_category: "food", p_expense_date: today, p_contribution_date: today, p_date: today, p_source: "pool", p_payer: null,
      p_contributor: full.owner.id, p_kind: "reserve", p_target_minor: null, p_reason: null,
    };
    const own: Record<string, Record<string, unknown>> = {
      record_household_expense_adjustment: { p_kind: "refund" }, record_private_household_expense: { p_payer: full.owner.id },
      record_household_savings: { p_title: null, p_month: null }, pay_recurring_bill_term: { p_goal: null }, record_household_expense: { p_goal: null },
      settle_recurring_bill_term: { p_expense: null },
    };
    const callable = (await routines()).filter(({ app, trigger }) => app && !trigger);
    expect(callable.map(({ name }) => name)).toEqual(expect.arrayContaining(Object.keys(byHand)));
    const call = async (userId: string | null, { name, args }: Routine) => {
      const given = { ...values, ...own[name] };
      const unknown = args.filter((arg) => !(arg in given));
      expect(unknown, `${name}: say in this test what a stranger would pass`).toEqual([]);
      const { rows } = await queryAs(userId, `select to_jsonb(r) as answer from public.${name}(${args.map((arg, index) => `${arg} => $${index + 1}`).join(", ")}) r`, args.map((arg) => given[arg]));
      return rows.map(({ answer }) => answer).filter((answer) => answer !== null && answer !== false);
    };
    const silentForMember: string[] = [];
    for (const routine of callable.filter(({ name }) => !(name in byHand))) {
      for (const [who, id] of strangers) {
        const answers = await call(id, routine);
        if (answers.length > 0) expect(answers, `${who} calls ${routine.name}`).toEqual(["forbidden"]);
      }
      // The same call has something to say to a member, so the silence above is a refusal and not a wrong question.
      const answers = await call(full.owner.id, routine);
      if (answers.length === 0 || answers.includes("forbidden") || answers.includes("invalid")) silentForMember.push(routine.name);
    }
    expect(silentForMember.sort()).toEqual([
      // Nothing there to read: no purchase with this key, no correction, no purchase from a goal, no private payer, no finished repeat.
      "household_purchase_expense_id", "read_household_expense_adjustments", "read_household_expense_goals", "read_household_expense_payers", "read_task_series_last_completion",
    ]);
  });

  it("do not give a stranger the browser or the calendar of a member", async () => {
    const { endpoint, p256dh } = full.browser;
    // The address alone is not enough to take a browser over.
    await queryAs(stranger.id, "select public.release_push_endpoint($1, $2, $3)", [endpoint, p256dh, "x".repeat(22)]);
    expect((await queryAs(full.owner.id, "select 1 from push_subscriptions")).rowCount).toBe(1);
    expect((await queryAs(stranger.id, "select public.calendar_feed_user($1) as id", [full.feedToken])).rows).toEqual([{ id: null }]);
  });
});

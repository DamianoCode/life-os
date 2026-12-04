import { sql } from "drizzle-orm";
import { asUser, type AppTransaction } from "../../db/database";

export type SavingsGoal = { id: string; title: string; targetMinor: bigint; plannedMinor: bigint; reservedMinor: bigint };

/**
 * `plan` is a compare-and-set of the month's planned amount (0 allowed): `expectedMinor` is the amount the user saw.
 * Re-saving the amount that is already stored is idempotent. `reserve`/`release` move money between the available
 * and the reserved part of the shared pool; neither creates an expense nor changes the pool balance.
 */
export type SavingsCommand = { householdId: string; requestKey: string } & (
  | { kind: "create"; title: string; targetMinor: bigint }
  | { kind: "plan"; goalId: string; month: string; amountMinor: bigint; expectedMinor: bigint }
  | { kind: "reserve" | "release"; goalId: string; amountMinor: bigint }
);

export type SavingsResult = "saved" | "forbidden" | "conflict" | "not_found"
  | "insufficient_available" | "insufficient_reserved" | "invalid";

/** Goals of the household with the plan for `month` (YYYY-MM). Returns no rows without active membership. */
export async function readSavingsGoals(tx: AppTransaction, householdId: string, month: string): Promise<SavingsGoal[]> {
  const { rows } = await tx.execute<{ id: string; title: string; targetMinor: string; plannedMinor: string; reservedMinor: string }>(sql`
    select id, title, target_minor::text as "targetMinor", planned_minor::text as "plannedMinor",
           reserved_minor::text as "reservedMinor"
    from public.read_household_savings_goals(${householdId}, ${`${month}-01`}::date)
  `);
  return rows.map(({ id, title, targetMinor, plannedMinor, reservedMinor }) => ({
    id, title, targetMinor: BigInt(targetMinor), plannedMinor: BigInt(plannedMinor), reservedMinor: BigInt(reservedMinor),
  }));
}

export function saveSavingsGoal(userId: string, command: SavingsCommand): Promise<SavingsResult> {
  const goalId = command.kind === "create" ? null : command.goalId;
  const title = command.kind === "create" ? command.title : null;
  const targetMinor = command.kind === "create" ? command.targetMinor : null;
  const month = command.kind === "plan" ? `${command.month}-01` : null;
  const amountMinor = command.kind === "create" ? null : command.amountMinor;
  const expectedMinor = command.kind === "plan" ? command.expectedMinor : null;

  return asUser(userId, async (tx) => {
    const { rows } = await tx.execute<{ result: SavingsResult }>(sql`
      select public.record_household_savings(
        ${command.householdId}, ${command.requestKey}::uuid, ${command.kind}, ${goalId}::uuid, ${title},
        ${targetMinor}::bigint, ${month}::date, ${amountMinor}::bigint, ${expectedMinor}::bigint
      ) as result
    `);
    const result = rows[0]?.result;
    if (!result) throw new Error("Missing savings command result");
    return result;
  });
}

import { sql } from "drizzle-orm";
import { asUser, type AppTransaction } from "../../db/database";

type ContributionCommand = {
  householdId: string;
  requestKey: string;
  amountMinor: bigint;
  contributionDate: string;
  contributorId: string;
};

type ContributionResult = "saved" | "conflict" | "forbidden" | "contributor_unavailable" | "invalid";

export async function recordPoolContribution(userId: string, contribution: ContributionCommand) {
  return asUser(userId, async (tx) => {
    const { rows } = await tx.execute<{ result: ContributionResult }>(sql`
      select public.record_household_pool_contribution(
        ${contribution.householdId}, ${contribution.requestKey}::uuid, ${contribution.amountMinor}::bigint,
        ${contribution.contributionDate}::date, ${contribution.contributorId}
      ) as result
    `);
    const result = rows[0]?.result;
    if (!result) throw new Error("Missing pool contribution result");
    return result;
  });
}

export async function readHouseholdPool(tx: AppTransaction, householdId: string, month: string) {
  const { rows: [pool] } = await tx.execute<{ balance_minor: string; month_contributions_minor: string }>(sql`
    select * from public.read_household_pool(${householdId}, ${`${month}-01`}::date)
  `);
  return pool && {
    balance: BigInt(pool.balance_minor),
    monthContributions: BigInt(pool.month_contributions_minor),
  };
}

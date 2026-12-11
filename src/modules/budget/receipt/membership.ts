import { sql } from "drizzle-orm";
import { asUser } from "../../../db/database";

/**
 * Active membership in the household, the check both read routes give `checkReceiptUpload` (`/budzet/paragon`,
 * `/zakupy/paragon`). The only database access of receipt reading itself; the rest of this module stays without it.
 */
export function isActiveReceiptMember(userId: string, householdId: string) {
  return asUser(userId, async (tx) => {
    const { rows } = await tx.execute<{ member: boolean }>(sql`select public.is_household_member(${householdId}) as member`);
    return rows[0]?.member === true;
  }, { accessMode: "read only" });
}

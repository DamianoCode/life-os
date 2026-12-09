"use server";

import { sql } from "drizzle-orm";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { asUser } from "../../db/database";
import { auth } from "../../lib/auth";
import { receiptExtractionEnabled } from "./receipt/config";
import { receiptRateLimiter } from "./receipt/rate-limit";
import { readReceiptForForm, type ReceiptFormResponse } from "./receipt/request";
import { readReceiptDraft } from "./receipt/service";

async function isActiveMember(userId: string, householdId: string) {
  return asUser(userId, async (tx) => {
    const { rows } = await tx.execute<{ member: boolean }>(sql`select public.is_household_member(${householdId}) as member`);
    return rows[0]?.member === true;
  }, { accessMode: "read only" });
}

/**
 * Reads one receipt photo or PDF into values for the expense form. It saves nothing and keeps
 * no file: the person checks the values and saves the expense through `addExpenseAction`.
 */
export async function readReceiptAction(form: FormData): Promise<ReceiptFormResponse> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/logowanie");
  return readReceiptForForm(session.user.id, form, {
    enabled: () => receiptExtractionEnabled(),
    isMember: isActiveMember,
    limiter: receiptRateLimiter,
    read: readReceiptDraft,
  });
}

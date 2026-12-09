import { sql } from "drizzle-orm";
import { asUser } from "@/db/database";
import { auth } from "@/lib/auth";
import { receiptExtractionEnabled, receiptPdfSupported } from "@/modules/budget/receipt/config";
import { handleReceiptPost } from "@/modules/budget/receipt/http";
import { receiptLimits } from "@/modules/budget/receipt/rate-limit";
import { readReceiptDraft } from "@/modules/budget/receipt/service";

async function isActiveMember(userId: string, householdId: string) {
  return asUser(userId, async (tx) => {
    const { rows } = await tx.execute<{ member: boolean }>(sql`select public.is_household_member(${householdId}) as member`);
    return rows[0]?.member === true;
  }, { accessMode: "read only" });
}

/**
 * Reads one receipt photo or PDF into values for the expense form ("Ze zdjęcia"). It saves nothing
 * and keeps no file: the person checks the values and saves through `addExpenseAction`.
 * A Route Handler, not a Server Action: the upload needs more than the 1 MB Server Action limit,
 * and a read of up to 30 s must not hold up the queue of the page's other Server Actions.
 */
export async function POST(request: Request) {
  return handleReceiptPost(request, {
    userId: async (headers) => (await auth.api.getSession({ headers }))?.user.id ?? null,
    enabled: () => receiptExtractionEnabled(),
    pdfSupported: () => receiptPdfSupported(),
    isMember: isActiveMember,
    limits: receiptLimits,
    read: (context, file, now) => readReceiptDraft(context, file, { now }),
  });
}

import { sql } from "drizzle-orm";
import { asUser } from "@/db/database";
import { auth } from "@/lib/auth";
import { receiptExtractionEnabled, receiptPdfSupported } from "@/modules/budget/receipt/config";
import { receiptLimits } from "@/modules/budget/receipt/rate-limit";
import { KitchenAccessError } from "@/modules/kitchen/access";
import { handleShoppingReceiptPost } from "@/modules/kitchen/receipt/http";
import { readShoppingReceipt } from "@/modules/kitchen/receipt/service";
import { listReceiptCandidates } from "@/modules/kitchen/shopping";

async function isActiveMember(userId: string, householdId: string) {
  return asUser(userId, async (tx) => {
    const { rows } = await tx.execute<{ member: boolean }>(sql`select public.is_household_member(${householdId}) as member`);
    return rows[0]?.member === true;
  }, { accessMode: "read only" });
}

/**
 * Reads one receipt photo or PDF in Zakupy: the expense fields of "Ze zdjęcia" plus the product lines matched to the
 * household's shopping list. It saves nothing and keeps no file and no line: the person reviews the "Z paragonu" sheet
 * and saves through `settleShoppingExpenseAction`. Same checks and the same limits as `/budzet/paragon`, its own
 * prompt, schema, output limit and timeout; the budget's read stays as it was.
 */
export async function POST(request: Request) {
  return handleShoppingReceiptPost(request, {
    userId: async (headers) => (await auth.api.getSession({ headers }))?.user.id ?? null,
    enabled: () => receiptExtractionEnabled(),
    pdfSupported: () => receiptPdfSupported(),
    isMember: isActiveMember,
    limits: receiptLimits,
    candidates: async (userId, householdId) => {
      try {
        return await listReceiptCandidates(userId, householdId);
      } catch (error) {
        if (error instanceof KitchenAccessError) return null;
        throw error;
      }
    },
    read: (context, file, candidates, now) => readShoppingReceipt(context, file, candidates, { now }),
  });
}

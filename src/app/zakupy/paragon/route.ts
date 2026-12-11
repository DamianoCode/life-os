import { auth } from "@/lib/auth";
import { receiptExtractionEnabled, receiptPdfSupported } from "@/modules/budget/receipt/config";
import { isActiveReceiptMember } from "@/modules/budget/receipt/membership";
import { receiptLimits } from "@/modules/budget/receipt/rate-limit";
import { KitchenAccessError } from "@/modules/kitchen/access";
import { handleShoppingReceiptPost } from "@/modules/kitchen/receipt/http";
import { readShoppingReceipt } from "@/modules/kitchen/receipt/service";
import { listReceiptCandidates } from "@/modules/kitchen/shopping";

/**
 * Reads one receipt photo or PDF in Zakupy: the expense fields of "Ze zdjęcia" plus the product lines matched to the
 * household's shopping list. It saves nothing and keeps no file and no line: the person reviews the "Z paragonu" sheet
 * and saves through `settleShoppingExpenseAction`. Same checks and the same limits as `/budzet/paragon`, its own
 * prompt, schema, output limit and one 90 s deadline for both its calls; the budget's read stays as it was.
 */
export async function POST(request: Request) {
  return handleShoppingReceiptPost(request, {
    userId: async (headers) => (await auth.api.getSession({ headers }))?.user.id ?? null,
    enabled: () => receiptExtractionEnabled(),
    pdfSupported: () => receiptPdfSupported(),
    isMember: isActiveReceiptMember,
    limits: receiptLimits,
    candidates: async (userId, householdId) => {
      try {
        return await listReceiptCandidates(userId, householdId);
      } catch (error) {
        if (error instanceof KitchenAccessError) return null;
        throw error;
      }
    },
    read: (context, file, candidates, now, call) => readShoppingReceipt(context, file, candidates, { now, ...call }),
  });
}

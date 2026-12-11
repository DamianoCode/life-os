import { guardPost, noStoreJson as json } from "../../../lib/guarded-post";
import { receiptMaxBytes, receiptMaxRequestBytes } from "../../budget/receipt/limits";
import { readShoppingReceiptForSheet, type ShoppingReceiptDependencies } from "./request";

export type ShoppingReceiptHttpDependencies = ShoppingReceiptDependencies & {
  userId: (headers: Headers) => Promise<string | null>;
};

/**
 * `POST /zakupy/paragon`: one receipt photo or PDF in, expense form values and product lines matched to the list out.
 * Same order as `POST /budzet/paragon`: same origin (403), session (401), declared size (413), then the read's checks.
 */
export async function handleShoppingReceiptPost(request: Request, dependencies: ShoppingReceiptHttpDependencies): Promise<Response> {
  const guard = await guardPost(request, {
    userId: dependencies.userId,
    maxBytes: receiptMaxRequestBytes,
    tooLarge: `Plik jest za duży. Maksymalny rozmiar to ${receiptMaxBytes / 1024 / 1024} MB.`,
  });
  if (!guard.ok) return guard.response;
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return json({ ok: false, error: "Wybierz zdjęcie paragonu albo plik PDF." }, 400);
  }
  // The browser's abort (the person stopped the read or left) stops the paid calls too.
  const result = await readShoppingReceiptForSheet(guard.userId, form, dependencies, request.signal);
  if (!result.ok) return json({ ok: false, error: result.error }, result.status);
  return json(result, 200);
}

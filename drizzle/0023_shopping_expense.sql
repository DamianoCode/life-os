ALTER TABLE "shopping_list_items" ADD COLUMN "expense_id" uuid;--> statement-breakpoint
-- Inside the household, like the ledger's own foreign keys. ON DELETE SET NULL (expense_id) clears only the link:
-- household_id is part of the key and must stay. drizzle-kit cannot write the column list, so it is added by hand.
ALTER TABLE "shopping_list_items" ADD CONSTRAINT "shopping_list_items_expense_fk" FOREIGN KEY ("household_id","expense_id") REFERENCES "public"."expenses"("household_id","id") ON DELETE SET NULL ("expense_id") ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "shopping_list_items_expense_idx" ON "shopping_list_items" USING btree ("household_id","expense_id");--> statement-breakpoint
-- Only bought items are settled: un-ticking an item clears its expense in the same update.
ALTER TABLE "shopping_list_items" ADD CONSTRAINT "shopping_item_expense_checked" CHECK ("shopping_list_items"."expense_id" IS NULL OR "shopping_list_items"."checked");
--> statement-breakpoint
-- Same rows and policies as the rest of the list; linking and un-linking need the column UPDATE grant.
GRANT UPDATE (expense_id) ON public.shopping_list_items TO life_app;
--> statement-breakpoint
-- The expense a purchase request of the current user created, by its idempotency key (the same household, actor and
-- key record_household_expense uses to recognise a retry). The application cannot read the journal itself, and
-- record_household_expense stays as it is: its result codes and request hashes are shared with the budget.
CREATE FUNCTION public.household_purchase_expense_id(p_household text, p_request_key uuid)
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  SELECT e.expense_id
  FROM public.journal_entries AS e
  WHERE public.is_household_member(p_household) AND e.household_id = p_household
    AND e.actor_user_id = nullif(current_setting('life_os.user_id', true), '')
    AND e.kind = 'purchase' AND e.request_key = p_request_key;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.household_purchase_expense_id(text, uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.household_purchase_expense_id(text, uuid) TO life_app;
--> statement-breakpoint
-- What the shopping list shows for settled items: the purchase's description and amount, and whether the purchase was
-- cancelled ("Anuluj błędny wpis"). A cancelled purchase settles nothing: its items go back to settling. Refunds do not
-- change this; the amount is always the purchase amount.
CREATE FUNCTION public.read_household_expense_labels(p_household text, p_expense_ids uuid[])
RETURNS TABLE (expense_id uuid, title text, amount_minor bigint, cancelled boolean)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  SELECT x.id, x.title, x.amount_minor, EXISTS (
    SELECT 1 FROM public.journal_entries AS c
    WHERE c.household_id = x.household_id AND c.expense_id = x.id AND c.kind = 'cancellation'
  )
  FROM public.expenses AS x
  WHERE public.is_household_member(p_household) AND x.household_id = p_household AND x.id = ANY (p_expense_ids);
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.read_household_expense_labels(text, uuid[]) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.read_household_expense_labels(text, uuid[]) TO life_app;

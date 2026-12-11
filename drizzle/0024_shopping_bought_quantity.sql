-- What a receipt says was bought ("Z paragonu"), next to the list's own quantity: "Przenieś do zapasów" suggests it.
-- The same limits as quantity and unit, never a unit without an amount, and only on bought items: un-ticking clears it.
ALTER TABLE "shopping_list_items" ADD COLUMN "bought_quantity" numeric(10, 3);--> statement-breakpoint
ALTER TABLE "shopping_list_items" ADD COLUMN "bought_unit" text;--> statement-breakpoint
ALTER TABLE "shopping_list_items" ADD CONSTRAINT "shopping_item_bought_quantity_positive" CHECK ("shopping_list_items"."bought_quantity" > 0 AND "shopping_list_items"."bought_quantity" <> 'NaN'::numeric);--> statement-breakpoint
ALTER TABLE "shopping_list_items" ADD CONSTRAINT "shopping_item_bought_unit" CHECK ("shopping_list_items"."bought_unit" IN ('szt', 'g', 'kg', 'ml', 'l', 'lyzka', 'lyzeczka', 'szklanka', 'opak', 'szczypta'));--> statement-breakpoint
ALTER TABLE "shopping_list_items" ADD CONSTRAINT "shopping_item_bought_unit_quantity" CHECK ("shopping_list_items"."bought_unit" IS NULL OR "shopping_list_items"."bought_quantity" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "shopping_list_items" ADD CONSTRAINT "shopping_item_bought_checked" CHECK ("shopping_list_items"."bought_quantity" IS NULL OR "shopping_list_items"."checked");--> statement-breakpoint
-- Same rows and policies as the rest of the list; the settlement writes these columns and un-ticking clears them.
GRANT UPDATE (bought_quantity, bought_unit) ON public.shopping_list_items TO life_app;

-- What one package holds ("2 opak. po 500 g"), so that a recipe's grams can be compared with packages at home. Both columns or
-- neither, and only for batches counted in packages or pieces.
ALTER TABLE "pantry_items" ADD COLUMN "package_quantity" numeric(10, 3);--> statement-breakpoint
ALTER TABLE "pantry_items" ADD COLUMN "package_unit" text;--> statement-breakpoint
ALTER TABLE "pantry_items" ADD CONSTRAINT "pantry_item_package_quantity_positive" CHECK ("pantry_items"."package_quantity" > 0 AND "pantry_items"."package_quantity" <> 'NaN'::numeric);--> statement-breakpoint
ALTER TABLE "pantry_items" ADD CONSTRAINT "pantry_item_package_unit" CHECK ("pantry_items"."package_unit" IN ('g', 'kg', 'ml', 'l', 'szt'));--> statement-breakpoint
ALTER TABLE "pantry_items" ADD CONSTRAINT "pantry_item_package_complete" CHECK (("pantry_items"."package_quantity" IS NULL) = ("pantry_items"."package_unit" IS NULL));--> statement-breakpoint
ALTER TABLE "pantry_items" ADD CONSTRAINT "pantry_item_package_counted" CHECK ("pantry_items"."package_quantity" IS NULL OR "pantry_items"."unit" IS NULL OR "pantry_items"."unit" IN ('szt', 'opak'));--> statement-breakpoint
-- Same rows and policies as the rest of the pantry. An app version from before this reads and writes the other columns only.
GRANT UPDATE (package_quantity, package_unit) ON public.pantry_items TO life_app;

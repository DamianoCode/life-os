CREATE TABLE "price_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" text NOT NULL,
	"expense_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"name_key" text NOT NULL,
	"receipt_name" text NOT NULL,
	"quantity" numeric(10, 3),
	"unit" text,
	"amount_minor" bigint NOT NULL,
	CONSTRAINT "price_entries_position_unique" UNIQUE("household_id","expense_id","position"),
	CONSTRAINT "price_entry_position_nonnegative" CHECK ("price_entries"."position" >= 0),
	CONSTRAINT "price_entry_receipt_name_length" CHECK (char_length(btrim("price_entries"."receipt_name")) >= 1 AND char_length("price_entries"."receipt_name") <= 120),
	CONSTRAINT "price_entry_quantity_positive" CHECK ("price_entries"."quantity" > 0 AND "price_entries"."quantity" <> 'NaN'::numeric),
	CONSTRAINT "price_entry_unit" CHECK ("price_entries"."unit" IN ('szt', 'g', 'kg', 'ml', 'l', 'lyzka', 'lyzeczka', 'szklanka', 'opak', 'szczypta')),
	CONSTRAINT "price_entry_unit_quantity" CHECK ("price_entries"."unit" IS NULL OR "price_entries"."quantity" IS NOT NULL),
	CONSTRAINT "price_entry_amount" CHECK ("price_entries"."amount_minor" BETWEEN 1 AND 99999999999999)
);
--> statement-breakpoint
CREATE TABLE "price_product_names" (
	"household_id" text NOT NULL,
	"name_key" text NOT NULL,
	"label" text NOT NULL,
	"product_id" uuid NOT NULL,
	CONSTRAINT "price_product_names_household_id_name_key_pk" PRIMARY KEY("household_id","name_key"),
	CONSTRAINT "price_product_name_key_length" CHECK (char_length("price_product_names"."name_key") BETWEEN 1 AND 240),
	CONSTRAINT "price_product_label_length" CHECK (char_length(btrim("price_product_names"."label")) >= 1 AND char_length("price_product_names"."label") <= 120)
);
--> statement-breakpoint
CREATE TABLE "price_products" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" text NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "price_products_household_id_unique" UNIQUE("household_id","id"),
	CONSTRAINT "price_product_name_length" CHECK (char_length(btrim("price_products"."name")) >= 1 AND char_length("price_products"."name") <= 120)
);
--> statement-breakpoint
CREATE TABLE "price_receipts" (
	"household_id" text NOT NULL,
	"expense_id" uuid NOT NULL,
	"seller" text,
	"shop" text,
	"recorded_by_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "price_receipts_household_id_expense_id_pk" PRIMARY KEY("household_id","expense_id"),
	CONSTRAINT "price_receipt_seller_length" CHECK (char_length(btrim("price_receipts"."seller")) >= 1 AND char_length("price_receipts"."seller") <= 160),
	CONSTRAINT "price_receipt_shop_length" CHECK (char_length(btrim("price_receipts"."shop")) >= 1 AND char_length("price_receipts"."shop") <= 60)
);
--> statement-breakpoint
CREATE TABLE "price_shop_names" (
	"household_id" text NOT NULL,
	"shop_key" text NOT NULL,
	"name" text NOT NULL,
	CONSTRAINT "price_shop_names_household_id_shop_key_pk" PRIMARY KEY("household_id","shop_key"),
	CONSTRAINT "price_shop_key_length" CHECK (char_length("price_shop_names"."shop_key") BETWEEN 1 AND 240),
	CONSTRAINT "price_shop_name_length" CHECK (char_length(btrim("price_shop_names"."name")) >= 1 AND char_length("price_shop_names"."name") <= 60)
);
--> statement-breakpoint
ALTER TABLE "price_entries" ADD CONSTRAINT "price_entries_receipt_fk" FOREIGN KEY ("household_id","expense_id") REFERENCES "public"."price_receipts"("household_id","expense_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "price_entries" ADD CONSTRAINT "price_entries_name_fk" FOREIGN KEY ("household_id","name_key") REFERENCES "public"."price_product_names"("household_id","name_key") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "price_product_names" ADD CONSTRAINT "price_product_names_product_fk" FOREIGN KEY ("household_id","product_id") REFERENCES "public"."price_products"("household_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "price_products" ADD CONSTRAINT "price_products_household_id_organization_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "price_receipts" ADD CONSTRAINT "price_receipts_recorded_by_user_id_user_id_fk" FOREIGN KEY ("recorded_by_user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "price_receipts" ADD CONSTRAINT "price_receipts_expense_fk" FOREIGN KEY ("household_id","expense_id") REFERENCES "public"."expenses"("household_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "price_shop_names" ADD CONSTRAINT "price_shop_names_household_id_organization_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "price_entries_name_idx" ON "price_entries" USING btree ("household_id","name_key");--> statement-breakpoint
CREATE INDEX "price_product_names_product_idx" ON "price_product_names" USING btree ("household_id","product_id");
--> statement-breakpoint
ALTER TABLE public.price_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.price_receipts FORCE ROW LEVEL SECURITY;
ALTER TABLE public.price_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.price_products FORCE ROW LEVEL SECURITY;
ALTER TABLE public.price_product_names ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.price_product_names FORCE ROW LEVEL SECURITY;
ALTER TABLE public.price_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.price_entries FORCE ROW LEVEL SECURITY;
ALTER TABLE public.price_shop_names ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.price_shop_names FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- What was printed and paid never changes: a wrong price can only be deleted. People change names, joins and shops.
GRANT SELECT, INSERT ON public.price_receipts TO life_app;
GRANT UPDATE (shop) ON public.price_receipts TO life_app;
GRANT SELECT, INSERT, DELETE ON public.price_products TO life_app;
GRANT UPDATE (name) ON public.price_products TO life_app;
GRANT SELECT, INSERT ON public.price_product_names TO life_app;
GRANT UPDATE (product_id) ON public.price_product_names TO life_app;
GRANT SELECT, INSERT, DELETE ON public.price_entries TO life_app;
GRANT SELECT, INSERT ON public.price_shop_names TO life_app;
GRANT UPDATE (name) ON public.price_shop_names TO life_app;
--> statement-breakpoint
-- The same rule as is_household_member, as a set: a policy then asks once per query, not once per price (thousands of rows).
CREATE FUNCTION public.current_household_ids()
RETURNS SETOF text
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  SELECT m.organization_id FROM public.member AS m
  WHERE m.user_id = nullif(current_setting('life_os.user_id', true), '');
$$;
REVOKE ALL ON FUNCTION public.current_household_ids() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_household_ids() TO life_app;
--> statement-breakpoint
CREATE POLICY price_receipt_household_access ON public.price_receipts TO life_app
USING (household_id = ANY (ARRAY(SELECT public.current_household_ids()))) WITH CHECK (household_id = ANY (ARRAY(SELECT public.current_household_ids())));
CREATE POLICY price_receipt_author_insert ON public.price_receipts AS RESTRICTIVE FOR INSERT TO life_app
WITH CHECK (recorded_by_user_id = nullif(current_setting('life_os.user_id', true), ''));
CREATE POLICY price_product_household_access ON public.price_products TO life_app
USING (household_id = ANY (ARRAY(SELECT public.current_household_ids()))) WITH CHECK (household_id = ANY (ARRAY(SELECT public.current_household_ids())));
CREATE POLICY price_product_name_household_access ON public.price_product_names TO life_app
USING (household_id = ANY (ARRAY(SELECT public.current_household_ids()))) WITH CHECK (household_id = ANY (ARRAY(SELECT public.current_household_ids())));
CREATE POLICY price_entry_household_access ON public.price_entries TO life_app
USING (household_id = ANY (ARRAY(SELECT public.current_household_ids()))) WITH CHECK (household_id = ANY (ARRAY(SELECT public.current_household_ids())));
CREATE POLICY price_shop_name_household_access ON public.price_shop_names TO life_app
USING (household_id = ANY (ARRAY(SELECT public.current_household_ids()))) WITH CHECK (household_id = ANY (ARRAY(SELECT public.current_household_ids())));

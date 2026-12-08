CREATE TABLE "pantry_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" text NOT NULL,
	"name" text NOT NULL,
	"quantity" numeric(10, 3) NOT NULL,
	"unit" text,
	"location" text DEFAULT 'szafka' NOT NULL,
	"expires_on" date,
	"revision" integer DEFAULT 0 NOT NULL,
	"added_by_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pantry_item_name_length" CHECK (char_length(btrim("pantry_items"."name")) >= 1 AND char_length("pantry_items"."name") <= 120),
	CONSTRAINT "pantry_item_quantity_nonnegative" CHECK ("pantry_items"."quantity" >= 0 AND "pantry_items"."quantity" <> 'NaN'::numeric),
	CONSTRAINT "pantry_item_unit" CHECK ("pantry_items"."unit" IN ('szt', 'g', 'kg', 'ml', 'l', 'lyzka', 'lyzeczka', 'szklanka', 'opak', 'szczypta')),
	CONSTRAINT "pantry_item_expires_on_range" CHECK ("pantry_items"."expires_on" BETWEEN '2000-01-01' AND '2100-12-31'),
	CONSTRAINT "pantry_item_location" CHECK ("pantry_items"."location" IN ('lodowka', 'zamrazarka', 'szafka', 'inne'))
);
--> statement-breakpoint
ALTER TABLE "pantry_items" ADD CONSTRAINT "pantry_items_household_id_organization_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pantry_items" ADD CONSTRAINT "pantry_items_added_by_user_id_user_id_fk" FOREIGN KEY ("added_by_user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pantry_items_household_expiry_idx" ON "pantry_items" USING btree ("household_id","expires_on");
--> statement-breakpoint
ALTER TABLE public.pantry_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pantry_items FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON public.pantry_items TO life_app;
GRANT UPDATE (name, quantity, unit, location, expires_on, revision, updated_at) ON public.pantry_items TO life_app;
--> statement-breakpoint
CREATE POLICY pantry_item_household_access ON public.pantry_items TO life_app
USING (public.is_household_member(household_id))
WITH CHECK (public.is_household_member(household_id));
CREATE POLICY pantry_item_author_insert ON public.pantry_items AS RESTRICTIVE FOR INSERT TO life_app
WITH CHECK (added_by_user_id = nullif(current_setting('life_os.user_id', true), ''));

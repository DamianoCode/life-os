-- "Ugotowane": which dishes were cooked and what each took from the pantry, so that it can be given back. New tables and one new
-- constraint, so an app version from before this keeps working: it plans, edits and deletes dishes and recipes as before.

-- The target of the cooking's foreign key, which holds it in its dish's household.
ALTER TABLE "meal_plan_entries" ADD CONSTRAINT "meal_plan_entries_household_id_unique" UNIQUE("household_id","id");--> statement-breakpoint
CREATE TABLE "cooked_meal_items" (
	"cooked_meal_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"household_id" text NOT NULL,
	"batch_id" uuid NOT NULL,
	"name" text NOT NULL,
	"quantity" numeric(10, 3) NOT NULL,
	"unit" text,
	"package_quantity" numeric(10, 3),
	"package_unit" text,
	"location" text NOT NULL,
	"expires_on" date,
	CONSTRAINT "cooked_meal_items_pk" PRIMARY KEY("cooked_meal_id","position"),
	CONSTRAINT "cooked_item_position_nonnegative" CHECK ("cooked_meal_items"."position" >= 0),
	CONSTRAINT "cooked_item_name_length" CHECK (char_length(btrim("cooked_meal_items"."name")) >= 1 AND char_length("cooked_meal_items"."name") <= 120),
	CONSTRAINT "cooked_item_quantity_positive" CHECK ("cooked_meal_items"."quantity" > 0 AND "cooked_meal_items"."quantity" <> 'NaN'::numeric),
	CONSTRAINT "cooked_item_unit" CHECK ("cooked_meal_items"."unit" IN ('szt', 'g', 'kg', 'ml', 'l', 'lyzka', 'lyzeczka', 'szklanka', 'opak', 'szczypta')),
	CONSTRAINT "cooked_item_package_quantity_positive" CHECK ("cooked_meal_items"."package_quantity" > 0 AND "cooked_meal_items"."package_quantity" <> 'NaN'::numeric),
	CONSTRAINT "cooked_item_package_unit" CHECK ("cooked_meal_items"."package_unit" IN ('g', 'kg', 'ml', 'l', 'szt')),
	CONSTRAINT "cooked_item_package_complete" CHECK (("cooked_meal_items"."package_quantity" IS NULL) = ("cooked_meal_items"."package_unit" IS NULL)),
	CONSTRAINT "cooked_item_location" CHECK ("cooked_meal_items"."location" IN ('lodowka', 'zamrazarka', 'szafka', 'inne'))
);
--> statement-breakpoint
CREATE TABLE "cooked_meals" (
	"id" uuid PRIMARY KEY NOT NULL,
	"household_id" text NOT NULL,
	"recipe_id" uuid,
	"meal_plan_entry_id" uuid,
	"title" text NOT NULL,
	"servings" integer NOT NULL,
	"cooked_by_user_id" text NOT NULL,
	"cooked_at" timestamp with time zone DEFAULT now() NOT NULL,
	"undone_by_user_id" text,
	"undone_at" timestamp with time zone,
	CONSTRAINT "cooked_meals_household_id_unique" UNIQUE("household_id","id"),
	CONSTRAINT "cooked_meal_title_length" CHECK (char_length(btrim("cooked_meals"."title")) >= 1 AND char_length("cooked_meals"."title") <= 120),
	CONSTRAINT "cooked_meal_servings_range" CHECK ("cooked_meals"."servings" BETWEEN 1 AND 50),
	CONSTRAINT "cooked_meal_undone" CHECK (("cooked_meals"."undone_at" IS NULL) = ("cooked_meals"."undone_by_user_id" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "cooked_meal_items" ADD CONSTRAINT "cooked_meal_items_meal_fk" FOREIGN KEY ("household_id","cooked_meal_id") REFERENCES "public"."cooked_meals"("household_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cooked_meals" ADD CONSTRAINT "cooked_meals_household_id_organization_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cooked_meals" ADD CONSTRAINT "cooked_meals_cooked_by_user_id_user_id_fk" FOREIGN KEY ("cooked_by_user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cooked_meals" ADD CONSTRAINT "cooked_meals_undone_by_user_id_user_id_fk" FOREIGN KEY ("undone_by_user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cooked_meals" ADD CONSTRAINT "cooked_meals_recipe_fk" FOREIGN KEY ("household_id","recipe_id") REFERENCES "public"."recipes"("household_id","id") ON DELETE SET NULL ("recipe_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cooked_meals" ADD CONSTRAINT "cooked_meals_entry_fk" FOREIGN KEY ("household_id","meal_plan_entry_id") REFERENCES "public"."meal_plan_entries"("household_id","id") ON DELETE SET NULL ("meal_plan_entry_id") ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cooked_meal_items_household_idx" ON "cooked_meal_items" USING btree ("household_id");--> statement-breakpoint
CREATE UNIQUE INDEX "cooked_meals_entry_once_idx" ON "cooked_meals" USING btree ("household_id","meal_plan_entry_id") WHERE "cooked_meals"."undone_at" IS NULL;--> statement-breakpoint
CREATE INDEX "cooked_meals_recipe_idx" ON "cooked_meals" USING btree ("household_id","recipe_id","cooked_at");
--> statement-breakpoint
ALTER TABLE public.cooked_meals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cooked_meals FORCE ROW LEVEL SECURITY;
ALTER TABLE public.cooked_meal_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cooked_meal_items FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- A record: nobody deletes it or rewrites what was taken. Undoing is the only change, and it happens once. Deleting a recipe or
-- a planned dish clears the link by the foreign keys (SET NULL of that column only), without any right of the application's role.
GRANT SELECT, INSERT ON public.cooked_meals, public.cooked_meal_items TO life_app;
GRANT UPDATE (undone_by_user_id, undone_at) ON public.cooked_meals TO life_app;
CREATE POLICY cooked_meal_read ON public.cooked_meals FOR SELECT TO life_app
USING (household_id = ANY (ARRAY(SELECT public.current_household_ids())));
CREATE POLICY cooked_meal_create ON public.cooked_meals FOR INSERT TO life_app
WITH CHECK (public.is_household_member(household_id) AND undone_at IS NULL
  AND cooked_by_user_id = nullif(current_setting('life_os.user_id', true), ''));
CREATE POLICY cooked_meal_undo ON public.cooked_meals FOR UPDATE TO life_app
USING (public.is_household_member(household_id) AND undone_at IS NULL)
WITH CHECK (public.is_household_member(household_id) AND undone_by_user_id = nullif(current_setting('life_os.user_id', true), ''));
CREATE POLICY cooked_meal_item_read ON public.cooked_meal_items FOR SELECT TO life_app
USING (household_id = ANY (ARRAY(SELECT public.current_household_ids())));
CREATE POLICY cooked_meal_item_create ON public.cooked_meal_items FOR INSERT TO life_app
WITH CHECK (public.is_household_member(household_id));
--> statement-breakpoint
-- The same numbers as in `rowLimits` (src/db/row-limit.ts).
CREATE TRIGGER row_limit AFTER INSERT ON public.cooked_meals REFERENCING NEW TABLE AS new_rows
FOR EACH STATEMENT EXECUTE FUNCTION public.enforce_row_limit('household_id', 50000);
CREATE TRIGGER row_limit AFTER INSERT ON public.cooked_meal_items REFERENCING NEW TABLE AS new_rows
FOR EACH STATEMENT EXECUTE FUNCTION public.enforce_row_limit('household_id', 500000);

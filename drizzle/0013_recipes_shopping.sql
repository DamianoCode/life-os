CREATE TABLE "recipe_ingredients" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"recipe_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"quantity" numeric(10, 3),
	"unit" text,
	"name" text NOT NULL,
	"note" text,
	"usually_at_home" boolean DEFAULT false NOT NULL,
	CONSTRAINT "recipe_ingredient_position_unique" UNIQUE("recipe_id","position"),
	CONSTRAINT "recipe_ingredient_position_nonnegative" CHECK ("recipe_ingredients"."position" >= 0),
	CONSTRAINT "recipe_ingredient_quantity_positive" CHECK ("recipe_ingredients"."quantity" > 0 AND "recipe_ingredients"."quantity" <> 'NaN'::numeric),
	CONSTRAINT "recipe_ingredient_unit" CHECK ("recipe_ingredients"."unit" IN ('szt', 'g', 'kg', 'ml', 'l', 'lyzka', 'lyzeczka', 'szklanka', 'opak', 'szczypta')),
	CONSTRAINT "recipe_ingredient_name_length" CHECK (char_length(btrim("recipe_ingredients"."name")) >= 1 AND char_length("recipe_ingredients"."name") <= 120),
	CONSTRAINT "recipe_ingredient_note_length" CHECK (char_length("recipe_ingredients"."note") <= 200)
);
--> statement-breakpoint
CREATE TABLE "recipes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" text NOT NULL,
	"title" text NOT NULL,
	"servings" integer NOT NULL,
	"prep_minutes" integer,
	"instructions" text NOT NULL,
	"source_url" text,
	"created_by_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recipe_title_length" CHECK (char_length(btrim("recipes"."title")) >= 1 AND char_length("recipes"."title") <= 120),
	CONSTRAINT "recipe_servings_range" CHECK ("recipes"."servings" BETWEEN 1 AND 50),
	CONSTRAINT "recipe_prep_minutes_range" CHECK ("recipes"."prep_minutes" BETWEEN 1 AND 1440),
	CONSTRAINT "recipe_instructions_length" CHECK (char_length("recipes"."instructions") <= 20000),
	CONSTRAINT "recipe_source_url" CHECK (char_length("recipes"."source_url") <= 2000 AND "recipes"."source_url" ~* '^https?://[^[:space:]]+$')
);
--> statement-breakpoint
CREATE TABLE "shopping_list_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" text NOT NULL,
	"name" text NOT NULL,
	"quantity" numeric(10, 3),
	"unit" text,
	"aisle" text DEFAULT 'inne' NOT NULL,
	"checked" boolean DEFAULT false NOT NULL,
	"checked_at" timestamp with time zone,
	"added_by_user_id" text NOT NULL,
	"recipe_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shopping_item_name_length" CHECK (char_length(btrim("shopping_list_items"."name")) >= 1 AND char_length("shopping_list_items"."name") <= 120),
	CONSTRAINT "shopping_item_quantity_positive" CHECK ("shopping_list_items"."quantity" > 0 AND "shopping_list_items"."quantity" <> 'NaN'::numeric),
	CONSTRAINT "shopping_item_unit" CHECK ("shopping_list_items"."unit" IN ('szt', 'g', 'kg', 'ml', 'l', 'lyzka', 'lyzeczka', 'szklanka', 'opak', 'szczypta')),
	CONSTRAINT "shopping_item_aisle" CHECK ("shopping_list_items"."aisle" IN ('warzywa-owoce', 'pieczywo', 'nabial', 'mieso-ryby', 'suche', 'mrozonki', 'napoje', 'chemia', 'inne')),
	CONSTRAINT "shopping_item_checked_consistent" CHECK ("shopping_list_items"."checked" = ("shopping_list_items"."checked_at" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "recipe_ingredients" ADD CONSTRAINT "recipe_ingredients_recipe_id_recipes_id_fk" FOREIGN KEY ("recipe_id") REFERENCES "public"."recipes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipes" ADD CONSTRAINT "recipes_household_id_organization_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipes" ADD CONSTRAINT "recipes_created_by_user_id_user_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shopping_list_items" ADD CONSTRAINT "shopping_list_items_household_id_organization_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shopping_list_items" ADD CONSTRAINT "shopping_list_items_added_by_user_id_user_id_fk" FOREIGN KEY ("added_by_user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shopping_list_items" ADD CONSTRAINT "shopping_list_items_recipe_id_recipes_id_fk" FOREIGN KEY ("recipe_id") REFERENCES "public"."recipes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "recipes_household_idx" ON "recipes" USING btree ("household_id");--> statement-breakpoint
CREATE INDEX "shopping_list_household_checked_aisle_idx" ON "shopping_list_items" USING btree ("household_id","checked","aisle");
--> statement-breakpoint
ALTER TABLE public.recipes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recipes FORCE ROW LEVEL SECURITY;
ALTER TABLE public.recipe_ingredients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recipe_ingredients FORCE ROW LEVEL SECURITY;
ALTER TABLE public.shopping_list_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shopping_list_items FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON public.recipes, public.recipe_ingredients, public.shopping_list_items TO life_app;
GRANT UPDATE (title, servings, prep_minutes, instructions, source_url, updated_at) ON public.recipes TO life_app;
GRANT UPDATE (name, quantity, unit, aisle, checked, checked_at, updated_at) ON public.shopping_list_items TO life_app;
--> statement-breakpoint
CREATE POLICY recipe_household_access ON public.recipes TO life_app
USING (public.is_household_member(household_id))
WITH CHECK (public.is_household_member(household_id));
CREATE POLICY recipe_author_insert ON public.recipes AS RESTRICTIVE FOR INSERT TO life_app
WITH CHECK (created_by_user_id = nullif(current_setting('life_os.user_id', true), ''));
--> statement-breakpoint
CREATE POLICY recipe_ingredient_access ON public.recipe_ingredients TO life_app
USING (EXISTS (SELECT 1 FROM public.recipes WHERE recipes.id = recipe_ingredients.recipe_id))
WITH CHECK (EXISTS (SELECT 1 FROM public.recipes WHERE recipes.id = recipe_ingredients.recipe_id));
--> statement-breakpoint
CREATE POLICY shopping_item_household_access ON public.shopping_list_items TO life_app
USING (public.is_household_member(household_id))
WITH CHECK (
  public.is_household_member(household_id)
  AND (
    recipe_id IS NULL
    OR EXISTS (
      SELECT 1 FROM public.recipes
      WHERE recipes.id = shopping_list_items.recipe_id AND recipes.household_id = shopping_list_items.household_id
    )
  )
);
CREATE POLICY shopping_item_author_insert ON public.shopping_list_items AS RESTRICTIVE FOR INSERT TO life_app
WITH CHECK (added_by_user_id = nullif(current_setting('life_os.user_id', true), ''));

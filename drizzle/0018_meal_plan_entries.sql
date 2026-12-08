CREATE TABLE "meal_plan_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" text NOT NULL,
	"day" date NOT NULL,
	"slot" text NOT NULL,
	"position" integer NOT NULL,
	"recipe_id" uuid,
	"title" text NOT NULL,
	"servings" integer NOT NULL,
	"note" text,
	"added_to_list_at" timestamp with time zone,
	"created_by_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "meal_plan_day_range" CHECK ("meal_plan_entries"."day" BETWEEN '2000-01-01' AND '2100-12-31'),
	CONSTRAINT "meal_plan_slot" CHECK ("meal_plan_entries"."slot" IN ('sniadanie', 'obiad', 'kolacja', 'przekaska')),
	CONSTRAINT "meal_plan_position_nonnegative" CHECK ("meal_plan_entries"."position" >= 0),
	CONSTRAINT "meal_plan_title_length" CHECK (char_length("meal_plan_entries"."title") BETWEEN 1 AND 120 AND "meal_plan_entries"."title" !~ '^[[:space:]]|[[:space:]]$'),
	CONSTRAINT "meal_plan_servings_range" CHECK ("meal_plan_entries"."servings" BETWEEN 1 AND 50),
	CONSTRAINT "meal_plan_note_length" CHECK (char_length("meal_plan_entries"."note") <= 200)
);
--> statement-breakpoint
ALTER TABLE "meal_plan_entries" ADD CONSTRAINT "meal_plan_entries_household_id_organization_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meal_plan_entries" ADD CONSTRAINT "meal_plan_entries_recipe_id_recipes_id_fk" FOREIGN KEY ("recipe_id") REFERENCES "public"."recipes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meal_plan_entries" ADD CONSTRAINT "meal_plan_entries_created_by_user_id_user_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "meal_plan_household_day_slot_position_idx" ON "meal_plan_entries" USING btree ("household_id","day","slot","position");
--> statement-breakpoint
ALTER TABLE public.meal_plan_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meal_plan_entries FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON public.meal_plan_entries TO life_app;
GRANT UPDATE (day, slot, position, title, servings, note, added_to_list_at, updated_at) ON public.meal_plan_entries TO life_app;
--> statement-breakpoint
CREATE POLICY meal_plan_household_access ON public.meal_plan_entries TO life_app
USING (public.is_household_member(household_id))
WITH CHECK (
  public.is_household_member(household_id)
  AND (
    recipe_id IS NULL
    OR EXISTS (
      SELECT 1 FROM public.recipes
      WHERE recipes.id = meal_plan_entries.recipe_id AND recipes.household_id = meal_plan_entries.household_id
    )
  )
);
CREATE POLICY meal_plan_author_insert ON public.meal_plan_entries AS RESTRICTIVE FOR INSERT TO life_app
WITH CHECK (created_by_user_id = nullif(current_setting('life_os.user_id', true), ''));

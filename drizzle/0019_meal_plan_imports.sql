CREATE TABLE "meal_plan_imports" (
	"request_key" uuid PRIMARY KEY NOT NULL,
	"household_id" text NOT NULL,
	"created_by_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "meal_plan_imports" ADD CONSTRAINT "meal_plan_imports_household_id_organization_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meal_plan_imports" ADD CONSTRAINT "meal_plan_imports_created_by_user_id_user_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE public.meal_plan_imports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meal_plan_imports FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT ON public.meal_plan_imports TO life_app;
--> statement-breakpoint
CREATE POLICY meal_plan_import_household_access ON public.meal_plan_imports TO life_app
USING (public.is_household_member(household_id))
WITH CHECK (public.is_household_member(household_id));
CREATE POLICY meal_plan_import_author_insert ON public.meal_plan_imports AS RESTRICTIVE FOR INSERT TO life_app
WITH CHECK (created_by_user_id = nullif(current_setting('life_os.user_id', true), ''));

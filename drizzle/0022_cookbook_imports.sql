CREATE TABLE "cookbook_imports" (
	"request_key" uuid PRIMARY KEY NOT NULL,
	"household_id" text NOT NULL,
	"created_by_user_id" text NOT NULL,
	"source_book" text NOT NULL,
	"recipe_count" integer NOT NULL,
	"content_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cookbook_import_source_book" CHECK ("cookbook_imports"."source_book" = btrim("cookbook_imports"."source_book") AND char_length("cookbook_imports"."source_book") BETWEEN 1 AND 200),
	CONSTRAINT "cookbook_import_recipe_count" CHECK ("cookbook_imports"."recipe_count" >= 1),
	CONSTRAINT "cookbook_import_content_hash" CHECK ("cookbook_imports"."content_hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "recipes" ADD COLUMN "source_page_in_file" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "cookbook_imports" ADD CONSTRAINT "cookbook_imports_household_id_organization_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cookbook_imports" ADD CONSTRAINT "cookbook_imports_created_by_user_id_user_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- Same access as meal_plan_imports: members of the household see its saved imports, and only the author inserts.
ALTER TABLE public.cookbook_imports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cookbook_imports FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT ON public.cookbook_imports TO life_app;
--> statement-breakpoint
CREATE POLICY cookbook_import_household_access ON public.cookbook_imports TO life_app
USING (public.is_household_member(household_id))
WITH CHECK (public.is_household_member(household_id));
CREATE POLICY cookbook_import_author_insert ON public.cookbook_imports AS RESTRICTIVE FOR INSERT TO life_app
WITH CHECK (created_by_user_id = nullif(current_setting('life_os.user_id', true), ''));
--> statement-breakpoint
-- Same rows and policies as the rest of recipes; the editor keeps the flag, so it needs the column UPDATE grant.
GRANT UPDATE (source_page_in_file) ON public.recipes TO life_app;

ALTER TABLE "recipes" ADD COLUMN "source_book" text;--> statement-breakpoint
ALTER TABLE "recipes" ADD COLUMN "source_page" integer;--> statement-breakpoint
ALTER TABLE "recipes" ADD CONSTRAINT "recipe_source_book" CHECK ("recipes"."source_book" = btrim("recipes"."source_book") AND char_length("recipes"."source_book") BETWEEN 1 AND 200);--> statement-breakpoint
ALTER TABLE "recipes" ADD CONSTRAINT "recipe_source_page_range" CHECK ("recipes"."source_page" BETWEEN 1 AND 10000);--> statement-breakpoint
-- Same rows, same RLS policies (recipe_household_access covers every column); only the column-level UPDATE grant is new.
GRANT UPDATE (source_book, source_page) ON public.recipes TO life_app;

ALTER TABLE "recipe_ingredients" ADD COLUMN "shopping_name" text;--> statement-breakpoint
ALTER TABLE "recipe_ingredients" ADD CONSTRAINT "recipe_ingredient_shopping_name_length" CHECK ("recipe_ingredients"."shopping_name" = btrim("recipe_ingredients"."shopping_name")
    AND char_length("recipe_ingredients"."shopping_name") BETWEEN 1 AND 120);
--> statement-breakpoint
GRANT UPDATE (shopping_name) ON public.recipe_ingredients TO life_app;

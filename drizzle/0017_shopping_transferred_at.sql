ALTER TABLE "shopping_list_items" ADD COLUMN "transferred_at" timestamp with time zone;
--> statement-breakpoint
GRANT UPDATE (transferred_at) ON public.shopping_list_items TO life_app;

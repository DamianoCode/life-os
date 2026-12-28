CREATE TABLE "shopping_list_changes" (
	"household_id" text NOT NULL,
	"change_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"item_id" uuid,
	"inserted" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shopping_list_changes_household_id_change_id_pk" PRIMARY KEY("household_id","change_id")
);
--> statement-breakpoint
ALTER TABLE "shopping_list_changes" ADD CONSTRAINT "shopping_list_changes_household_id_organization_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shopping_list_changes" ADD CONSTRAINT "shopping_list_changes_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "shopping_list_changes_age_idx" ON "shopping_list_changes" USING btree ("household_id","created_at");--> statement-breakpoint
ALTER TABLE public.shopping_list_changes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shopping_list_changes FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON public.shopping_list_changes TO life_app;
-- Taking an addition back forgets its row; nothing else of a key changes.
GRANT UPDATE (item_id) ON public.shopping_list_changes TO life_app;
--> statement-breakpoint
-- Members of the household see its keys, and a key is written only in one's own name.
CREATE POLICY shopping_list_change_read ON public.shopping_list_changes FOR SELECT TO life_app
USING (public.is_household_member(household_id));
CREATE POLICY shopping_list_change_insert ON public.shopping_list_changes FOR INSERT TO life_app
WITH CHECK (public.is_household_member(household_id) AND user_id = nullif(current_setting('life_os.user_id', true), ''));
CREATE POLICY shopping_list_change_update ON public.shopping_list_changes FOR UPDATE TO life_app
USING (public.is_household_member(household_id)) WITH CHECK (public.is_household_member(household_id));
-- Cleaning up reaches only old keys: without a younger one a change sent again would be applied twice.
-- The same number of days as `changeKeyDays` (src/modules/kitchen/changes/service.ts).
CREATE POLICY shopping_list_change_cleanup ON public.shopping_list_changes FOR DELETE TO life_app
USING (public.is_household_member(household_id) AND created_at < now() - interval '90 days');

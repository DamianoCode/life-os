CREATE TABLE "pantry_operations" (
	"request_key" uuid PRIMARY KEY NOT NULL,
	"household_id" text NOT NULL,
	"kind" text NOT NULL,
	"created_by_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pantry_operation_kind" CHECK ("pantry_operations"."kind" IN ('review', 'transfer'))
);
--> statement-breakpoint
ALTER TABLE "pantry_operations" ADD CONSTRAINT "pantry_operations_household_id_organization_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pantry_operations" ADD CONSTRAINT "pantry_operations_created_by_user_id_user_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE public.pantry_operations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pantry_operations FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT ON public.pantry_operations TO life_app;
--> statement-breakpoint
CREATE POLICY pantry_operation_household_access ON public.pantry_operations TO life_app
USING (public.is_household_member(household_id))
WITH CHECK (public.is_household_member(household_id));
CREATE POLICY pantry_operation_author_insert ON public.pantry_operations AS RESTRICTIVE FOR INSERT TO life_app
WITH CHECK (created_by_user_id = nullif(current_setting('life_os.user_id', true), ''));

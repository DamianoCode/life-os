CREATE TABLE "calendar_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" text,
	"owner_user_id" text NOT NULL,
	"visibility" text NOT NULL,
	"day" date NOT NULL,
	"start_time" time,
	"end_time" time,
	"title" text NOT NULL,
	"location" text,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "calendar_event_visibility" CHECK ("calendar_events"."visibility" IN ('shared', 'private')),
	CONSTRAINT "calendar_event_shared_household" CHECK ("calendar_events"."visibility" = 'private' OR "calendar_events"."household_id" IS NOT NULL),
	CONSTRAINT "calendar_event_day_range" CHECK ("calendar_events"."day" BETWEEN '2000-01-01' AND '2100-12-31'),
	CONSTRAINT "calendar_event_time_order" CHECK ("calendar_events"."end_time" IS NULL OR ("calendar_events"."start_time" IS NOT NULL AND "calendar_events"."end_time" > "calendar_events"."start_time")),
	CONSTRAINT "calendar_event_start_minute" CHECK ("calendar_events"."start_time" < '24:00' AND EXTRACT(SECOND FROM "calendar_events"."start_time") = 0),
	CONSTRAINT "calendar_event_end_minute" CHECK ("calendar_events"."end_time" < '24:00' AND EXTRACT(SECOND FROM "calendar_events"."end_time") = 0),
	CONSTRAINT "calendar_event_title_length" CHECK (char_length("calendar_events"."title") BETWEEN 1 AND 120 AND "calendar_events"."title" !~ '^[[:space:]]|[[:space:]]$'),
	CONSTRAINT "calendar_event_location_length" CHECK (char_length("calendar_events"."location") <= 120),
	CONSTRAINT "calendar_event_note_length" CHECK (char_length("calendar_events"."note") <= 500)
);
--> statement-breakpoint
ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_events_household_id_organization_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_events_owner_user_id_user_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "calendar_events_household_day_idx" ON "calendar_events" USING btree ("household_id","day");--> statement-breakpoint
CREATE INDEX "calendar_events_owner_day_idx" ON "calendar_events" USING btree ("owner_user_id","day");
--> statement-breakpoint
ALTER TABLE public.calendar_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.calendar_events FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON public.calendar_events TO life_app;
GRANT UPDATE (day, start_time, end_time, title, location, note, visibility, updated_at) ON public.calendar_events TO life_app;
--> statement-breakpoint
-- Apply the visibility rule to old and new rows so only the author can make an event private.
CREATE POLICY calendar_event_access ON public.calendar_events TO life_app
USING (
  (visibility = 'shared' AND public.is_household_member(household_id))
  OR (visibility = 'private' AND owner_user_id = nullif(current_setting('life_os.user_id', true), ''))
);
CREATE POLICY calendar_event_create ON public.calendar_events AS RESTRICTIVE FOR INSERT TO life_app
WITH CHECK (
  owner_user_id = nullif(current_setting('life_os.user_id', true), '')
  AND (household_id IS NULL OR public.is_household_member(household_id))
);

-- Repeating events (RRULE subset) and their changed or cancelled occurrences (RECURRENCE-ID, EXDATE).
-- Occurrences themselves are never stored: the server expands the rule for the range being shown.
CREATE TABLE "calendar_event_exceptions" (
	"event_id" uuid NOT NULL,
	"occurrence_day" date NOT NULL,
	"cancelled" boolean NOT NULL,
	"day" date,
	"start_time" time,
	"end_time" time,
	"title" text,
	"location" text,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "calendar_event_exceptions_pk" PRIMARY KEY("event_id","occurrence_day"),
	CONSTRAINT "calendar_event_exception_shape" CHECK (CASE WHEN "calendar_event_exceptions"."cancelled"
    THEN "calendar_event_exceptions"."day" IS NULL AND "calendar_event_exceptions"."start_time" IS NULL AND "calendar_event_exceptions"."end_time" IS NULL AND "calendar_event_exceptions"."title" IS NULL AND "calendar_event_exceptions"."location" IS NULL AND "calendar_event_exceptions"."note" IS NULL
    ELSE "calendar_event_exceptions"."day" IS NOT NULL AND "calendar_event_exceptions"."title" IS NOT NULL END),
	CONSTRAINT "calendar_event_exception_day_range" CHECK ("calendar_event_exceptions"."occurrence_day" BETWEEN '2000-01-01' AND '2100-12-31' AND "calendar_event_exceptions"."day" BETWEEN '2000-01-01' AND '2100-12-31'),
	CONSTRAINT "calendar_event_exception_time_order" CHECK ("calendar_event_exceptions"."end_time" IS NULL OR ("calendar_event_exceptions"."start_time" IS NOT NULL AND "calendar_event_exceptions"."end_time" > "calendar_event_exceptions"."start_time")),
	CONSTRAINT "calendar_event_exception_start_minute" CHECK ("calendar_event_exceptions"."start_time" < '24:00' AND EXTRACT(SECOND FROM "calendar_event_exceptions"."start_time") = 0),
	CONSTRAINT "calendar_event_exception_end_minute" CHECK ("calendar_event_exceptions"."end_time" < '24:00' AND EXTRACT(SECOND FROM "calendar_event_exceptions"."end_time") = 0),
	CONSTRAINT "calendar_event_exception_title_length" CHECK (char_length("calendar_event_exceptions"."title") BETWEEN 1 AND 120 AND "calendar_event_exceptions"."title" !~ '^[[:space:]]|[[:space:]]$'),
	CONSTRAINT "calendar_event_exception_location_length" CHECK (char_length("calendar_event_exceptions"."location") <= 120),
	CONSTRAINT "calendar_event_exception_note_length" CHECK (char_length("calendar_event_exceptions"."note") <= 500)
);
--> statement-breakpoint
ALTER TABLE "calendar_events" ADD COLUMN "repeat_frequency" text;--> statement-breakpoint
ALTER TABLE "calendar_events" ADD COLUMN "repeat_interval" smallint DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "calendar_events" ADD COLUMN "repeat_weekdays" smallint;--> statement-breakpoint
ALTER TABLE "calendar_events" ADD COLUMN "repeat_monthly" text;--> statement-breakpoint
ALTER TABLE "calendar_events" ADD COLUMN "repeat_until" date;--> statement-breakpoint
ALTER TABLE "calendar_events" ADD COLUMN "repeat_count" smallint;--> statement-breakpoint
ALTER TABLE "calendar_event_exceptions" ADD CONSTRAINT "calendar_event_exceptions_event_id_calendar_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."calendar_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "calendar_event_exceptions_day_idx" ON "calendar_event_exceptions" USING btree ("day");--> statement-breakpoint
ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_event_repeat_frequency" CHECK ("calendar_events"."repeat_frequency" IN ('daily', 'weekly', 'monthly', 'yearly'));--> statement-breakpoint
ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_event_repeat_interval" CHECK ("calendar_events"."repeat_interval" BETWEEN 1 AND 99 AND ("calendar_events"."repeat_frequency" IS NOT NULL OR "calendar_events"."repeat_interval" = 1));--> statement-breakpoint
ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_event_repeat_weekdays" CHECK (("calendar_events"."repeat_frequency" IS NOT DISTINCT FROM 'weekly') = ("calendar_events"."repeat_weekdays" IS NOT NULL)
    AND "calendar_events"."repeat_weekdays" BETWEEN 1 AND 127
    AND "calendar_events"."repeat_weekdays" & (1 << (EXTRACT(ISODOW FROM "calendar_events"."day")::int - 1)) <> 0);--> statement-breakpoint
ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_event_repeat_monthly" CHECK (("calendar_events"."repeat_frequency" IS NOT DISTINCT FROM 'monthly') = ("calendar_events"."repeat_monthly" IS NOT NULL)
    AND "calendar_events"."repeat_monthly" IN ('day', 'weekday', 'last_weekday')
    AND ("calendar_events"."repeat_monthly" <> 'last_weekday' OR EXTRACT(MONTH FROM "calendar_events"."day" + 7) <> EXTRACT(MONTH FROM "calendar_events"."day")));--> statement-breakpoint
ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_event_repeat_end" CHECK (("calendar_events"."repeat_until" IS NULL OR "calendar_events"."repeat_count" IS NULL)
    AND ("calendar_events"."repeat_frequency" IS NOT NULL OR ("calendar_events"."repeat_until" IS NULL AND "calendar_events"."repeat_count" IS NULL)));--> statement-breakpoint
ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_event_repeat_until" CHECK ("calendar_events"."repeat_until" BETWEEN "calendar_events"."day" AND '2100-12-31');--> statement-breakpoint
ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_event_repeat_count" CHECK ("calendar_events"."repeat_count" BETWEEN 1 AND 999);--> statement-breakpoint
GRANT UPDATE (repeat_frequency, repeat_interval, repeat_weekdays, repeat_monthly, repeat_until, repeat_count)
  ON public.calendar_events TO life_app;
--> statement-breakpoint
ALTER TABLE public.calendar_event_exceptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.calendar_event_exceptions FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON public.calendar_event_exceptions TO life_app;
GRANT UPDATE (cancelled, day, start_time, end_time, title, location, note, updated_at)
  ON public.calendar_event_exceptions TO life_app;
--> statement-breakpoint
-- An exception is visible and writable exactly when its series is: the subquery runs under the series' own policy
-- (shared events for active members of the household, private ones for their author only).
CREATE POLICY calendar_event_exception_access ON public.calendar_event_exceptions TO life_app
USING (EXISTS (SELECT 1 FROM public.calendar_events event WHERE event.id = event_id))
WITH CHECK (EXISTS (SELECT 1 FROM public.calendar_events event WHERE event.id = event_id));

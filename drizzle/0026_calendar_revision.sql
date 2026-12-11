-- The revision of a series: a stale form (another member split or changed it meanwhile) is refused instead of
-- writing over the newer state. The service raises it with every change of the series and of its exceptions.
ALTER TABLE "calendar_events" ADD COLUMN "revision" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
GRANT UPDATE (revision) ON public.calendar_events TO life_app;

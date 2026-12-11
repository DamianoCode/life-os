-- The day after which a series has no occurrence, so the ICS feed leaves out long-finished series (COUNT rules have no
-- repeat_until) in SQL. The app writes it with every rule (ruleEndDay in src/modules/calendar/recurrence.ts): exact for
-- COUNT, the UNTIL day, or 2100-12-31 without an end. The CHECK makes a write path that forgets it fail loudly.
ALTER TABLE "calendar_events" ADD COLUMN "repeat_end_day" date;--> statement-breakpoint
-- Existing series get a day never earlier than their last occurrence (the feed still checks every series exactly):
-- UNTIL as it is, daily and weekly COUNT from the rule's span, monthly and yearly COUNT (months and years without the
-- day are skipped, so no short formula holds) 2100-12-31. The next save of a series writes the exact day.
-- The table forces RLS also on its owner and its policies are for the app role, so the owner lifts FORCE for the update.
ALTER TABLE public.calendar_events NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
UPDATE public.calendar_events SET repeat_end_day = CASE
  WHEN repeat_until IS NOT NULL THEN repeat_until
  WHEN repeat_count IS NULL THEN DATE '2100-12-31'
  WHEN repeat_frequency = 'daily' THEN LEAST(day + (repeat_count - 1) * repeat_interval, DATE '2100-12-31')
  WHEN repeat_frequency = 'weekly'
    THEN LEAST(day - (EXTRACT(ISODOW FROM day)::int - 1) + (repeat_count - 1) * repeat_interval * 7 + 6, DATE '2100-12-31')
  ELSE DATE '2100-12-31'
END
WHERE repeat_frequency IS NOT NULL;--> statement-breakpoint
ALTER TABLE public.calendar_events FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "calendar_events_repeat_end_day_idx" ON "calendar_events" USING btree ("repeat_end_day");--> statement-breakpoint
ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_event_repeat_end_day" CHECK (("calendar_events"."repeat_frequency" IS NULL) = ("calendar_events"."repeat_end_day" IS NULL)
    AND "calendar_events"."repeat_end_day" BETWEEN "calendar_events"."day" AND '2100-12-31');--> statement-breakpoint
GRANT UPDATE (repeat_end_day) ON public.calendar_events TO life_app;

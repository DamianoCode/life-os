-- Notifications (Web Push): browsers, settings, the queue, reminders of tasks and events. New columns are empty for existing
-- rows and an app version from before this migration keeps working (it sends nothing).
CREATE TABLE "notification_settings" (
	"user_id" text PRIMARY KEY NOT NULL,
	"muted_kinds" text[] DEFAULT '{}'::text[] NOT NULL,
	"digest_time" time DEFAULT '07:30' NOT NULL,
	"digest_set_at" timestamp with time zone DEFAULT now() NOT NULL,
	"quiet_from" time DEFAULT '22:00',
	"quiet_to" time DEFAULT '07:00',
	"hide_content" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notification_settings_quiet" CHECK (("notification_settings"."quiet_from" IS NULL) = ("notification_settings"."quiet_to" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "push_deliveries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"subscription_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"key" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" smallint DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "push_deliveries_key_unique" UNIQUE("subscription_id","key"),
	CONSTRAINT "push_delivery_status" CHECK ("push_deliveries"."status" IN ('pending', 'sent', 'dropped')),
	CONSTRAINT "push_delivery_key_length" CHECK (char_length("push_deliveries"."key") BETWEEN 3 AND 200)
);
--> statement-breakpoint
CREATE TABLE "push_subscriptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"session_id" text NOT NULL,
	"endpoint" text NOT NULL,
	"p256dh" text NOT NULL,
	"auth" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "push_subscriptions_session_unique" UNIQUE("session_id"),
	CONSTRAINT "push_subscriptions_endpoint_unique" UNIQUE("endpoint"),
	CONSTRAINT "push_subscription_endpoint" CHECK ("push_subscriptions"."endpoint" ~ '^https://' AND char_length("push_subscriptions"."endpoint") <= 1000),
	CONSTRAINT "push_subscription_keys" CHECK ("push_subscriptions"."p256dh" ~ '^[A-Za-z0-9_-]{87}$' AND "push_subscriptions"."auth" ~ '^[A-Za-z0-9_-]{22}$')
);
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "assigned_by_user_id" text;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "assigned_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "reminder_minutes" smallint;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "scheduled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "calendar_event_exceptions" ADD COLUMN "scheduled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "calendar_events" ADD COLUMN "reminder_minutes" smallint;--> statement-breakpoint
ALTER TABLE "calendar_events" ADD COLUMN "scheduled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "notification_settings" ADD CONSTRAINT "notification_settings_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "push_deliveries" ADD CONSTRAINT "push_deliveries_subscription_id_push_subscriptions_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "public"."push_subscriptions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "push_deliveries" ADD CONSTRAINT "push_deliveries_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "push_subscriptions" ADD CONSTRAINT "push_subscriptions_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "push_subscriptions" ADD CONSTRAINT "push_subscriptions_session_id_session_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."session"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "push_deliveries_pending_idx" ON "push_deliveries" USING btree ("user_id","next_attempt_at") WHERE "push_deliveries"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "push_deliveries_age_idx" ON "push_deliveries" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "push_subscriptions_user_idx" ON "push_subscriptions" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_assigned_by_user_id_user_id_fk" FOREIGN KEY ("assigned_by_user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "task_reminder_minutes" CHECK ("tasks"."reminder_minutes" BETWEEN -1 AND 10080);--> statement-breakpoint
ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_event_reminder_minutes" CHECK ("calendar_events"."reminder_minutes" BETWEEN -1 AND 10080);
--> statement-breakpoint
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.push_subscriptions FORCE ROW LEVEL SECURITY;
ALTER TABLE public.notification_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_settings FORCE ROW LEVEL SECURITY;
ALTER TABLE public.push_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.push_deliveries FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON public.push_subscriptions, public.push_deliveries TO life_app;
GRANT UPDATE (session_id, p256dh, auth, seen_at) ON public.push_subscriptions TO life_app;
GRANT UPDATE (status, attempts, next_attempt_at) ON public.push_deliveries TO life_app;
GRANT SELECT, INSERT ON public.notification_settings TO life_app;
GRANT UPDATE (muted_kinds, digest_time, digest_set_at, quiet_from, quiet_to, hide_content, updated_at) ON public.notification_settings TO life_app;
GRANT UPDATE (reminder_minutes) ON public.tasks, public.calendar_events TO life_app;
--> statement-breakpoint
-- Everything here is one person's own: browsers, settings and the queue. The background sender works as that person too.
CREATE POLICY push_subscription_owner ON public.push_subscriptions TO life_app
USING (user_id = nullif(current_setting('life_os.user_id', true), ''))
WITH CHECK (user_id = nullif(current_setting('life_os.user_id', true), ''));
CREATE POLICY notification_settings_owner ON public.notification_settings TO life_app
USING (user_id = nullif(current_setting('life_os.user_id', true), ''))
WITH CHECK (user_id = nullif(current_setting('life_os.user_id', true), ''));
CREATE POLICY push_delivery_read ON public.push_deliveries FOR SELECT TO life_app
USING (user_id = nullif(current_setting('life_os.user_id', true), ''));
CREATE POLICY push_delivery_create ON public.push_deliveries FOR INSERT TO life_app
WITH CHECK (
  user_id = nullif(current_setting('life_os.user_id', true), '')
  AND EXISTS (SELECT 1 FROM public.push_subscriptions AS s WHERE s.id = push_deliveries.subscription_id)
);
CREATE POLICY push_delivery_update ON public.push_deliveries FOR UPDATE TO life_app
USING (user_id = nullif(current_setting('life_os.user_id', true), ''))
WITH CHECK (user_id = nullif(current_setting('life_os.user_id', true), ''));
-- Only old rows can go: a younger one still stands between a notification and its second copy.
CREATE POLICY push_delivery_cleanup ON public.push_deliveries FOR DELETE TO life_app
USING (user_id = nullif(current_setting('life_os.user_id', true), '') AND created_at < now() - interval '3 days');
--> statement-breakpoint
-- The two functions below run as the tables' owner, which FORCE ROW LEVEL SECURITY also restricts (as in 0027).
CREATE POLICY push_subscription_lookup ON public.push_subscriptions FOR SELECT TO life_migration USING (true);
CREATE POLICY push_subscription_release ON public.push_subscriptions FOR DELETE TO life_migration USING (true);
--> statement-breakpoint
-- The only thing the background sender learns without being anyone: which accounts have a browser to send to, while the
-- session it was turned on in is valid. What to send is then read as each of them, under RLS.
-- Better Auth keeps expires_at in UTC without a time zone.
CREATE FUNCTION public.push_recipients()
RETURNS TABLE (user_id text, subscription_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER ROWS 20
SET search_path = pg_catalog
AS $$
  SELECT p.user_id, p.id
  FROM public.push_subscriptions AS p
  JOIN public.session AS s ON s.id = p.session_id AND s.user_id = p.user_id
  WHERE s.expires_at > (now() AT TIME ZONE 'UTC');
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.push_recipients() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.push_recipients() TO life_app;
--> statement-breakpoint
-- A browser now used by another account stops getting the previous one's notifications. The address and both keys together
-- prove that the request comes from that browser.
CREATE FUNCTION public.release_push_endpoint(p_endpoint text, p_p256dh text, p_auth text)
RETURNS void
LANGUAGE sql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  DELETE FROM public.push_subscriptions AS p
  WHERE p.endpoint = p_endpoint AND p.p256dh = p_p256dh AND p.auth = p_auth
    AND p.user_id <> nullif(current_setting('life_os.user_id', true), '');
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.release_push_endpoint(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.release_push_endpoint(text, text, text) TO life_app;
--> statement-breakpoint
-- What a task's notifications start from. In the database, so that an app version from before this migration keeps it too.
-- Runs after `task_details` (triggers go by name), which may still change the time.
CREATE FUNCTION public.set_task_notices()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
DECLARE
  v_previous record;
  v_same_person boolean := false;
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.scheduled_at := now();
    IF NEW.series_id IS NOT NULL AND NEW.previous_task_id IS NOT NULL THEN
      SELECT t.reminder_minutes, t.assigned_user_id INTO v_previous
      FROM public.tasks AS t WHERE t.id = NEW.previous_task_id AND t.series_id = NEW.series_id;
      IF FOUND THEN
        NEW.reminder_minutes := coalesce(NEW.reminder_minutes, v_previous.reminder_minutes);
        -- The next occurrence of the same person's task is no news; a turn passed on is.
        v_same_person := v_previous.assigned_user_id IS NOT DISTINCT FROM NEW.assigned_user_id;
      END IF;
    END IF;
  ELSE
    IF NEW.planned_for IS DISTINCT FROM OLD.planned_for OR NEW.planned_time IS DISTINCT FROM OLD.planned_time
       OR NEW.reminder_minutes IS DISTINCT FROM OLD.reminder_minutes THEN
      NEW.scheduled_at := now();
    END IF;
    IF NEW.assigned_user_id IS NOT DISTINCT FROM OLD.assigned_user_id THEN
      NEW.assigned_at := OLD.assigned_at;
      NEW.assigned_by_user_id := OLD.assigned_by_user_id;
      RETURN NEW;
    END IF;
  END IF;
  IF NEW.assigned_user_id IS NULL OR v_same_person THEN
    NEW.assigned_at := NULL;
    NEW.assigned_by_user_id := NULL;
  ELSE
    NEW.assigned_at := now();
    NEW.assigned_by_user_id := nullif(current_setting('life_os.user_id', true), '');
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER task_notices
BEFORE INSERT OR UPDATE OF planned_for, planned_time, reminder_minutes, assigned_user_id, assigned_by_user_id, assigned_at ON public.tasks
FOR EACH ROW EXECUTE FUNCTION public.set_task_notices();
--> statement-breakpoint
CREATE FUNCTION public.set_scheduled_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  NEW.scheduled_at := now();
  RETURN NEW;
END;
$$;
CREATE TRIGGER calendar_event_schedule_new BEFORE INSERT ON public.calendar_events
FOR EACH ROW EXECUTE FUNCTION public.set_scheduled_at();
CREATE TRIGGER calendar_event_schedule BEFORE UPDATE ON public.calendar_events
FOR EACH ROW WHEN (
  (OLD.day, OLD.start_time, OLD.reminder_minutes, OLD.repeat_frequency, OLD.repeat_interval, OLD.repeat_weekdays, OLD.repeat_monthly)
  IS DISTINCT FROM
  (NEW.day, NEW.start_time, NEW.reminder_minutes, NEW.repeat_frequency, NEW.repeat_interval, NEW.repeat_weekdays, NEW.repeat_monthly)
) EXECUTE FUNCTION public.set_scheduled_at();
CREATE TRIGGER calendar_event_exception_schedule_new BEFORE INSERT ON public.calendar_event_exceptions
FOR EACH ROW EXECUTE FUNCTION public.set_scheduled_at();
CREATE TRIGGER calendar_event_exception_schedule BEFORE UPDATE ON public.calendar_event_exceptions
FOR EACH ROW WHEN ((OLD.day, OLD.start_time) IS DISTINCT FROM (NEW.day, NEW.start_time))
EXECUTE FUNCTION public.set_scheduled_at();

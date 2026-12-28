-- Recurring tasks. task_series holds only the repeat; its occurrences are ordinary rows of tasks, at most one of them open.
-- Every new column of tasks is empty for existing tasks, and an app version from before this migration keeps working:
-- it completes an occurrence without creating the next one, which the newer version then does on its next read.
CREATE TABLE "task_series" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"task_list_id" uuid NOT NULL,
	"repeat_mode" text NOT NULL,
	"start_day" date,
	"repeat_frequency" text NOT NULL,
	"repeat_interval" smallint DEFAULT 1 NOT NULL,
	"repeat_weekdays" smallint,
	"repeat_monthly" text,
	"repeat_until" date,
	"repeat_count" smallint,
	"ended_at" timestamp with time zone,
	"created_by_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "task_series_id_list_unique" UNIQUE("id","task_list_id"),
	CONSTRAINT "task_series_mode" CHECK ("task_series"."repeat_mode" IN ('calendar', 'completion')
    AND ("task_series"."repeat_mode" = 'calendar') = ("task_series"."start_day" IS NOT NULL)),
	CONSTRAINT "task_series_frequency" CHECK ("task_series"."repeat_frequency" IN ('daily', 'weekly', 'monthly', 'yearly')
    AND ("task_series"."repeat_mode" = 'calendar' OR "task_series"."repeat_frequency" <> 'yearly')),
	CONSTRAINT "task_series_interval" CHECK ("task_series"."repeat_interval" BETWEEN 1 AND 99),
	CONSTRAINT "task_series_start_day" CHECK ("task_series"."start_day" BETWEEN '2000-01-01' AND '2100-12-31'),
	CONSTRAINT "task_series_weekdays" CHECK (("task_series"."repeat_mode" = 'calendar' AND "task_series"."repeat_frequency" = 'weekly') = ("task_series"."repeat_weekdays" IS NOT NULL)
    AND "task_series"."repeat_weekdays" BETWEEN 1 AND 127
    AND "task_series"."repeat_weekdays" & (1 << (EXTRACT(ISODOW FROM "task_series"."start_day")::int - 1)) <> 0),
	CONSTRAINT "task_series_monthly" CHECK (("task_series"."repeat_mode" = 'calendar' AND "task_series"."repeat_frequency" = 'monthly') = ("task_series"."repeat_monthly" IS NOT NULL)
    AND "task_series"."repeat_monthly" IN ('day', 'weekday', 'last_weekday')
    AND ("task_series"."repeat_monthly" <> 'last_weekday' OR EXTRACT(MONTH FROM "task_series"."start_day" + 7) <> EXTRACT(MONTH FROM "task_series"."start_day"))),
	CONSTRAINT "task_series_end" CHECK (("task_series"."repeat_until" IS NULL OR "task_series"."repeat_count" IS NULL)
    AND ("task_series"."repeat_mode" = 'calendar' OR ("task_series"."repeat_until" IS NULL AND "task_series"."repeat_count" IS NULL))
    AND "task_series"."repeat_until" BETWEEN "task_series"."start_day" AND '2100-12-31'
    AND "task_series"."repeat_count" BETWEEN 1 AND 999)
);
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "completed_by_user_id" text;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "series_id" uuid;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "series_day" date;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "previous_task_id" uuid;--> statement-breakpoint
ALTER TABLE "task_series" ADD CONSTRAINT "task_series_task_list_id_task_lists_id_fk" FOREIGN KEY ("task_list_id") REFERENCES "public"."task_lists"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_series" ADD CONSTRAINT "task_series_created_by_user_id_user_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "task_series_list_idx" ON "task_series" USING btree ("task_list_id");--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_completed_by_user_id_user_id_fk" FOREIGN KEY ("completed_by_user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_previous_task_id_tasks_id_fk" FOREIGN KEY ("previous_task_id") REFERENCES "public"."tasks"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- "Całe powtarzanie" deletes the series: its completed tasks stay in their list as ordinary ones.
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_series_fk" FOREIGN KEY ("series_id","task_list_id") REFERENCES "public"."task_series"("id","task_list_id") ON DELETE SET NULL ("series_id") ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tasks_list_completed_idx" ON "tasks" USING btree ("task_list_id","completed_at");--> statement-breakpoint
CREATE INDEX "tasks_series_completed_idx" ON "tasks" USING btree ("series_id","completed_at");--> statement-breakpoint
CREATE UNIQUE INDEX "tasks_series_open_unique" ON "tasks" USING btree ("series_id") WHERE "tasks"."status" <> 'DONE';--> statement-breakpoint
CREATE UNIQUE INDEX "tasks_previous_task_unique" ON "tasks" USING btree ("previous_task_id");--> statement-breakpoint
ALTER TABLE public.task_series ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_series FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON public.task_series TO life_app;
GRANT UPDATE (repeat_mode, start_day, repeat_frequency, repeat_interval, repeat_weekdays, repeat_monthly, repeat_until, repeat_count, ended_at, updated_at)
  ON public.task_series TO life_app;
GRANT UPDATE (series_id, series_day) ON public.tasks TO life_app;
--> statement-breakpoint
-- A series is visible and writable exactly when its list is, like a task: the subquery runs under the list's own policy.
CREATE POLICY task_series_read ON public.task_series FOR SELECT TO life_app
USING (EXISTS (SELECT 1 FROM public.task_lists WHERE task_lists.id = task_series.task_list_id));
CREATE POLICY task_series_create ON public.task_series FOR INSERT TO life_app
WITH CHECK (
  created_by_user_id = nullif(current_setting('life_os.user_id', true), '')
  AND EXISTS (SELECT 1 FROM public.task_lists WHERE task_lists.id = task_series.task_list_id)
);
CREATE POLICY task_series_update ON public.task_series FOR UPDATE TO life_app
USING (EXISTS (SELECT 1 FROM public.task_lists WHERE task_lists.id = task_series.task_list_id))
WITH CHECK (EXISTS (SELECT 1 FROM public.task_lists WHERE task_lists.id = task_series.task_list_id));
CREATE POLICY task_series_delete ON public.task_series FOR DELETE TO life_app
USING (EXISTS (SELECT 1 FROM public.task_lists WHERE task_lists.id = task_series.task_list_id));
--> statement-breakpoint
-- Who completed a task is always the current principal, whatever the statement says (also from an older app version).
CREATE FUNCTION public.set_task_completed_by()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  IF NEW.status <> 'DONE' THEN
    NEW.completed_by_user_id := NULL;
  ELSIF TG_OP = 'UPDATE' AND OLD.status = 'DONE' THEN
    NEW.completed_by_user_id := OLD.completed_by_user_id;
  ELSE
    NEW.completed_by_user_id := nullif(current_setting('life_os.user_id', true), '');
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER task_completed_by
BEFORE INSERT OR UPDATE OF status, completed_by_user_id ON public.tasks
FOR EACH ROW EXECUTE FUNCTION public.set_task_completed_by();
--> statement-breakpoint
-- The last completion of an accessible series. The name only in a household the reader belongs to, and only of a person
-- who still belongs to it. The tables' own policies apply to the function's owner too (FORCE RLS, see 0011).
CREATE FUNCTION public.read_task_series_last_completion(p_series_id uuid)
RETURNS TABLE (completed_at timestamptz, name text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  SELECT t.completed_at, (
    SELECT u.name FROM public.member AS m JOIN public."user" AS u ON u.id = m.user_id
    WHERE m.organization_id = l.household_id AND m.user_id = t.completed_by_user_id
      AND public.is_household_member(l.household_id)
  )
  FROM public.tasks AS t
  JOIN public.task_lists AS l ON l.id = t.task_list_id
  WHERE t.series_id = p_series_id AND t.status = 'DONE'
  ORDER BY t.completed_at DESC
  LIMIT 1;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.read_task_series_last_completion(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.read_task_series_last_completion(uuid) TO life_app;

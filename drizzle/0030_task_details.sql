-- Details of tasks: a time, a note, steps ("podpunkty") and turns ("na zmianę") in a shared series.
-- New columns are empty for existing tasks and an app version from before this migration keeps working.
CREATE TABLE "task_series_people" (
	"series_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"position" smallint NOT NULL,
	CONSTRAINT "task_series_people_pk" PRIMARY KEY("series_id","user_id"),
	CONSTRAINT "task_series_people_position_unique" UNIQUE("series_id","position"),
	CONSTRAINT "task_series_people_position" CHECK ("task_series_people"."position" BETWEEN 0 AND 49)
);
--> statement-breakpoint
CREATE TABLE "task_steps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"task_id" uuid NOT NULL,
	"position" smallint NOT NULL,
	"title" text NOT NULL,
	"done" boolean DEFAULT false NOT NULL,
	-- Checked after the whole statement, so one UPDATE may swap or shift positions.
	CONSTRAINT "task_steps_position_unique" UNIQUE("task_id","position") DEFERRABLE INITIALLY IMMEDIATE,
	CONSTRAINT "task_step_position" CHECK ("task_steps"."position" BETWEEN 0 AND 49),
	CONSTRAINT "task_step_title_length" CHECK (char_length(btrim("task_steps"."title")) BETWEEN 1 AND 160)
);
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "planned_time" time;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "note" text;--> statement-breakpoint
ALTER TABLE "task_series_people" ADD CONSTRAINT "task_series_people_series_id_task_series_id_fk" FOREIGN KEY ("series_id") REFERENCES "public"."task_series"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_series_people" ADD CONSTRAINT "task_series_people_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_steps" ADD CONSTRAINT "task_steps_task_id_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "task_planned_time" CHECK ("tasks"."planned_time" IS NULL OR ("tasks"."planned_for" IS NOT NULL
    AND "tasks"."planned_time" < '24:00' AND EXTRACT(SECOND FROM "tasks"."planned_time") = 0));--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "task_note_length" CHECK (char_length("tasks"."note") BETWEEN 1 AND 2000 AND btrim("tasks"."note") <> '');
--> statement-breakpoint
ALTER TABLE public.task_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_steps FORCE ROW LEVEL SECURITY;
ALTER TABLE public.task_series_people ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_series_people FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT UPDATE (planned_time, note) ON public.tasks TO life_app;
GRANT SELECT, INSERT, DELETE ON public.task_steps, public.task_series_people TO life_app;
GRANT UPDATE (position, title, done) ON public.task_steps TO life_app;
--> statement-breakpoint
-- A step is visible and writable exactly when its task is: the subquery runs under the task's own policy.
CREATE POLICY task_step_read ON public.task_steps FOR SELECT TO life_app
USING (EXISTS (SELECT 1 FROM public.tasks WHERE tasks.id = task_steps.task_id));
CREATE POLICY task_step_create ON public.task_steps FOR INSERT TO life_app
WITH CHECK (EXISTS (SELECT 1 FROM public.tasks WHERE tasks.id = task_steps.task_id));
CREATE POLICY task_step_update ON public.task_steps FOR UPDATE TO life_app
USING (EXISTS (SELECT 1 FROM public.tasks WHERE tasks.id = task_steps.task_id))
WITH CHECK (EXISTS (SELECT 1 FROM public.tasks WHERE tasks.id = task_steps.task_id));
CREATE POLICY task_step_delete ON public.task_steps FOR DELETE TO life_app
USING (EXISTS (SELECT 1 FROM public.tasks WHERE tasks.id = task_steps.task_id));
--> statement-breakpoint
-- The same for the people of a series. The SECURITY DEFINER functions below read both tables under FORCE RLS (see 0011).
ALTER POLICY task_series_read ON public.task_series TO life_app, life_migration;
CREATE POLICY task_series_people_read ON public.task_series_people FOR SELECT TO life_app, life_migration
USING (EXISTS (SELECT 1 FROM public.task_series WHERE task_series.id = task_series_people.series_id));
CREATE POLICY task_series_people_create ON public.task_series_people FOR INSERT TO life_app
WITH CHECK (EXISTS (SELECT 1 FROM public.task_series WHERE task_series.id = task_series_people.series_id));
CREATE POLICY task_series_people_delete ON public.task_series_people FOR DELETE TO life_app
USING (EXISTS (SELECT 1 FROM public.task_series WHERE task_series.id = task_series_people.series_id));
--> statement-breakpoint
-- Only active members of the series' household take turns, as with check_task_assignee (and under its constraint name).
CREATE FUNCTION public.check_task_series_person()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
BEGIN
  -- Lock the membership so a concurrent removal has a definite order.
  PERFORM 1
  FROM public.task_series AS s
  JOIN public.task_lists AS l ON l.id = s.task_list_id
  JOIN public.member AS m ON m.organization_id = l.household_id AND m.user_id = NEW.user_id
  WHERE s.id = NEW.series_id
  FOR KEY SHARE OF m;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Zadanie na zmianę mogą dzielić tylko aktywni domownicy.'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'task_assignee_active_household_member';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.check_task_series_person() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_task_series_person() TO life_app;
CREATE TRIGGER task_series_person_check
BEFORE INSERT ON public.task_series_people
FOR EACH ROW EXECUTE FUNCTION public.check_task_series_person();
--> statement-breakpoint
-- The turns of an accessible shared series with names, also of people who have left the household.
CREATE FUNCTION public.read_task_series_people(p_series_id uuid)
RETURNS TABLE (user_id text, name text, is_active boolean, queue_position smallint)
LANGUAGE sql STABLE SECURITY DEFINER ROWS 2
SET search_path = pg_catalog
AS $$
  SELECT p.user_id, u.name, EXISTS (
    SELECT 1 FROM public.member AS m WHERE m.organization_id = l.household_id AND m.user_id = p.user_id
  ), p.position
  FROM public.task_series_people AS p
  JOIN public.task_series AS s ON s.id = p.series_id
  JOIN public.task_lists AS l ON l.id = s.task_list_id
  JOIN public."user" AS u ON u.id = p.user_id
  WHERE p.series_id = p_series_id AND public.is_household_member(l.household_id)
  ORDER BY p.position;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.read_task_series_people(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.read_task_series_people(uuid) TO life_app;
-- These two return at most one row. The default guess of 1000 each, multiplied in the task list's query, made PostgreSQL
-- compile the plan (JIT, about 0.3 s) for every reading of a few tasks.
ALTER FUNCTION public.read_task_assignee(uuid) ROWS 1;
ALTER FUNCTION public.read_task_series_last_completion(uuid) ROWS 1;
--> statement-breakpoint
-- The next occurrence takes over the time, the note and the steps from the one before it. In the database, so that an
-- app version from before this migration (a rolled back deployment) does not lose them when it continues a series.
-- A time never stays without its day, whichever version clears the day.
CREATE FUNCTION public.set_task_details()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
DECLARE
  v_previous record;
BEGIN
  IF TG_OP = 'INSERT' AND NEW.series_id IS NOT NULL AND NEW.previous_task_id IS NOT NULL THEN
    SELECT t.planned_time, t.note INTO v_previous
    FROM public.tasks AS t WHERE t.id = NEW.previous_task_id AND t.series_id = NEW.series_id;
    IF FOUND THEN
      NEW.planned_time := coalesce(NEW.planned_time, v_previous.planned_time);
      NEW.note := coalesce(NEW.note, v_previous.note);
    END IF;
  END IF;
  IF NEW.planned_for IS NULL THEN
    NEW.planned_time := NULL;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER task_details
BEFORE INSERT OR UPDATE OF planned_for, planned_time ON public.tasks
FOR EACH ROW EXECUTE FUNCTION public.set_task_details();
--> statement-breakpoint
CREATE FUNCTION public.continue_task_steps()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  INSERT INTO public.task_steps (task_id, position, title)
  SELECT NEW.id, s.position, s.title
  FROM public.task_steps AS s JOIN public.tasks AS t ON t.id = s.task_id
  WHERE t.id = NEW.previous_task_id AND t.series_id = NEW.series_id;
  RETURN NULL;
END;
$$;
CREATE TRIGGER task_steps_continue
AFTER INSERT ON public.tasks
FOR EACH ROW WHEN (NEW.series_id IS NOT NULL AND NEW.previous_task_id IS NOT NULL)
EXECUTE FUNCTION public.continue_task_steps();

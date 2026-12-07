ALTER TABLE "tasks" ADD COLUMN "assigned_user_id" text;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_assigned_user_id_user_id_fk" FOREIGN KEY ("assigned_user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
GRANT UPDATE (title, planned_for, assigned_user_id) ON public.tasks TO life_app;
GRANT DELETE ON public.tasks TO life_app;
--> statement-breakpoint
ALTER POLICY task_update_status ON public.tasks RENAME TO task_update;
CREATE POLICY task_delete ON public.tasks FOR DELETE TO life_app
USING (EXISTS (SELECT 1 FROM public.task_lists WHERE task_lists.id = tasks.task_list_id));
--> statement-breakpoint
-- Keep the same visibility for the owner of the SECURITY DEFINER functions under FORCE RLS.
ALTER POLICY task_list_read ON public.task_lists TO life_app, life_migration;
ALTER POLICY task_read ON public.tasks TO life_app, life_migration;
--> statement-breakpoint
-- The trigger compares OLD and NEW so an existing assignment can survive membership removal.
CREATE FUNCTION public.check_task_assignee()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_household text;
BEGIN
  IF NEW.assigned_user_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.assigned_user_id IS NOT DISTINCT FROM OLD.assigned_user_id
       AND NEW.task_list_id = OLD.task_list_id THEN
      RETURN NEW;
    END IF;
  END IF;

  SELECT l.household_id INTO v_household FROM public.task_lists AS l WHERE l.id = NEW.task_list_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Lista zadań jest niedostępna.' USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_household IS NOT NULL THEN
    -- Lock membership rows so a concurrent removal and assignment have a definite order.
    PERFORM 1 FROM public.member AS m
    WHERE m.organization_id = v_household
      AND m.user_id = nullif(current_setting('life_os.user_id', true), '')
    FOR KEY SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Lista zadań jest niedostępna.' USING ERRCODE = 'insufficient_privilege';
    END IF;

    PERFORM 1 FROM public.member AS m
    WHERE m.organization_id = v_household AND m.user_id = NEW.assigned_user_id
    FOR KEY SHARE;
    IF FOUND THEN
      RETURN NEW;
    END IF;
  END IF;

  RAISE EXCEPTION 'Zadanie wspólne można przypisać tylko aktywnemu domownikowi.'
    USING ERRCODE = 'check_violation', CONSTRAINT = 'task_assignee_active_household_member';
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.check_task_assignee() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_task_assignee() TO life_app;
CREATE TRIGGER task_assignee_check
BEFORE INSERT OR UPDATE OF assigned_user_id, task_list_id ON public.tasks
FOR EACH ROW EXECUTE FUNCTION public.check_task_assignee();
--> statement-breakpoint
-- Read the name only through an accessible task, including assignments to former members.
CREATE FUNCTION public.read_task_assignee(p_task_id uuid)
RETURNS TABLE (name text, is_active boolean)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  SELECT u.name, EXISTS (
    SELECT 1 FROM public.member AS m
    WHERE m.organization_id = l.household_id AND m.user_id = t.assigned_user_id
  )
  FROM public.tasks AS t
  JOIN public.task_lists AS l ON l.id = t.task_list_id
  JOIN public."user" AS u ON u.id = t.assigned_user_id
  WHERE t.id = p_task_id AND public.is_household_member(l.household_id);
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.read_task_assignee(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.read_task_assignee(uuid) TO life_app;

GRANT SELECT, INSERT, UPDATE, DELETE
  ON public."user", public.session, public.account, public.verification,
     public.organization, public.member, public.invitation
  TO life_auth;
--> statement-breakpoint
-- Read only the current principal's membership without exposing auth rows to life_app.
CREATE FUNCTION public.is_household_member(organization text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.member AS m
    WHERE m.organization_id = organization
      AND m.user_id = nullif(current_setting('life_os.user_id', true), '')
  );
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.is_household_member(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.is_household_member(text) TO life_app;
--> statement-breakpoint
ALTER TABLE public.task_lists ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.task_lists FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.tasks FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT ON public.task_lists, public.tasks TO life_app;
--> statement-breakpoint
GRANT UPDATE (status, completed_at, updated_at) ON public.tasks TO life_app;
--> statement-breakpoint
CREATE POLICY task_list_read ON public.task_lists FOR SELECT TO life_app
USING (
  owner_user_id = nullif(current_setting('life_os.user_id', true), '')
  OR public.is_household_member(household_id)
);
--> statement-breakpoint
CREATE POLICY task_list_create ON public.task_lists FOR INSERT TO life_app
WITH CHECK (
  created_by_user_id = nullif(current_setting('life_os.user_id', true), '')
  AND (
    owner_user_id = nullif(current_setting('life_os.user_id', true), '')
    OR public.is_household_member(household_id)
  )
);
--> statement-breakpoint
CREATE POLICY task_read ON public.tasks FOR SELECT TO life_app
USING (EXISTS (SELECT 1 FROM public.task_lists WHERE task_lists.id = tasks.task_list_id));
--> statement-breakpoint
CREATE POLICY task_create ON public.tasks FOR INSERT TO life_app
WITH CHECK (
  created_by_user_id = nullif(current_setting('life_os.user_id', true), '')
  AND status = 'TODO'
  AND EXISTS (SELECT 1 FROM public.task_lists WHERE task_lists.id = tasks.task_list_id)
);
--> statement-breakpoint
CREATE POLICY task_update_status ON public.tasks FOR UPDATE TO life_app
USING (EXISTS (SELECT 1 FROM public.task_lists WHERE task_lists.id = tasks.task_list_id))
WITH CHECK (EXISTS (SELECT 1 FROM public.task_lists WHERE task_lists.id = tasks.task_list_id));

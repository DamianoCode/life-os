-- Who may read stays exactly as it was. The same rule written as a set (`current_household_ids`, 0035) is asked once per
-- query; `is_household_member(household_id)` was asked once per row, which took most of the time of a search through
-- thousands of expenses and recipes. Only USING changes: the checks on writing (WITH CHECK) keep their form.
ALTER POLICY expense_read ON public.expenses
USING (household_id = ANY (ARRAY(SELECT public.current_household_ids())));
--> statement-breakpoint
ALTER POLICY recipe_household_access ON public.recipes
USING (household_id = ANY (ARRAY(SELECT public.current_household_ids())));
--> statement-breakpoint
ALTER POLICY meal_plan_household_access ON public.meal_plan_entries
USING (household_id = ANY (ARRAY(SELECT public.current_household_ids())));
--> statement-breakpoint
ALTER POLICY calendar_event_access ON public.calendar_events
USING (
  (visibility = 'shared' AND household_id = ANY (ARRAY(SELECT public.current_household_ids())))
  OR (visibility = 'private' AND owner_user_id = nullif(current_setting('life_os.user_id', true), ''))
);

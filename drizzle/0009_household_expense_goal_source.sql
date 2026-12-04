-- Goal-funded purchases are stored as savings goal events, which life_app cannot read directly.
-- Expose only the link between a purchase and the goal title, for active members of the household.
CREATE FUNCTION public.read_household_expense_goals(p_household text, p_from date, p_until date)
RETURNS TABLE (expense_id uuid, goal_title text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  SELECT e.expense_id, g.title
  FROM public.savings_goal_events AS e
  JOIN public.savings_goals AS g ON g.household_id = e.household_id AND g.id = e.goal_id
  JOIN public.expenses AS x ON x.household_id = e.household_id AND x.id = e.expense_id
  WHERE public.is_household_member(p_household) AND e.household_id = p_household
    AND e.kind = 'purchase' AND x.expense_date >= p_from AND x.expense_date < p_until;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.read_household_expense_goals(text, date, date) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.read_household_expense_goals(text, date, date) TO life_app;

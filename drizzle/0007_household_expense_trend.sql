-- Net expense movements per month and category for one household. A purchase counts on its purchase date,
-- a refund on its refund date and a cancellation on its own adjustment date, which equals the purchase date.
-- The month view applies the same rule, so both read identical net amounts. Rows are empty without membership.
CREATE FUNCTION public.read_household_expense_trend(p_household text, p_from date, p_until date)
RETURNS TABLE (month text, category public.budget_category, amount_minor numeric)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  WITH movements AS (
    SELECT e.expense_date AS movement_date, e.category, e.amount_minor::numeric AS amount_minor
    FROM public.expenses AS e
    WHERE e.household_id = p_household AND e.expense_date >= p_from AND e.expense_date < p_until
    UNION ALL
    SELECT j.adjustment_date, e.category, -l.credit_minor::numeric
    FROM public.journal_entries AS j
    JOIN public.expenses AS e ON e.household_id = j.household_id AND e.id = j.expense_id
    JOIN public.journal_lines AS l ON l.household_id = j.household_id AND l.entry_id = j.id
    WHERE j.household_id = p_household AND j.adjustment_date IS NOT NULL
      AND j.adjustment_date >= p_from AND j.adjustment_date < p_until
      AND l.account_key = 'expense' AND l.credit_minor > 0
  )
  SELECT to_char(m.movement_date, 'YYYY-MM'), m.category, sum(m.amount_minor)
  FROM movements AS m
  WHERE public.is_household_member(p_household)
  GROUP BY 1, 2
  ORDER BY 1, 2;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.read_household_expense_trend(text, date, date) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.read_household_expense_trend(text, date, date) TO life_app;

-- Expenses keep the payer's display name for history. The payer's identity lives in the purchase's journal line
-- (account `member:<user id>`); expose only that link, for active members, so two people with one name stay apart.
CREATE FUNCTION public.read_household_expense_payers(p_household text, p_expense_ids uuid[])
RETURNS TABLE (expense_id uuid, payer_user_id text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  SELECT e.expense_id, substr(l.account_key, length('member:') + 1)
  FROM public.journal_entries AS e
  JOIN public.journal_lines AS l ON l.household_id = e.household_id AND l.entry_id = e.id
  WHERE public.is_household_member(p_household) AND e.household_id = p_household
    AND e.kind = 'purchase' AND e.expense_id = ANY (p_expense_ids)
    AND l.account_key LIKE 'member:%';
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.read_household_expense_payers(text, uuid[]) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.read_household_expense_payers(text, uuid[]) TO life_app;

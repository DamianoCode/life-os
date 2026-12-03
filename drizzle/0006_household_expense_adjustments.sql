ALTER TYPE "public"."journal_entry_kind" ADD VALUE 'refund';--> statement-breakpoint
ALTER TYPE "public"."journal_entry_kind" ADD VALUE 'cancellation';--> statement-breakpoint
ALTER TABLE "journal_entries" DROP CONSTRAINT "journal_entry_subject";--> statement-breakpoint
ALTER TABLE "journal_entries" ADD COLUMN "adjustment_date" date;--> statement-breakpoint
ALTER TABLE "journal_entries" ADD COLUMN "cancellation_reason" text;--> statement-breakpoint
CREATE INDEX "journal_entries_adjustment_date_idx" ON "journal_entries" USING btree ("household_id","adjustment_date") WHERE "journal_entries"."adjustment_date" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "journal_entries_expense_adjustment_idx" ON "journal_entries" USING btree ("household_id","expense_id") WHERE "journal_entries"."adjustment_date" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "journal_entries_cancellation_unique" ON "journal_entries" USING btree ("household_id","expense_id") WHERE "journal_entries"."cancellation_reason" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entry_subject" CHECK (
    ("journal_entries"."kind" = 'purchase' AND "journal_entries"."expense_id" IS NOT NULL AND "journal_entries"."contribution_date" IS NULL
      AND "journal_entries"."adjustment_date" IS NULL AND "journal_entries"."cancellation_reason" IS NULL)
    OR ("journal_entries"."kind"::text = 'contribution' AND "journal_entries"."expense_id" IS NULL AND "journal_entries"."contribution_date" IS NOT NULL
      AND "journal_entries"."adjustment_date" IS NULL AND "journal_entries"."cancellation_reason" IS NULL)
    OR ("journal_entries"."kind"::text = 'refund' AND "journal_entries"."expense_id" IS NOT NULL AND "journal_entries"."contribution_date" IS NULL
      AND "journal_entries"."adjustment_date" IS NOT NULL AND "journal_entries"."cancellation_reason" IS NULL)
    OR ("journal_entries"."kind"::text = 'cancellation' AND "journal_entries"."expense_id" IS NOT NULL AND "journal_entries"."contribution_date" IS NULL
      AND "journal_entries"."adjustment_date" IS NOT NULL AND "journal_entries"."cancellation_reason" IS NOT NULL
      AND char_length("journal_entries"."cancellation_reason") BETWEEN 1 AND 160 AND "journal_entries"."cancellation_reason" ~ '[^[:space:]]')
  );
--> statement-breakpoint
CREATE FUNCTION public.record_household_expense_adjustment(
  p_household text, p_expense uuid, p_request_key uuid, p_kind text,
  p_amount_minor bigint, p_date date, p_reason text
)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_actor text := nullif(current_setting('life_os.user_id', true), '');
  v_hash text;
  v_saved_hash text;
  v_expense public.expenses%ROWTYPE;
  v_funding_account text;
  v_refunded numeric;
  v_cancelled boolean;
  v_entry_id uuid;
BEGIN
  PERFORM 1 FROM public.member AS m
  WHERE m.organization_id = p_household AND m.user_id = v_actor
  FOR KEY SHARE;
  IF NOT FOUND THEN
    RETURN 'forbidden';
  END IF;

  -- Re-read earlier adjustments after locking the purchase, even if the lock had to wait.
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'Expense adjustments require read committed isolation';
  END IF;
  IF p_expense IS NULL OR p_request_key IS NULL OR p_kind IS NULL
     OR p_kind NOT IN ('refund', 'cancellation') THEN
    RETURN 'invalid';
  END IF;

  IF p_kind = 'refund' THEN
    IF p_amount_minor IS NULL OR p_amount_minor NOT BETWEEN 1 AND 99999999999999 OR p_reason IS NOT NULL THEN
      RETURN 'invalid';
    END IF;
    IF p_date IS NULL OR p_date > (statement_timestamp() AT TIME ZONE 'Europe/Warsaw')::date THEN
      RETURN 'invalid_date';
    END IF;
  ELSE
    p_reason := btrim(p_reason);
    IF p_reason IS NULL OR char_length(p_reason) NOT BETWEEN 1 AND 160
       OR p_reason !~ '[^[:space:]]' OR p_amount_minor IS NOT NULL OR p_date IS NOT NULL THEN
      RETURN 'invalid';
    END IF;
  END IF;

  v_hash := encode(sha256(convert_to(jsonb_build_array(
    p_expense, p_amount_minor, to_char(p_date, 'YYYY-MM-DD'), p_reason
  )::text, 'UTF8')), 'hex');
  PERFORM pg_advisory_xact_lock(hashtextextended(
    jsonb_build_array('expense_adjustment', p_household, v_actor, p_kind, p_request_key)::text, 0
  ));
  SELECT request_hash INTO v_saved_hash FROM public.journal_entries
  WHERE household_id = p_household AND actor_user_id = v_actor
    AND kind = p_kind::public.journal_entry_kind AND request_key = p_request_key;
  IF FOUND THEN
    RETURN CASE WHEN v_saved_hash = v_hash THEN 'saved' ELSE 'conflict' END;
  END IF;

  SELECT e.* INTO v_expense FROM public.expenses AS e
  WHERE e.household_id = p_household AND e.id = p_expense
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;

  SELECT l.account_key INTO STRICT v_funding_account FROM public.journal_entries AS j
  JOIN public.journal_lines AS l ON l.household_id = j.household_id AND l.entry_id = j.id
  WHERE j.household_id = p_household AND j.expense_id = p_expense
    AND j.kind = 'purchase' AND l.credit_minor > 0;

  SELECT coalesce(sum(l.credit_minor) FILTER (WHERE j.kind = 'refund'), 0),
         coalesce(bool_or(j.kind = 'cancellation'), false)
  INTO v_refunded, v_cancelled
  FROM public.journal_entries AS j
  JOIN public.journal_lines AS l ON l.household_id = j.household_id AND l.entry_id = j.id
  WHERE j.household_id = p_household AND j.expense_id = p_expense
    AND j.adjustment_date IS NOT NULL AND l.account_key = 'expense';

  IF v_cancelled THEN
    RETURN 'already_cancelled';
  END IF;
  IF p_kind = 'refund' THEN
    IF p_date < v_expense.expense_date THEN
      RETURN 'invalid_date';
    END IF;
    IF p_amount_minor > v_expense.amount_minor - v_refunded THEN
      RETURN 'refund_limit';
    END IF;
  ELSE
    IF v_refunded > 0 THEN
      RETURN 'has_refunds';
    END IF;
    p_date := v_expense.expense_date;
    p_amount_minor := v_expense.amount_minor;
  END IF;

  INSERT INTO public.journal_entries (
    household_id, expense_id, kind, adjustment_date, cancellation_reason, actor_user_id, request_key, request_hash
  )
  VALUES (p_household, p_expense, p_kind::public.journal_entry_kind, p_date, p_reason, v_actor, p_request_key, v_hash)
  RETURNING id INTO v_entry_id;

  -- Reverse the original funding account. For shared cash the existing posting trigger updates the pool.
  INSERT INTO public.journal_lines (household_id, entry_id, line_number, account_key, debit_minor, credit_minor)
  VALUES (p_household, v_entry_id, 1, v_funding_account, p_amount_minor, 0),
         (p_household, v_entry_id, 2, 'expense', 0, p_amount_minor);
  RETURN 'saved';
END;
$$;
REVOKE ALL ON FUNCTION public.record_household_expense_adjustment(text, uuid, uuid, text, bigint, date, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_household_expense_adjustment(text, uuid, uuid, text, bigint, date, text) TO life_app;
--> statement-breakpoint
CREATE FUNCTION public.read_household_expense_adjustments(p_household text, p_month date)
RETURNS TABLE (
  id uuid, expense_id uuid, title text, expense_date text, payer_name text,
  category public.budget_category, kind text, adjustment_date text, amount_minor bigint, reason text
)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  SELECT j.id, e.id, e.title, to_char(e.expense_date, 'YYYY-MM-DD'), e.payer_name,
         e.category, j.kind::text, to_char(j.adjustment_date, 'YYYY-MM-DD'), l.credit_minor, j.cancellation_reason
  FROM public.journal_entries AS j
  JOIN public.expenses AS e ON e.household_id = j.household_id AND e.id = j.expense_id
  JOIN public.journal_lines AS l ON l.household_id = j.household_id AND l.entry_id = j.id
  WHERE public.is_household_member(p_household) AND j.household_id = p_household
    AND j.adjustment_date IS NOT NULL AND l.account_key = 'expense'
    AND ((j.adjustment_date >= p_month AND j.adjustment_date < p_month + interval '1 month')
      OR (e.expense_date >= p_month AND e.expense_date < p_month + interval '1 month'))
  ORDER BY j.adjustment_date DESC, j.recorded_at DESC, j.id DESC;
$$;
REVOKE ALL ON FUNCTION public.read_household_expense_adjustments(text, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.read_household_expense_adjustments(text, date) TO life_app;

ALTER TYPE "public"."journal_entry_kind" ADD VALUE 'contribution';--> statement-breakpoint
ALTER TYPE "public"."ledger_account_kind" ADD VALUE 'shared_cash';--> statement-breakpoint
ALTER TABLE "ledger_accounts" DROP CONSTRAINT "ledger_account_identity";--> statement-breakpoint
ALTER TABLE "expenses" ALTER COLUMN "payer_name" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "journal_entries" ALTER COLUMN "expense_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "journal_entries" ADD COLUMN "contribution_date" date;--> statement-breakpoint
ALTER TABLE "ledger_accounts" ADD COLUMN "balance_minor" numeric;--> statement-breakpoint
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_household_id_organization_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "journal_entries_contribution_date_idx" ON "journal_entries" USING btree ("household_id","contribution_date") WHERE "journal_entries"."contribution_date" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entry_subject" CHECK (
    ("journal_entries"."kind" = 'purchase' AND "journal_entries"."expense_id" IS NOT NULL AND "journal_entries"."contribution_date" IS NULL)
    OR ("journal_entries"."kind"::text = 'contribution' AND "journal_entries"."expense_id" IS NULL AND "journal_entries"."contribution_date" IS NOT NULL)
  );--> statement-breakpoint
ALTER TABLE "ledger_accounts" ADD CONSTRAINT "ledger_account_balance" CHECK (
    ("ledger_accounts"."kind"::text = 'shared_cash' AND "ledger_accounts"."balance_minor" IS NOT NULL AND "ledger_accounts"."balance_minor" >= 0)
    OR ("ledger_accounts"."kind"::text <> 'shared_cash' AND "ledger_accounts"."balance_minor" IS NULL)
  );--> statement-breakpoint
ALTER TABLE "ledger_accounts" ADD CONSTRAINT "ledger_account_identity" CHECK (
    ("ledger_accounts"."kind" = 'expense' AND "ledger_accounts"."participant_user_id" IS NULL AND "ledger_accounts"."account_key" = 'expense')
    OR ("ledger_accounts"."kind" = 'member_funding' AND "ledger_accounts"."participant_user_id" IS NOT NULL
      AND "ledger_accounts"."account_key" = 'member:' || "ledger_accounts"."participant_user_id")
    OR ("ledger_accounts"."kind"::text = 'shared_cash' AND "ledger_accounts"."participant_user_id" IS NULL AND "ledger_accounts"."account_key" = 'shared_cash')
  );
--> statement-breakpoint
COMMENT ON COLUMN public.expenses.payer_name IS 'Private payer name at purchase time. NULL for a purchase paid from the household pool.';
--> statement-breakpoint
-- Every shared cash posting updates the same account row, serializing spend
-- and keeping the balance in sync with the append-only journal.
CREATE FUNCTION public.apply_household_pool_movement()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  IF NEW.debit_minor > 0 THEN
    INSERT INTO public.ledger_accounts (household_id, account_key, kind, balance_minor)
    VALUES (NEW.household_id, 'shared_cash', 'shared_cash', NEW.debit_minor)
    ON CONFLICT (household_id, account_key) DO UPDATE
    SET balance_minor = public.ledger_accounts.balance_minor + EXCLUDED.balance_minor;
  ELSE
    UPDATE public.ledger_accounts
    SET balance_minor = balance_minor - NEW.credit_minor
    WHERE household_id = NEW.household_id AND account_key = 'shared_cash' AND balance_minor >= NEW.credit_minor;
    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE = 'LFS01', MESSAGE = 'Insufficient household pool balance';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.apply_household_pool_movement() FROM PUBLIC;
CREATE TRIGGER household_pool_movement
BEFORE INSERT ON public.journal_lines
FOR EACH ROW WHEN (NEW.account_key = 'shared_cash')
EXECUTE FUNCTION public.apply_household_pool_movement();
--> statement-breakpoint
CREATE FUNCTION public.record_household_expense(
  p_household text, p_request_key uuid, p_title text, p_category public.budget_category,
  p_amount_minor bigint, p_expense_date date, p_source text, p_payer text
)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_actor text := nullif(current_setting('life_os.user_id', true), '');
  v_hash text;
  v_saved_hash text;
  v_payer_name text;
  v_account_key text;
  v_expense_id uuid;
  v_entry_id uuid;
BEGIN
  PERFORM 1 FROM public.member AS m
  WHERE m.organization_id = p_household AND m.user_id = v_actor
  FOR KEY SHARE;
  IF NOT FOUND THEN
    RETURN 'forbidden';
  END IF;

  p_title := btrim(p_title);
  IF p_title IS NULL OR char_length(p_title) NOT BETWEEN 1 AND 160
     OR p_category IS NULL OR p_amount_minor IS NULL OR p_amount_minor NOT BETWEEN 1 AND 99999999999999
     OR p_expense_date IS NULL OR p_expense_date < DATE '1000-01-01'
     OR p_expense_date > (statement_timestamp() AT TIME ZONE 'Europe/Warsaw')::date
     OR p_request_key IS NULL OR p_source IS NULL OR p_source NOT IN ('private', 'pool')
     OR (p_source = 'private') <> (p_payer IS NOT NULL) THEN
    RETURN 'invalid';
  END IF;

  -- Keep the private payload byte-for-byte compatible with existing request hashes.
  v_hash := encode(sha256(convert_to(jsonb_build_array(
    p_title, p_category, p_amount_minor, to_char(p_expense_date, 'YYYY-MM-DD'), p_payer
  )::text, 'UTF8')), 'hex');
  PERFORM pg_advisory_xact_lock(hashtextextended(
    jsonb_build_array('expense_purchase', p_household, v_actor, p_request_key)::text, 0
  ));
  SELECT request_hash INTO v_saved_hash FROM public.journal_entries
  WHERE household_id = p_household AND actor_user_id = v_actor
    AND kind = 'purchase' AND request_key = p_request_key;
  IF FOUND THEN
    RETURN CASE WHEN v_saved_hash = v_hash THEN 'saved' ELSE 'conflict' END;
  END IF;

  IF p_source = 'private' THEN
    SELECT u.name INTO v_payer_name FROM public.member AS m
    JOIN public."user" AS u ON u.id = m.user_id
    WHERE m.organization_id = p_household AND m.user_id = p_payer
    FOR KEY SHARE OF m;
    IF NOT FOUND THEN
      RETURN 'payer_unavailable';
    END IF;
    v_account_key := 'member:' || p_payer;
    INSERT INTO public.ledger_accounts (household_id, account_key, kind, participant_user_id)
    VALUES (p_household, v_account_key, 'member_funding', p_payer)
    ON CONFLICT (household_id, account_key) DO NOTHING;
  ELSE
    v_account_key := 'shared_cash';
  END IF;

  INSERT INTO public.expenses (household_id, category, title, amount_minor, expense_date, payer_name)
  VALUES (p_household, p_category, p_title, p_amount_minor, p_expense_date, v_payer_name)
  RETURNING id INTO v_expense_id;

  INSERT INTO public.ledger_accounts (household_id, account_key, kind)
  VALUES (p_household, 'expense', 'expense')
  ON CONFLICT (household_id, account_key) DO NOTHING;

  INSERT INTO public.journal_entries (household_id, expense_id, kind, actor_user_id, request_key, request_hash)
  VALUES (p_household, v_expense_id, 'purchase', v_actor, p_request_key, v_hash)
  RETURNING id INTO v_entry_id;

  INSERT INTO public.journal_lines (household_id, entry_id, line_number, account_key, debit_minor, credit_minor)
  VALUES (p_household, v_entry_id, 1, 'expense', p_amount_minor, 0),
         (p_household, v_entry_id, 2, v_account_key, 0, p_amount_minor);
  RETURN 'saved';
EXCEPTION WHEN SQLSTATE 'LFS01' THEN
  RETURN 'insufficient_pool_balance';
END;
$$;
REVOKE ALL ON FUNCTION public.record_household_expense(text, uuid, text, public.budget_category, bigint, date, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_household_expense(text, uuid, text, public.budget_category, bigint, date, text, text) TO life_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.record_private_household_expense(
  p_household text, p_request_key uuid, p_title text, p_category public.budget_category,
  p_amount_minor bigint, p_expense_date date, p_payer text
)
RETURNS text
LANGUAGE sql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  SELECT public.record_household_expense(
    p_household, p_request_key, p_title, p_category, p_amount_minor, p_expense_date, 'private', p_payer
  );
$$;
--> statement-breakpoint
CREATE FUNCTION public.record_household_pool_contribution(
  p_household text, p_request_key uuid, p_amount_minor bigint, p_contribution_date date, p_contributor text
)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_actor text := nullif(current_setting('life_os.user_id', true), '');
  v_hash text;
  v_saved_hash text;
  v_account_key text := 'member:' || p_contributor;
  v_entry_id uuid;
BEGIN
  PERFORM 1 FROM public.member AS m
  WHERE m.organization_id = p_household AND m.user_id = v_actor
  FOR KEY SHARE;
  IF NOT FOUND THEN
    RETURN 'forbidden';
  END IF;

  IF p_request_key IS NULL OR p_contributor IS NULL
     OR p_amount_minor IS NULL OR p_amount_minor NOT BETWEEN 1 AND 99999999999999
     OR p_contribution_date IS NULL OR p_contribution_date < DATE '1000-01-01'
     OR p_contribution_date > (statement_timestamp() AT TIME ZONE 'Europe/Warsaw')::date THEN
    RETURN 'invalid';
  END IF;

  v_hash := encode(sha256(convert_to(jsonb_build_array(
    p_amount_minor, to_char(p_contribution_date, 'YYYY-MM-DD'), p_contributor
  )::text, 'UTF8')), 'hex');
  PERFORM pg_advisory_xact_lock(hashtextextended(
    jsonb_build_array('pool_contribution', p_household, v_actor, p_request_key)::text, 0
  ));
  SELECT request_hash INTO v_saved_hash FROM public.journal_entries
  WHERE household_id = p_household AND actor_user_id = v_actor
    AND kind = 'contribution' AND request_key = p_request_key;
  IF FOUND THEN
    RETURN CASE WHEN v_saved_hash = v_hash THEN 'saved' ELSE 'conflict' END;
  END IF;

  PERFORM 1 FROM public.member AS m
  WHERE m.organization_id = p_household AND m.user_id = p_contributor
  FOR KEY SHARE;
  IF NOT FOUND THEN
    RETURN 'contributor_unavailable';
  END IF;

  INSERT INTO public.ledger_accounts (household_id, account_key, kind, participant_user_id)
  VALUES (p_household, v_account_key, 'member_funding', p_contributor)
  ON CONFLICT (household_id, account_key) DO NOTHING;

  INSERT INTO public.journal_entries (household_id, kind, contribution_date, actor_user_id, request_key, request_hash)
  VALUES (p_household, 'contribution', p_contribution_date, v_actor, p_request_key, v_hash)
  RETURNING id INTO v_entry_id;

  INSERT INTO public.journal_lines (household_id, entry_id, line_number, account_key, debit_minor, credit_minor)
  VALUES (p_household, v_entry_id, 1, 'shared_cash', p_amount_minor, 0),
         (p_household, v_entry_id, 2, v_account_key, 0, p_amount_minor);
  RETURN 'saved';
END;
$$;
REVOKE ALL ON FUNCTION public.record_household_pool_contribution(text, uuid, bigint, date, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_household_pool_contribution(text, uuid, bigint, date, text) TO life_app;
--> statement-breakpoint
CREATE FUNCTION public.read_household_pool(p_household text, p_month date)
RETURNS TABLE (balance_minor numeric, month_contributions_minor numeric)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  SELECT
    coalesce((
      SELECT a.balance_minor FROM public.ledger_accounts AS a
      WHERE a.household_id = p_household AND a.account_key = 'shared_cash'
    ), 0),
    coalesce((
      SELECT sum(l.debit_minor)
      FROM public.journal_entries AS e
      JOIN public.journal_lines AS l ON l.household_id = e.household_id AND l.entry_id = e.id
      WHERE e.household_id = p_household AND l.account_key = 'shared_cash'
        AND e.contribution_date >= p_month AND e.contribution_date < p_month + interval '1 month'
    ), 0)
  WHERE public.is_household_member(p_household);
$$;
REVOKE ALL ON FUNCTION public.read_household_pool(text, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.read_household_pool(text, date) TO life_app;

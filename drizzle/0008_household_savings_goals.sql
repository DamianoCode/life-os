CREATE TABLE "savings_goal_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" text NOT NULL,
	"goal_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"amount_minor" bigint NOT NULL,
	"expense_id" uuid,
	"actor_user_id" text NOT NULL,
	"request_key" uuid NOT NULL,
	"request_hash" text NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "savings_goal_events_expense_unique" UNIQUE("household_id","expense_id"),
	CONSTRAINT "savings_goal_events_shape" CHECK (
    ("savings_goal_events"."kind" = 'reserve' AND "savings_goal_events"."amount_minor" > 0 AND "savings_goal_events"."expense_id" IS NULL)
    OR ("savings_goal_events"."kind" = 'release' AND "savings_goal_events"."amount_minor" < 0 AND "savings_goal_events"."expense_id" IS NULL)
    OR ("savings_goal_events"."kind" = 'purchase' AND "savings_goal_events"."amount_minor" < 0 AND "savings_goal_events"."expense_id" IS NOT NULL)
  )
);
--> statement-breakpoint
CREATE TABLE "savings_goal_plans" (
	"household_id" text NOT NULL,
	"goal_id" uuid NOT NULL,
	"month" date NOT NULL,
	"planned_minor" bigint NOT NULL,
	CONSTRAINT "savings_goal_plans_household_id_goal_id_month_pk" PRIMARY KEY("household_id","goal_id","month"),
	CONSTRAINT "savings_goal_plans_month_start" CHECK (extract(day from "savings_goal_plans"."month") = 1),
	CONSTRAINT "savings_goal_plans_nonnegative" CHECK ("savings_goal_plans"."planned_minor" >= 0)
);
--> statement-breakpoint
CREATE TABLE "savings_goals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" text NOT NULL,
	"title" text NOT NULL,
	"target_minor" bigint NOT NULL,
	"reserved_minor" bigint DEFAULT 0 NOT NULL,
	"actor_user_id" text NOT NULL,
	"request_key" uuid NOT NULL,
	"request_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "savings_goals_household_id_unique" UNIQUE("household_id","id"),
	CONSTRAINT "savings_goals_request_unique" UNIQUE("household_id","actor_user_id","request_key"),
	CONSTRAINT "savings_goals_title_length" CHECK (char_length(btrim("savings_goals"."title")) BETWEEN 1 AND 160),
	CONSTRAINT "savings_goals_target_positive" CHECK ("savings_goals"."target_minor" > 0),
	CONSTRAINT "savings_goals_reserved_nonnegative" CHECK ("savings_goals"."reserved_minor" >= 0)
);
--> statement-breakpoint
ALTER TABLE "ledger_accounts" DROP CONSTRAINT "ledger_account_balance";--> statement-breakpoint
ALTER TABLE "ledger_accounts" ADD COLUMN "reserved_minor" numeric;--> statement-breakpoint
ALTER TABLE "savings_goal_events" ADD CONSTRAINT "savings_goal_events_goal_fk" FOREIGN KEY ("household_id","goal_id") REFERENCES "public"."savings_goals"("household_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "savings_goal_events" ADD CONSTRAINT "savings_goal_events_expense_fk" FOREIGN KEY ("household_id","expense_id") REFERENCES "public"."expenses"("household_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "savings_goal_plans" ADD CONSTRAINT "savings_goal_plans_goal_fk" FOREIGN KEY ("household_id","goal_id") REFERENCES "public"."savings_goals"("household_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "savings_goals" ADD CONSTRAINT "savings_goals_household_id_organization_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "savings_goal_events_request_unique" ON "savings_goal_events" USING btree ("household_id","actor_user_id","request_key") WHERE "savings_goal_events"."kind" <> 'purchase';--> statement-breakpoint
CREATE INDEX "savings_goal_events_goal_idx" ON "savings_goal_events" USING btree ("household_id","goal_id");--> statement-breakpoint
UPDATE "ledger_accounts" SET "reserved_minor" = 0 WHERE "kind"::text = 'shared_cash';--> statement-breakpoint
ALTER TABLE "ledger_accounts" ADD CONSTRAINT "ledger_account_balance" CHECK (
    ("ledger_accounts"."kind"::text = 'shared_cash' AND "ledger_accounts"."balance_minor" IS NOT NULL AND "ledger_accounts"."reserved_minor" IS NOT NULL
      AND "ledger_accounts"."reserved_minor" >= 0 AND "ledger_accounts"."balance_minor" >= "ledger_accounts"."reserved_minor")
    OR ("ledger_accounts"."kind"::text <> 'shared_cash' AND "ledger_accounts"."balance_minor" IS NULL AND "ledger_accounts"."reserved_minor" IS NULL)
  );
--> statement-breakpoint
ALTER TABLE public.savings_goals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.savings_goals FORCE ROW LEVEL SECURITY;
ALTER TABLE public.savings_goal_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.savings_goal_plans FORCE ROW LEVEL SECURITY;
ALTER TABLE public.savings_goal_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.savings_goal_events FORCE ROW LEVEL SECURITY;
CREATE POLICY savings_goal_writer ON public.savings_goals TO life_migration USING (true);
CREATE POLICY savings_goal_plan_writer ON public.savings_goal_plans TO life_migration USING (true);
CREATE POLICY savings_goal_event_writer ON public.savings_goal_events TO life_migration USING (true);
--> statement-breakpoint
-- Lock order shared by every ledger writer: member (KEY SHARE) -> request advisory lock -> new non-cash ledger
-- accounts (member funding, expense) -> purchase (expenses row) -> savings goal row -> shared_cash account row.
-- The shared_cash row is always taken last.
-- Ordinary pool spending may only use the unreserved part of the balance.
CREATE OR REPLACE FUNCTION public.apply_household_pool_movement()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  IF NEW.debit_minor > 0 THEN
    INSERT INTO public.ledger_accounts (household_id, account_key, kind, balance_minor, reserved_minor)
    VALUES (NEW.household_id, 'shared_cash', 'shared_cash', NEW.debit_minor, 0)
    ON CONFLICT (household_id, account_key) DO UPDATE
    SET balance_minor = public.ledger_accounts.balance_minor + EXCLUDED.balance_minor;
  ELSE
    UPDATE public.ledger_accounts
    SET balance_minor = balance_minor - NEW.credit_minor
    WHERE household_id = NEW.household_id AND account_key = 'shared_cash'
      AND balance_minor - reserved_minor >= NEW.credit_minor;
    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE = 'LFS01', MESSAGE = 'Insufficient available household pool balance';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.record_household_expense(
  p_household text, p_request_key uuid, p_title text, p_category public.budget_category,
  p_amount_minor bigint, p_expense_date date, p_source text, p_payer text, p_goal uuid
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
  v_goal_reserved bigint;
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
     OR p_request_key IS NULL OR p_source IS NULL OR p_source NOT IN ('private', 'pool', 'goal')
     OR (p_source = 'private') <> (p_payer IS NOT NULL)
     OR (p_source = 'goal') <> (p_goal IS NOT NULL) THEN
    RETURN 'invalid';
  END IF;

  -- Private and pool payloads stay byte-for-byte compatible with existing request hashes.
  -- A goal purchase appends the source and goal, so it can never match a private or pool hash.
  v_hash := encode(sha256(convert_to((CASE WHEN p_source = 'goal'
    THEN jsonb_build_array(p_title, p_category, p_amount_minor, to_char(p_expense_date, 'YYYY-MM-DD'), p_payer, 'goal', p_goal)
    ELSE jsonb_build_array(p_title, p_category, p_amount_minor, to_char(p_expense_date, 'YYYY-MM-DD'), p_payer)
  END)::text, 'UTF8')), 'hex');
  PERFORM pg_advisory_xact_lock(hashtextextended(
    jsonb_build_array('expense_purchase', p_household, v_actor, p_request_key)::text, 0
  ));
  -- A retried purchase returns here, before touching any reservation, so it never releases twice.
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

  -- Create the expense account before any shared_cash lock: a concurrent first purchase inserts it
  -- (and waits on its uniqueness) before its own shared_cash posting, so the order must match.
  INSERT INTO public.ledger_accounts (household_id, account_key, kind)
  VALUES (p_household, 'expense', 'expense')
  ON CONFLICT (household_id, account_key) DO NOTHING;

  IF p_source = 'goal' THEN
    SELECT g.reserved_minor INTO v_goal_reserved FROM public.savings_goals AS g
    WHERE g.household_id = p_household AND g.id = p_goal
    FOR UPDATE;
    IF NOT FOUND THEN
      RETURN 'goal_not_found';
    END IF;
    IF v_goal_reserved < p_amount_minor THEN
      RETURN 'insufficient_goal_reservation';
    END IF;
    UPDATE public.savings_goals SET reserved_minor = reserved_minor - p_amount_minor
    WHERE household_id = p_household AND id = p_goal;
    -- Releasing first keeps balance >= reserved when the shared_cash credit below is posted.
    UPDATE public.ledger_accounts SET reserved_minor = reserved_minor - p_amount_minor
    WHERE household_id = p_household AND account_key = 'shared_cash' AND reserved_minor >= p_amount_minor;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Savings reservation is out of sync with the household pool';
    END IF;
  END IF;

  INSERT INTO public.expenses (household_id, category, title, amount_minor, expense_date, payer_name)
  VALUES (p_household, p_category, p_title, p_amount_minor, p_expense_date, v_payer_name)
  RETURNING id INTO v_expense_id;

  INSERT INTO public.journal_entries (household_id, expense_id, kind, actor_user_id, request_key, request_hash)
  VALUES (p_household, v_expense_id, 'purchase', v_actor, p_request_key, v_hash)
  RETURNING id INTO v_entry_id;

  INSERT INTO public.journal_lines (household_id, entry_id, line_number, account_key, debit_minor, credit_minor)
  VALUES (p_household, v_entry_id, 1, 'expense', p_amount_minor, 0),
         (p_household, v_entry_id, 2, v_account_key, 0, p_amount_minor);

  IF p_source = 'goal' THEN
    INSERT INTO public.savings_goal_events (
      household_id, goal_id, kind, amount_minor, expense_id, actor_user_id, request_key, request_hash
    )
    VALUES (p_household, p_goal, 'purchase', -p_amount_minor, v_expense_id, v_actor, p_request_key, v_hash);
  END IF;
  RETURN 'saved';
EXCEPTION WHEN SQLSTATE 'LFS01' THEN
  -- The whole block is rolled back, including any reservation release above.
  RETURN 'insufficient_pool_balance';
END;
$$;
REVOKE ALL ON FUNCTION public.record_household_expense(text, uuid, text, public.budget_category, bigint, date, text, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_household_expense(text, uuid, text, public.budget_category, bigint, date, text, text, uuid) TO life_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.record_household_expense(
  p_household text, p_request_key uuid, p_title text, p_category public.budget_category,
  p_amount_minor bigint, p_expense_date date, p_source text, p_payer text
)
RETURNS text
LANGUAGE sql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  SELECT public.record_household_expense(
    p_household, p_request_key, p_title, p_category, p_amount_minor, p_expense_date, p_source, p_payer, NULL::uuid
  );
$$;
--> statement-breakpoint
CREATE FUNCTION public.record_household_savings(
  p_household text, p_request_key uuid, p_kind text, p_goal uuid, p_title text, p_target_minor bigint,
  p_month date, p_amount_minor bigint, p_expected_minor bigint
)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_actor text := nullif(current_setting('life_os.user_id', true), '');
  v_hash text;
  v_saved_hash text;
  v_goal_reserved bigint;
  v_current bigint;
  v_pool_available numeric;
BEGIN
  PERFORM 1 FROM public.member AS m
  WHERE m.organization_id = p_household AND m.user_id = v_actor
  FOR KEY SHARE;
  IF NOT FOUND THEN
    RETURN 'forbidden';
  END IF;
  IF p_request_key IS NULL OR p_kind IS NULL OR p_kind NOT IN ('create', 'plan', 'reserve', 'release') THEN
    RETURN 'invalid';
  END IF;

  IF p_kind = 'create' THEN
    p_title := btrim(p_title);
    IF p_title IS NULL OR char_length(p_title) NOT BETWEEN 1 AND 160
       OR p_target_minor IS NULL OR p_target_minor NOT BETWEEN 1 AND 99999999999999
       OR p_goal IS NOT NULL OR p_month IS NOT NULL OR p_amount_minor IS NOT NULL OR p_expected_minor IS NOT NULL THEN
      RETURN 'invalid';
    END IF;
    v_hash := encode(sha256(convert_to(jsonb_build_array(p_title, p_target_minor)::text, 'UTF8')), 'hex');
    PERFORM pg_advisory_xact_lock(hashtextextended(
      jsonb_build_array('savings_goal', p_household, v_actor, p_request_key)::text, 0
    ));
    SELECT request_hash INTO v_saved_hash FROM public.savings_goals
    WHERE household_id = p_household AND actor_user_id = v_actor AND request_key = p_request_key;
    IF FOUND THEN
      RETURN CASE WHEN v_saved_hash = v_hash THEN 'saved' ELSE 'conflict' END;
    END IF;
    INSERT INTO public.savings_goals (household_id, title, target_minor, actor_user_id, request_key, request_hash)
    VALUES (p_household, p_title, p_target_minor, v_actor, p_request_key, v_hash);
    RETURN 'saved';
  END IF;

  IF p_goal IS NULL OR p_title IS NOT NULL OR p_target_minor IS NOT NULL THEN
    RETURN 'invalid';
  END IF;

  IF p_kind = 'plan' THEN
    -- Compare-and-set on the month's amount: saving the state that is already there is idempotent,
    -- otherwise the caller's expected amount must match the current one.
    IF p_month IS NULL OR p_month < DATE '1000-01-01' OR extract(day from p_month) <> 1
       OR p_amount_minor IS NULL OR p_amount_minor NOT BETWEEN 0 AND 99999999999999
       OR p_expected_minor IS NULL OR p_expected_minor NOT BETWEEN 0 AND 99999999999999 THEN
      RETURN 'invalid';
    END IF;
    PERFORM 1 FROM public.savings_goals AS g
    WHERE g.household_id = p_household AND g.id = p_goal
    FOR UPDATE;
    IF NOT FOUND THEN
      RETURN 'not_found';
    END IF;
    SELECT coalesce((
      SELECT p.planned_minor FROM public.savings_goal_plans AS p
      WHERE p.household_id = p_household AND p.goal_id = p_goal AND p.month = p_month
    ), 0) INTO v_current;
    IF v_current = p_amount_minor THEN
      RETURN 'saved';
    END IF;
    IF v_current <> p_expected_minor THEN
      RETURN 'conflict';
    END IF;
    INSERT INTO public.savings_goal_plans (household_id, goal_id, month, planned_minor)
    VALUES (p_household, p_goal, p_month, p_amount_minor)
    ON CONFLICT (household_id, goal_id, month) DO UPDATE SET planned_minor = EXCLUDED.planned_minor;
    RETURN 'saved';
  END IF;

  -- Reserve or release.
  IF p_amount_minor IS NULL OR p_amount_minor NOT BETWEEN 1 AND 99999999999999
     OR p_month IS NOT NULL OR p_expected_minor IS NOT NULL THEN
    RETURN 'invalid';
  END IF;
  -- Reserve and release share one request key space; the kind is part of the hash, so replaying
  -- a key with the other kind is a conflict instead of a second movement.
  v_hash := encode(sha256(convert_to(jsonb_build_array(p_kind, p_goal, p_amount_minor)::text, 'UTF8')), 'hex');
  PERFORM pg_advisory_xact_lock(hashtextextended(
    jsonb_build_array('savings_event', p_household, v_actor, p_request_key)::text, 0
  ));
  SELECT request_hash INTO v_saved_hash FROM public.savings_goal_events
  WHERE household_id = p_household AND actor_user_id = v_actor AND kind <> 'purchase' AND request_key = p_request_key;
  IF FOUND THEN
    RETURN CASE WHEN v_saved_hash = v_hash THEN 'saved' ELSE 'conflict' END;
  END IF;

  SELECT g.reserved_minor INTO v_goal_reserved FROM public.savings_goals AS g
  WHERE g.household_id = p_household AND g.id = p_goal
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;
  SELECT a.balance_minor - a.reserved_minor INTO v_pool_available FROM public.ledger_accounts AS a
  WHERE a.household_id = p_household AND a.account_key = 'shared_cash'
  FOR UPDATE;

  IF p_kind = 'reserve' THEN
    IF coalesce(v_pool_available, 0) < p_amount_minor THEN
      RETURN 'insufficient_available';
    END IF;
  ELSIF v_goal_reserved < p_amount_minor THEN
    RETURN 'insufficient_reserved';
  END IF;

  UPDATE public.savings_goals
  SET reserved_minor = reserved_minor + CASE WHEN p_kind = 'reserve' THEN p_amount_minor ELSE -p_amount_minor END
  WHERE household_id = p_household AND id = p_goal;
  UPDATE public.ledger_accounts
  SET reserved_minor = reserved_minor + CASE WHEN p_kind = 'reserve' THEN p_amount_minor ELSE -p_amount_minor END
  WHERE household_id = p_household AND account_key = 'shared_cash';
  INSERT INTO public.savings_goal_events (household_id, goal_id, kind, amount_minor, actor_user_id, request_key, request_hash)
  VALUES (p_household, p_goal, p_kind, CASE WHEN p_kind = 'reserve' THEN p_amount_minor ELSE -p_amount_minor END,
          v_actor, p_request_key, v_hash);
  RETURN 'saved';
END;
$$;
REVOKE ALL ON FUNCTION public.record_household_savings(text, uuid, text, uuid, text, bigint, date, bigint, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_household_savings(text, uuid, text, uuid, text, bigint, date, bigint, bigint) TO life_app;
--> statement-breakpoint
CREATE FUNCTION public.read_household_savings_goals(p_household text, p_month date)
RETURNS TABLE (id uuid, title text, target_minor bigint, planned_minor bigint, reserved_minor bigint)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  SELECT g.id, g.title, g.target_minor, coalesce(p.planned_minor, 0), g.reserved_minor
  FROM public.savings_goals AS g
  LEFT JOIN public.savings_goal_plans AS p
    ON p.household_id = g.household_id AND p.goal_id = g.id AND p.month = p_month
  WHERE public.is_household_member(p_household) AND g.household_id = p_household
  ORDER BY g.created_at, g.id;
$$;
REVOKE ALL ON FUNCTION public.read_household_savings_goals(text, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.read_household_savings_goals(text, date) TO life_app;

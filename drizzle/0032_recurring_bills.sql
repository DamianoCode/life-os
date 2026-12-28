-- Recurring bills (rent, electricity, subscriptions). Only new tables, functions and one trigger that does nothing for
-- purchases without a bill, so an application version from before this migration keeps working on the new database.
CREATE TABLE "recurring_bill_settlements" (
	"household_id" text NOT NULL,
	"bill_id" uuid NOT NULL,
	"term_month" date NOT NULL,
	"due_on" date NOT NULL,
	"status" text NOT NULL,
	"expense_id" uuid,
	"linked" boolean DEFAULT false NOT NULL,
	"actor_user_id" text NOT NULL,
	"request_key" uuid,
	"settled_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recurring_bill_settlements_household_id_bill_id_term_month_pk" PRIMARY KEY("household_id","bill_id","term_month"),
	CONSTRAINT "recurring_bill_settlements_expense_unique" UNIQUE("household_id","expense_id"),
	CONSTRAINT "recurring_bill_settlements_term" CHECK (extract(day from "recurring_bill_settlements"."term_month") = 1
    AND "recurring_bill_settlements"."due_on" >= "recurring_bill_settlements"."term_month" AND "recurring_bill_settlements"."due_on" < "recurring_bill_settlements"."term_month" + 31
    AND extract(month from "recurring_bill_settlements"."due_on") = extract(month from "recurring_bill_settlements"."term_month")),
	CONSTRAINT "recurring_bill_settlements_shape" CHECK (
    ("recurring_bill_settlements"."status" = 'paid' AND "recurring_bill_settlements"."expense_id" IS NOT NULL AND "recurring_bill_settlements"."linked" = ("recurring_bill_settlements"."request_key" IS NULL))
    OR ("recurring_bill_settlements"."status" = 'skipped' AND "recurring_bill_settlements"."expense_id" IS NULL AND NOT "recurring_bill_settlements"."linked" AND "recurring_bill_settlements"."request_key" IS NULL)
  )
);
--> statement-breakpoint
CREATE TABLE "recurring_bill_versions" (
	"household_id" text NOT NULL,
	"bill_id" uuid NOT NULL,
	"from_month" date NOT NULL,
	"first_month" date NOT NULL,
	"interval_months" smallint NOT NULL,
	"due_day" smallint NOT NULL,
	"amount_minor" bigint NOT NULL,
	"variable" boolean NOT NULL,
	CONSTRAINT "recurring_bill_versions_household_id_bill_id_from_month_pk" PRIMARY KEY("household_id","bill_id","from_month"),
	CONSTRAINT "recurring_bill_versions_months" CHECK (extract(day from "recurring_bill_versions"."from_month") = 1 AND extract(day from "recurring_bill_versions"."first_month") = 1
    AND "recurring_bill_versions"."first_month" >= "recurring_bill_versions"."from_month" AND "recurring_bill_versions"."from_month" >= '2000-01-01' AND "recurring_bill_versions"."first_month" <= '2100-12-01'),
	CONSTRAINT "recurring_bill_versions_interval" CHECK ("recurring_bill_versions"."interval_months" BETWEEN 1 AND 12),
	CONSTRAINT "recurring_bill_versions_due_day" CHECK ("recurring_bill_versions"."due_day" BETWEEN 1 AND 31),
	CONSTRAINT "recurring_bill_versions_amount" CHECK ("recurring_bill_versions"."amount_minor" BETWEEN 1 AND 99999999999999)
);
--> statement-breakpoint
CREATE TABLE "recurring_bills" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" text NOT NULL,
	"name" text NOT NULL,
	"category" "budget_category" NOT NULL,
	"payer_user_id" text,
	"note" text,
	"created_on" date DEFAULT (now() AT TIME ZONE 'Europe/Warsaw')::date NOT NULL,
	"last_day" date,
	"revision" integer DEFAULT 1 NOT NULL,
	"created_by_user_id" text NOT NULL,
	"request_key" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recurring_bills_household_id_unique" UNIQUE("household_id","id"),
	CONSTRAINT "recurring_bills_request_unique" UNIQUE("household_id","created_by_user_id","request_key"),
	CONSTRAINT "recurring_bills_name_length" CHECK (char_length(btrim("recurring_bills"."name")) BETWEEN 1 AND 160),
	CONSTRAINT "recurring_bills_note_length" CHECK (char_length("recurring_bills"."note") BETWEEN 1 AND 500),
	CONSTRAINT "recurring_bills_last_day" CHECK ("recurring_bills"."last_day" BETWEEN '2000-01-01' AND '2100-12-31'),
	CONSTRAINT "recurring_bills_revision_positive" CHECK ("recurring_bills"."revision" > 0)
);
--> statement-breakpoint
ALTER TABLE "recurring_bill_settlements" ADD CONSTRAINT "recurring_bill_settlements_bill_fk" FOREIGN KEY ("household_id","bill_id") REFERENCES "public"."recurring_bills"("household_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_bill_settlements" ADD CONSTRAINT "recurring_bill_settlements_expense_fk" FOREIGN KEY ("household_id","expense_id") REFERENCES "public"."expenses"("household_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_bill_versions" ADD CONSTRAINT "recurring_bill_versions_bill_fk" FOREIGN KEY ("household_id","bill_id") REFERENCES "public"."recurring_bills"("household_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_bills" ADD CONSTRAINT "recurring_bills_household_id_organization_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "recurring_bill_settlements_due_idx" ON "recurring_bill_settlements" USING btree ("household_id","due_on");
--> statement-breakpoint
ALTER TABLE public.recurring_bills ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recurring_bills FORCE ROW LEVEL SECURITY;
ALTER TABLE public.recurring_bill_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recurring_bill_versions FORCE ROW LEVEL SECURITY;
ALTER TABLE public.recurring_bill_settlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recurring_bill_settlements FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- The application may not choose the day a bill was added (arrears start there), and settlements only have a reader:
-- they are written by the functions below, together with the ledger.
GRANT SELECT ON public.recurring_bills, public.recurring_bill_versions, public.recurring_bill_settlements TO life_app;
GRANT INSERT (household_id, name, category, payer_user_id, note, last_day, created_by_user_id, request_key) ON public.recurring_bills TO life_app;
GRANT UPDATE (name, category, payer_user_id, note, last_day, revision) ON public.recurring_bills TO life_app;
GRANT INSERT, DELETE ON public.recurring_bill_versions TO life_app;
--> statement-breakpoint
CREATE POLICY recurring_bill_read ON public.recurring_bills FOR SELECT TO life_app
USING (public.is_household_member(household_id));
CREATE POLICY recurring_bill_create ON public.recurring_bills FOR INSERT TO life_app
WITH CHECK (public.is_household_member(household_id) AND created_by_user_id = nullif(current_setting('life_os.user_id', true), ''));
CREATE POLICY recurring_bill_update ON public.recurring_bills FOR UPDATE TO life_app
USING (public.is_household_member(household_id)) WITH CHECK (public.is_household_member(household_id));
CREATE POLICY recurring_bill_version_member ON public.recurring_bill_versions TO life_app
USING (public.is_household_member(household_id)) WITH CHECK (public.is_household_member(household_id));
CREATE POLICY recurring_bill_settlement_read ON public.recurring_bill_settlements FOR SELECT TO life_app
USING (public.is_household_member(household_id));
CREATE POLICY recurring_bill_writer ON public.recurring_bills TO life_migration USING (true);
CREATE POLICY recurring_bill_version_writer ON public.recurring_bill_versions TO life_migration USING (true);
CREATE POLICY recurring_bill_settlement_writer ON public.recurring_bill_settlements TO life_migration USING (true);
--> statement-breakpoint
-- Pays one term: an ordinary purchase through record_household_expense (all its rules and result codes) and the term's
-- settlement, both or neither. The bill row is locked first, so two people paying at once come one after the other and
-- the second gets 'already_settled'. The same request repeated gets the first answer.
-- Lock order: bill -> the ledger's own order (0008) -> settlement.
CREATE FUNCTION public.pay_recurring_bill_term(
  p_household text, p_bill uuid, p_term_month date, p_due_on date, p_request_key uuid,
  p_amount_minor bigint, p_expense_date date, p_source text, p_payer text, p_goal uuid
)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_actor text := nullif(current_setting('life_os.user_id', true), '');
  v_name text;
  v_category public.budget_category;
  v_settled public.recurring_bill_settlements%ROWTYPE;
  v_result text;
BEGIN
  IF NOT public.is_household_member(p_household) THEN
    RETURN 'forbidden';
  END IF;
  -- The checks below must see what the previous holder of the lock committed.
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'Bill payments require read committed isolation';
  END IF;
  SELECT b.name, b.category INTO v_name, v_category FROM public.recurring_bills AS b
  WHERE b.household_id = p_household AND b.id = p_bill
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;

  SELECT s.* INTO v_settled FROM public.recurring_bill_settlements AS s
  WHERE s.household_id = p_household AND s.bill_id = p_bill AND s.term_month = p_term_month;
  IF FOUND THEN
    IF v_settled.request_key = p_request_key AND v_settled.actor_user_id = v_actor THEN
      RETURN public.record_household_expense(
        p_household, p_request_key, v_name, v_category, p_amount_minor, p_expense_date, p_source, p_payer, p_goal
      );
    END IF;
    RETURN 'already_settled';
  END IF;
  -- The key already made a purchase that no longer settles this term (it was cancelled): never revive it.
  IF public.household_purchase_expense_id(p_household, p_request_key) IS NOT NULL THEN
    RETURN 'stale_request';
  END IF;

  v_result := public.record_household_expense(
    p_household, p_request_key, v_name, v_category, p_amount_minor, p_expense_date, p_source, p_payer, p_goal
  );
  IF v_result <> 'saved' THEN
    RETURN v_result;
  END IF;
  INSERT INTO public.recurring_bill_settlements (household_id, bill_id, term_month, due_on, status, expense_id, actor_user_id, request_key)
  VALUES (p_household, p_bill, p_term_month, p_due_on, 'paid',
          public.household_purchase_expense_id(p_household, p_request_key), v_actor, p_request_key);
  RETURN 'saved';
END;
$$;
REVOKE ALL ON FUNCTION public.pay_recurring_bill_term(text, uuid, date, date, uuid, bigint, date, text, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pay_recurring_bill_term(text, uuid, date, date, uuid, bigint, date, text, text, uuid) TO life_app;
--> statement-breakpoint
-- Settles a term without a new purchase: skips it (p_expense NULL) or attaches a purchase already in the budget.
CREATE FUNCTION public.settle_recurring_bill_term(p_household text, p_bill uuid, p_term_month date, p_due_on date, p_expense uuid)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_actor text := nullif(current_setting('life_os.user_id', true), '');
  v_settled public.recurring_bill_settlements%ROWTYPE;
BEGIN
  IF NOT public.is_household_member(p_household) THEN
    RETURN 'forbidden';
  END IF;
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'Bill payments require read committed isolation';
  END IF;
  PERFORM 1 FROM public.recurring_bills AS b WHERE b.household_id = p_household AND b.id = p_bill FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;
  SELECT s.* INTO v_settled FROM public.recurring_bill_settlements AS s
  WHERE s.household_id = p_household AND s.bill_id = p_bill AND s.term_month = p_term_month;
  IF FOUND THEN
    -- Repeating what is already so is not an error.
    RETURN CASE WHEN v_settled.expense_id IS NOT DISTINCT FROM p_expense THEN 'saved' ELSE 'already_settled' END;
  END IF;

  IF p_expense IS NOT NULL THEN
    -- The same lock a cancellation takes, so a purchase cannot be cancelled and attached at once.
    PERFORM 1 FROM public.expenses AS e WHERE e.household_id = p_household AND e.id = p_expense FOR UPDATE;
    IF NOT FOUND OR EXISTS (
      SELECT 1 FROM public.journal_entries AS j
      WHERE j.household_id = p_household AND j.expense_id = p_expense AND j.kind = 'cancellation'
    ) OR EXISTS (
      SELECT 1 FROM public.recurring_bill_settlements AS s WHERE s.household_id = p_household AND s.expense_id = p_expense
    ) THEN
      RETURN 'expense_unavailable';
    END IF;
  END IF;
  INSERT INTO public.recurring_bill_settlements (household_id, bill_id, term_month, due_on, status, expense_id, linked, actor_user_id)
  VALUES (p_household, p_bill, p_term_month, p_due_on, CASE WHEN p_expense IS NULL THEN 'skipped' ELSE 'paid' END,
          p_expense, p_expense IS NOT NULL, v_actor);
  RETURN 'saved';
END;
$$;
REVOKE ALL ON FUNCTION public.settle_recurring_bill_term(text, uuid, date, date, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.settle_recurring_bill_term(text, uuid, date, date, uuid) TO life_app;
--> statement-breakpoint
-- Takes back a skip or an attached purchase (which stays in the budget). A term paid with "Zapłacone" is taken back only
-- by cancelling its purchase, or the money would be spent twice.
CREATE FUNCTION public.reopen_recurring_bill_term(p_household text, p_bill uuid, p_term_month date)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
BEGIN
  IF NOT public.is_household_member(p_household) THEN
    RETURN 'forbidden';
  END IF;
  PERFORM 1 FROM public.recurring_bills AS b WHERE b.household_id = p_household AND b.id = p_bill FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;
  DELETE FROM public.recurring_bill_settlements AS s
  WHERE s.household_id = p_household AND s.bill_id = p_bill AND s.term_month = p_term_month
    AND (s.status = 'skipped' OR s.linked);
  IF NOT FOUND AND EXISTS (
    SELECT 1 FROM public.recurring_bill_settlements AS s
    WHERE s.household_id = p_household AND s.bill_id = p_bill AND s.term_month = p_term_month
  ) THEN
    RETURN 'already_settled';
  END IF;
  RETURN 'saved';
END;
$$;
REVOKE ALL ON FUNCTION public.reopen_recurring_bill_term(text, uuid, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reopen_recurring_bill_term(text, uuid, date) TO life_app;
--> statement-breakpoint
-- Cancelling a purchase puts its term back to be paid, also when an older application version cancels it. A refund does not.
CREATE FUNCTION public.reopen_cancelled_bill_term()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
BEGIN
  DELETE FROM public.recurring_bill_settlements
  WHERE household_id = NEW.household_id AND expense_id = NEW.expense_id;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.reopen_cancelled_bill_term() FROM PUBLIC;
CREATE TRIGGER recurring_bill_term_reopened
AFTER INSERT ON public.journal_entries
FOR EACH ROW WHEN (NEW.kind = 'cancellation')
EXECUTE FUNCTION public.reopen_cancelled_bill_term();
--> statement-breakpoint
-- For the data export: every contribution to the pool. A current member's present name; of a person who left only the name
-- this household saved last (in a month's plan or a purchase), never what the account is called now.
CREATE FUNCTION public.read_household_pool_contributions(p_household text)
RETURNS TABLE (contribution_date text, amount_minor bigint, name text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  SELECT to_char(j.contribution_date, 'YYYY-MM-DD'), l.credit_minor, coalesce(
    (SELECT u.name FROM public.member AS m JOIN public."user" AS u ON u.id = m.user_id
     WHERE m.organization_id = p_household AND m.user_id = a.participant_user_id),
    (SELECT p.participant_name FROM public.monthly_contribution_plans AS p
     WHERE p.household_id = p_household AND p.participant_user_id = a.participant_user_id
     ORDER BY p.month DESC LIMIT 1),
    (SELECT e.payer_name FROM public.journal_lines AS pl
     JOIN public.journal_entries AS pj ON pj.household_id = pl.household_id AND pj.id = pl.entry_id AND pj.kind = 'purchase'
     JOIN public.expenses AS e ON e.household_id = pj.household_id AND e.id = pj.expense_id
     WHERE pl.household_id = p_household AND pl.account_key = a.account_key
     ORDER BY pj.recorded_at DESC LIMIT 1)
  )
  FROM public.journal_entries AS j
  JOIN public.journal_lines AS l ON l.household_id = j.household_id AND l.entry_id = j.id AND l.credit_minor > 0
  JOIN public.ledger_accounts AS a ON a.household_id = l.household_id AND a.account_key = l.account_key
  WHERE public.is_household_member(p_household) AND j.household_id = p_household AND j.kind = 'contribution'
  ORDER BY j.contribution_date, j.recorded_at, j.id;
$$;
REVOKE ALL ON FUNCTION public.read_household_pool_contributions(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.read_household_pool_contributions(text) TO life_app;
--> statement-breakpoint
-- For the data export: money put aside for goals, taken back and spent. Amounts are signed, as stored.
CREATE FUNCTION public.read_household_savings_history(p_household text)
RETURNS TABLE (goal_id uuid, kind text, amount_minor bigint, expense_id uuid, recorded_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  SELECT e.goal_id, e.kind, e.amount_minor, e.expense_id, e.recorded_at
  FROM public.savings_goal_events AS e
  WHERE public.is_household_member(p_household) AND e.household_id = p_household
  ORDER BY e.recorded_at, e.id;
$$;
REVOKE ALL ON FUNCTION public.read_household_savings_history(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.read_household_savings_history(text) TO life_app;

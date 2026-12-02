CREATE TYPE "public"."journal_entry_kind" AS ENUM('purchase');--> statement-breakpoint
CREATE TYPE "public"."ledger_account_kind" AS ENUM('expense', 'member_funding');--> statement-breakpoint
CREATE TABLE "expenses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" text NOT NULL,
	"category" "budget_category" NOT NULL,
	"title" text NOT NULL,
	"amount_minor" bigint NOT NULL,
	"expense_date" date NOT NULL,
	"payer_name" text NOT NULL,
	CONSTRAINT "expenses_household_id_unique" UNIQUE("household_id","id"),
	CONSTRAINT "expenses_amount_positive" CHECK ("expenses"."amount_minor" > 0),
	CONSTRAINT "expenses_title_length" CHECK (char_length(btrim("expenses"."title")) BETWEEN 1 AND 160)
);
--> statement-breakpoint
CREATE TABLE "journal_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" text NOT NULL,
	"expense_id" uuid NOT NULL,
	"kind" "journal_entry_kind" NOT NULL,
	"actor_user_id" text NOT NULL,
	"request_key" uuid NOT NULL,
	"request_hash" text NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "journal_entries_household_id_unique" UNIQUE("household_id","id"),
	CONSTRAINT "journal_entries_request_unique" UNIQUE("household_id","actor_user_id","kind","request_key")
);
--> statement-breakpoint
CREATE TABLE "journal_lines" (
	"household_id" text NOT NULL,
	"entry_id" uuid NOT NULL,
	"line_number" integer NOT NULL,
	"account_key" text NOT NULL,
	"debit_minor" bigint NOT NULL,
	"credit_minor" bigint NOT NULL,
	CONSTRAINT "journal_lines_household_id_entry_id_line_number_pk" PRIMARY KEY("household_id","entry_id","line_number"),
	CONSTRAINT "journal_line_one_side" CHECK (
    ("journal_lines"."debit_minor" > 0 AND "journal_lines"."credit_minor" = 0)
    OR ("journal_lines"."credit_minor" > 0 AND "journal_lines"."debit_minor" = 0)
  )
);
--> statement-breakpoint
CREATE TABLE "ledger_accounts" (
	"household_id" text NOT NULL,
	"account_key" text NOT NULL,
	"kind" "ledger_account_kind" NOT NULL,
	"participant_user_id" text,
	CONSTRAINT "ledger_accounts_household_id_account_key_pk" PRIMARY KEY("household_id","account_key"),
	CONSTRAINT "ledger_account_identity" CHECK (
    ("ledger_accounts"."kind" = 'expense' AND "ledger_accounts"."participant_user_id" IS NULL AND "ledger_accounts"."account_key" = 'expense')
    OR ("ledger_accounts"."kind" = 'member_funding' AND "ledger_accounts"."participant_user_id" IS NOT NULL
      AND "ledger_accounts"."account_key" = 'member:' || "ledger_accounts"."participant_user_id")
  )
);
--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_household_id_organization_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_expense_fk" FOREIGN KEY ("household_id","expense_id") REFERENCES "public"."expenses"("household_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_entry_fk" FOREIGN KEY ("household_id","entry_id") REFERENCES "public"."journal_entries"("household_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_account_fk" FOREIGN KEY ("household_id","account_key") REFERENCES "public"."ledger_accounts"("household_id","account_key") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_accounts" ADD CONSTRAINT "ledger_accounts_household_id_organization_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "expenses_household_date_idx" ON "expenses" USING btree ("household_id","expense_date");--> statement-breakpoint
CREATE UNIQUE INDEX "journal_entries_purchase_unique" ON "journal_entries" USING btree ("household_id","expense_id") WHERE "journal_entries"."kind" = 'purchase';
--> statement-breakpoint
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expenses FORCE ROW LEVEL SECURITY;
ALTER TABLE public.journal_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.journal_entries FORCE ROW LEVEL SECURITY;
ALTER TABLE public.journal_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.journal_lines FORCE ROW LEVEL SECURITY;
ALTER TABLE public.ledger_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ledger_accounts FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT ON public.expenses TO life_app;
CREATE POLICY expense_read ON public.expenses FOR SELECT TO life_app
USING (public.is_household_member(household_id));
CREATE POLICY expense_ledger_writer ON public.expenses TO life_migration USING (true);
CREATE POLICY journal_entry_ledger_writer ON public.journal_entries TO life_migration USING (true);
CREATE POLICY journal_line_ledger_writer ON public.journal_lines TO life_migration USING (true);
CREATE POLICY account_ledger_writer ON public.ledger_accounts TO life_migration USING (true);
--> statement-breakpoint
-- K03. Only this command posts a privately paid purchase and its two equal ledger lines.
CREATE FUNCTION public.record_private_household_expense(
  p_household text, p_request_key uuid, p_title text, p_category public.budget_category,
  p_amount_minor bigint, p_expense_date date, p_payer text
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
  v_account_key text := 'member:' || p_payer;
  v_expense_id uuid;
  v_entry_id uuid;
BEGIN
  -- Acquire a membership lock so removal and posting cannot both pass on stale membership.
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
     OR p_request_key IS NULL OR p_payer IS NULL THEN
    RETURN 'invalid';
  END IF;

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

  SELECT u.name INTO v_payer_name FROM public.member AS m
  JOIN public."user" AS u ON u.id = m.user_id
  WHERE m.organization_id = p_household AND m.user_id = p_payer
  FOR KEY SHARE OF m;
  IF NOT FOUND THEN
    RETURN 'payer_unavailable';
  END IF;

  INSERT INTO public.expenses (household_id, category, title, amount_minor, expense_date, payer_name)
  VALUES (p_household, p_category, p_title, p_amount_minor, p_expense_date, v_payer_name)
  RETURNING id INTO v_expense_id;

  INSERT INTO public.ledger_accounts (household_id, account_key, kind, participant_user_id)
  VALUES (p_household, 'expense', 'expense', NULL), (p_household, v_account_key, 'member_funding', p_payer)
  ON CONFLICT (household_id, account_key) DO NOTHING;

  INSERT INTO public.journal_entries (household_id, expense_id, kind, actor_user_id, request_key, request_hash)
  VALUES (p_household, v_expense_id, 'purchase', v_actor, p_request_key, v_hash)
  RETURNING id INTO v_entry_id;

  INSERT INTO public.journal_lines (household_id, entry_id, line_number, account_key, debit_minor, credit_minor)
  VALUES (p_household, v_entry_id, 1, 'expense', p_amount_minor, 0),
         (p_household, v_entry_id, 2, v_account_key, 0, p_amount_minor);
  RETURN 'saved';
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.record_private_household_expense(text, uuid, text, public.budget_category, bigint, date, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_private_household_expense(text, uuid, text, public.budget_category, bigint, date, text) TO life_app;

CREATE TYPE "public"."budget_category" AS ENUM('housing', 'bills', 'food', 'transport', 'other');--> statement-breakpoint
CREATE TABLE "budget_lines" (
	"household_id" text NOT NULL,
	"month" date NOT NULL,
	"category" "budget_category" NOT NULL,
	"planned_minor" bigint NOT NULL,
	CONSTRAINT "budget_lines_household_id_month_category_pk" PRIMARY KEY("household_id","month","category"),
	CONSTRAINT "budget_line_nonnegative" CHECK ("budget_lines"."planned_minor" >= 0)
);
--> statement-breakpoint
CREATE TABLE "budget_months" (
	"household_id" text NOT NULL,
	"month" date NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "budget_months_household_id_month_pk" PRIMARY KEY("household_id","month"),
	CONSTRAINT "budget_month_start" CHECK (extract(day from "budget_months"."month") = 1),
	CONSTRAINT "budget_month_revision_positive" CHECK ("budget_months"."revision" > 0)
);
--> statement-breakpoint
CREATE TABLE "monthly_contribution_plans" (
	"household_id" text NOT NULL,
	"month" date NOT NULL,
	"participant_user_id" text NOT NULL,
	"participant_name" text NOT NULL,
	"planned_minor" bigint NOT NULL,
	CONSTRAINT "monthly_contribution_plans_household_id_month_participant_user_id_pk" PRIMARY KEY("household_id","month","participant_user_id"),
	CONSTRAINT "budget_contribution_nonnegative" CHECK ("monthly_contribution_plans"."planned_minor" >= 0)
);
--> statement-breakpoint
ALTER TABLE "budget_lines" ADD CONSTRAINT "budget_lines_month_fk" FOREIGN KEY ("household_id","month") REFERENCES "public"."budget_months"("household_id","month") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budget_months" ADD CONSTRAINT "budget_months_household_id_organization_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monthly_contribution_plans" ADD CONSTRAINT "monthly_contribution_plans_month_fk" FOREIGN KEY ("household_id","month") REFERENCES "public"."budget_months"("household_id","month") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
-- Return only the active roster of a household the current principal can access.
CREATE FUNCTION public.budget_household_members(household text)
RETURNS TABLE (user_id text, name text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  SELECT m.user_id, u.name
  FROM public.member AS m
  JOIN public."user" AS u ON u.id = m.user_id
  WHERE m.organization_id = household AND public.is_household_member(household);
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.budget_household_members(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.budget_household_members(text) TO life_app;
--> statement-breakpoint
ALTER TABLE public.budget_months ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.budget_months FORCE ROW LEVEL SECURITY;
ALTER TABLE public.budget_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.budget_lines FORCE ROW LEVEL SECURITY;
ALTER TABLE public.monthly_contribution_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.monthly_contribution_plans FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT ON public.budget_months, public.budget_lines, public.monthly_contribution_plans TO life_app;
GRANT UPDATE (revision) ON public.budget_months TO life_app;
GRANT UPDATE (planned_minor) ON public.budget_lines TO life_app;
GRANT UPDATE (participant_name, planned_minor) ON public.monthly_contribution_plans TO life_app;
--> statement-breakpoint
CREATE POLICY budget_month_access ON public.budget_months TO life_app
USING (public.is_household_member(household_id))
WITH CHECK (public.is_household_member(household_id));
--> statement-breakpoint
CREATE POLICY budget_line_access ON public.budget_lines TO life_app
USING (public.is_household_member(household_id))
WITH CHECK (public.is_household_member(household_id));
--> statement-breakpoint
CREATE POLICY budget_contribution_access ON public.monthly_contribution_plans TO life_app
USING (public.is_household_member(household_id))
WITH CHECK (EXISTS (
  SELECT 1 FROM public.budget_household_members(household_id) AS roster
  WHERE roster.user_id = participant_user_id
));

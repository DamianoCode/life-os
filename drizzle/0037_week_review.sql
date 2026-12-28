-- The weekly review ("Przegląd tygodnia"): its progress, dishes not wanted, and when it invites. New tables and columns with
-- defaults only, so an app version from before this migration keeps working.
CREATE TABLE "week_review_dismissals" (
	"user_id" text PRIMARY KEY NOT NULL,
	"week" date NOT NULL,
	CONSTRAINT "week_review_dismissal_monday" CHECK (EXTRACT(ISODOW FROM "week_review_dismissals"."week") = 1)
);
--> statement-breakpoint
CREATE TABLE "week_review_rejections" (
	"review_id" uuid NOT NULL,
	"day" date NOT NULL,
	"slot" text NOT NULL,
	"recipe_id" uuid NOT NULL,
	"closed" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "week_review_rejections_pk" PRIMARY KEY("review_id","day","slot","recipe_id"),
	CONSTRAINT "week_review_rejection_slot" CHECK ("week_review_rejections"."slot" IN ('sniadanie', 'obiad', 'kolacja', 'przekaska'))
);
--> statement-breakpoint
CREATE TABLE "week_review_steps" (
	"review_id" uuid NOT NULL,
	"step" text NOT NULL,
	"status" text NOT NULL,
	"user_id" text NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "week_review_steps_pk" PRIMARY KEY("review_id","step"),
	CONSTRAINT "week_review_step" CHECK ("week_review_steps"."step" IN ('miniony', 'tydzien', 'jadlospis', 'zakupy', 'podsumowanie')),
	CONSTRAINT "week_review_step_status" CHECK ("week_review_steps"."status" IN ('done', 'skipped'))
);
--> statement-breakpoint
CREATE TABLE "week_reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" text,
	"owner_user_id" text,
	"week" date NOT NULL,
	"started_by_user_id" text NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_by_user_id" text,
	"finished_at" timestamp with time zone,
	CONSTRAINT "week_reviews_household_week_unique" UNIQUE("household_id","week"),
	CONSTRAINT "week_reviews_owner_week_unique" UNIQUE("owner_user_id","week"),
	CONSTRAINT "week_review_one_owner" CHECK (num_nonnulls("week_reviews"."household_id", "week_reviews"."owner_user_id") = 1),
	CONSTRAINT "week_review_monday" CHECK (EXTRACT(ISODOW FROM "week_reviews"."week") = 1 AND "week_reviews"."week" BETWEEN '2000-01-01' AND '2100-12-31'),
	CONSTRAINT "week_review_finished" CHECK (("week_reviews"."finished_at" IS NULL) = ("week_reviews"."finished_by_user_id" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "notification_settings" ADD COLUMN "review_weekday" smallint DEFAULT 7 NOT NULL;--> statement-breakpoint
ALTER TABLE "notification_settings" ADD COLUMN "review_time" time DEFAULT '18:00' NOT NULL;--> statement-breakpoint
ALTER TABLE "notification_settings" ADD COLUMN "review_set_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "week_review_dismissals" ADD CONSTRAINT "week_review_dismissals_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "week_review_rejections" ADD CONSTRAINT "week_review_rejections_review_id_week_reviews_id_fk" FOREIGN KEY ("review_id") REFERENCES "public"."week_reviews"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "week_review_rejections" ADD CONSTRAINT "week_review_rejections_recipe_id_recipes_id_fk" FOREIGN KEY ("recipe_id") REFERENCES "public"."recipes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "week_review_steps" ADD CONSTRAINT "week_review_steps_review_id_week_reviews_id_fk" FOREIGN KEY ("review_id") REFERENCES "public"."week_reviews"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "week_review_steps" ADD CONSTRAINT "week_review_steps_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "week_reviews" ADD CONSTRAINT "week_reviews_household_id_organization_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "week_reviews" ADD CONSTRAINT "week_reviews_owner_user_id_user_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "week_reviews" ADD CONSTRAINT "week_reviews_started_by_user_id_user_id_fk" FOREIGN KEY ("started_by_user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "week_reviews" ADD CONSTRAINT "week_reviews_finished_by_user_id_user_id_fk" FOREIGN KEY ("finished_by_user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_settings" ADD CONSTRAINT "notification_settings_review_weekday" CHECK ("notification_settings"."review_weekday" BETWEEN 1 AND 7);
--> statement-breakpoint
ALTER TABLE public.week_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.week_reviews FORCE ROW LEVEL SECURITY;
ALTER TABLE public.week_review_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.week_review_steps FORCE ROW LEVEL SECURITY;
ALTER TABLE public.week_review_rejections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.week_review_rejections FORCE ROW LEVEL SECURITY;
ALTER TABLE public.week_review_dismissals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.week_review_dismissals FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT ON public.week_reviews, public.week_review_steps, public.week_review_rejections, public.week_review_dismissals TO life_app;
GRANT UPDATE (finished_by_user_id, finished_at) ON public.week_reviews TO life_app;
GRANT UPDATE (status, user_id, at) ON public.week_review_steps TO life_app;
GRANT UPDATE (closed), DELETE ON public.week_review_rejections TO life_app;
GRANT UPDATE (week) ON public.week_review_dismissals TO life_app;
GRANT UPDATE (review_weekday, review_time, review_set_at) ON public.notification_settings TO life_app;
--> statement-breakpoint
-- A household's review belongs to its members, one without a household to its owner. Whoever writes signs with their own name,
-- and a finished review keeps the one who finished it.
CREATE POLICY week_review_read ON public.week_reviews FOR SELECT TO life_app
USING (owner_user_id = nullif(current_setting('life_os.user_id', true), '') OR public.is_household_member(household_id));
CREATE POLICY week_review_start ON public.week_reviews FOR INSERT TO life_app
WITH CHECK (
  (owner_user_id = nullif(current_setting('life_os.user_id', true), '') OR public.is_household_member(household_id))
  AND started_by_user_id = nullif(current_setting('life_os.user_id', true), '') AND finished_at IS NULL
);
CREATE POLICY week_review_finish ON public.week_reviews FOR UPDATE TO life_app
USING (
  (owner_user_id = nullif(current_setting('life_os.user_id', true), '') OR public.is_household_member(household_id))
  AND finished_at IS NULL
)
WITH CHECK (finished_by_user_id = nullif(current_setting('life_os.user_id', true), ''));
-- Steps and rejections are as visible as their review: the subquery runs under the policy above.
CREATE POLICY week_review_step_read ON public.week_review_steps FOR SELECT TO life_app
USING (EXISTS (SELECT 1 FROM public.week_reviews AS r WHERE r.id = week_review_steps.review_id));
CREATE POLICY week_review_step_create ON public.week_review_steps FOR INSERT TO life_app
WITH CHECK (user_id = nullif(current_setting('life_os.user_id', true), '')
  AND EXISTS (SELECT 1 FROM public.week_reviews AS r WHERE r.id = week_review_steps.review_id));
CREATE POLICY week_review_step_update ON public.week_review_steps FOR UPDATE TO life_app
USING (EXISTS (SELECT 1 FROM public.week_reviews AS r WHERE r.id = week_review_steps.review_id))
WITH CHECK (user_id = nullif(current_setting('life_os.user_id', true), ''));
CREATE POLICY week_review_rejection_member ON public.week_review_rejections TO life_app
USING (EXISTS (SELECT 1 FROM public.week_reviews AS r WHERE r.id = week_review_rejections.review_id))
WITH CHECK (EXISTS (SELECT 1 FROM public.week_reviews AS r WHERE r.id = week_review_rejections.review_id));
CREATE POLICY week_review_dismissal_owner ON public.week_review_dismissals TO life_app
USING (user_id = nullif(current_setting('life_os.user_id', true), ''))
WITH CHECK (user_id = nullif(current_setting('life_os.user_id', true), ''));

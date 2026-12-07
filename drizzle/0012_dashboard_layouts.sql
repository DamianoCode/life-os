CREATE TABLE "dashboard_layouts" (
	"user_id" text PRIMARY KEY NOT NULL,
	"widgets" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "dashboard_layout_widgets_array" CHECK (case
    when jsonb_typeof("dashboard_layouts"."widgets") = 'array' then jsonb_array_length("dashboard_layouts"."widgets") <= 32
    else false
  end)
);
--> statement-breakpoint
ALTER TABLE "dashboard_layouts" ADD CONSTRAINT "dashboard_layouts_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE public.dashboard_layouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dashboard_layouts FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON public.dashboard_layouts TO life_app;
GRANT UPDATE (widgets, updated_at) ON public.dashboard_layouts TO life_app;
--> statement-breakpoint
CREATE POLICY dashboard_layout_owner ON public.dashboard_layouts TO life_app
USING (user_id = nullif(current_setting('life_os.user_id', true), ''))
WITH CHECK (user_id = nullif(current_setting('life_os.user_id', true), ''));

-- Private ICS subscription links (one per person). Only the SHA-256 of the token is stored.
CREATE TABLE "calendar_feeds" (
	"user_id" text PRIMARY KEY NOT NULL,
	"token_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone,
	CONSTRAINT "calendar_feeds_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "calendar_feed_token_hash" CHECK ("calendar_feeds"."token_hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "calendar_feeds" ADD CONSTRAINT "calendar_feeds_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE public.calendar_feeds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.calendar_feeds FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON public.calendar_feeds TO life_app;
GRANT UPDATE (token_hash, created_at, last_used_at) ON public.calendar_feeds TO life_app;
--> statement-breakpoint
-- A person sees and changes only their own link.
CREATE POLICY calendar_feed_owner ON public.calendar_feeds TO life_app
USING (user_id = nullif(current_setting('life_os.user_id', true), ''))
WITH CHECK (user_id = nullif(current_setting('life_os.user_id', true), ''));
--> statement-breakpoint
-- The lookup below runs as the table owner, which FORCE ROW LEVEL SECURITY also restricts: it may read every link.
CREATE POLICY calendar_feed_lookup ON public.calendar_feeds FOR SELECT TO life_migration USING (true);
--> statement-breakpoint
-- The feed route has no session: the token's hash names the person, whose events are then read as them (RLS).
-- Unknown and disabled links are the same thing (no row), so the answer never tells them apart.
CREATE FUNCTION public.calendar_feed_user(p_token_hash text)
RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  SELECT f.user_id FROM public.calendar_feeds AS f WHERE f.token_hash = p_token_hash;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.calendar_feed_user(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.calendar_feed_user(text) TO life_app;

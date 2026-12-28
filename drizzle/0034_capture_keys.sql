CREATE TABLE "capture_keys" (
	"user_id" text NOT NULL,
	"entry_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"content_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "capture_keys_pk" PRIMARY KEY("user_id","entry_id"),
	CONSTRAINT "capture_key_kind" CHECK ("capture_keys"."kind" IN ('task', 'event', 'expense', 'pantry')),
	CONSTRAINT "capture_key_content_hash" CHECK ("capture_keys"."content_hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "capture_keys" ADD CONSTRAINT "capture_keys_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "capture_keys_age_idx" ON "capture_keys" USING btree ("user_id","created_at");
--> statement-breakpoint
ALTER TABLE public.capture_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.capture_keys FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON public.capture_keys TO life_app;
--> statement-breakpoint
-- A key belongs to the person who saved the entry; nobody else reads or writes it, also within a household.
CREATE POLICY capture_key_read ON public.capture_keys FOR SELECT TO life_app
USING (user_id = nullif(current_setting('life_os.user_id', true), ''));
CREATE POLICY capture_key_insert ON public.capture_keys FOR INSERT TO life_app
WITH CHECK (user_id = nullif(current_setting('life_os.user_id', true), ''));
-- Cleaning up reaches only old keys. The same number of days as `captureKeyDays` (src/modules/capture/save.ts).
CREATE POLICY capture_key_cleanup ON public.capture_keys FOR DELETE TO life_app
USING (user_id = nullif(current_setting('life_os.user_id', true), '') AND created_at < now() - interval '90 days');

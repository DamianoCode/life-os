-- One photo per recipe, kept in the database, so access, backups and restoring cover it like everything else. Everything
-- here is additive, so an app version from before it keeps working.

-- The target of the photo's foreign key, which holds a photo in its recipe's household.
ALTER TABLE "recipes" ADD CONSTRAINT "recipes_household_id_unique" UNIQUE("household_id","id");--> statement-breakpoint
CREATE TABLE "recipe_photos" (
	"recipe_id" uuid PRIMARY KEY NOT NULL,
	"household_id" text NOT NULL,
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"photo" bytea NOT NULL,
	"thumbnail" bytea NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"bytes" integer GENERATED ALWAYS AS (octet_length(photo) + octet_length(thumbnail)) STORED NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recipe_photos_id_unique" UNIQUE("id"),
	CONSTRAINT "recipe_photo_size" CHECK (octet_length("recipe_photos"."photo") BETWEEN 1 AND 409600),
	CONSTRAINT "recipe_photo_thumbnail_size" CHECK (octet_length("recipe_photos"."thumbnail") BETWEEN 1 AND 61440),
	CONSTRAINT "recipe_photo_dimensions" CHECK ("recipe_photos"."width" BETWEEN 1 AND 1200 AND "recipe_photos"."height" BETWEEN 1 AND 1200)
);
--> statement-breakpoint
ALTER TABLE "recipe_photos" ADD CONSTRAINT "recipe_photos_recipe_fk" FOREIGN KEY ("household_id","recipe_id") REFERENCES "public"."recipes"("household_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
-- A JPEG does not get smaller, so PostgreSQL does not try.
ALTER TABLE public.recipe_photos ALTER COLUMN photo SET STORAGE EXTERNAL, ALTER COLUMN thumbnail SET STORAGE EXTERNAL;
--> statement-breakpoint
ALTER TABLE public.recipe_photos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recipe_photos FORCE ROW LEVEL SECURITY;
-- No UPDATE: a new photo is a new row with a new id, because browsers keep the picture under its id for days.
GRANT SELECT, DELETE ON public.recipe_photos TO life_app;
GRANT INSERT (recipe_id, household_id, id, photo, thumbnail, width, height, created_at) ON public.recipe_photos TO life_app;
CREATE POLICY recipe_photo_household_access ON public.recipe_photos TO life_app
USING (household_id = ANY (ARRAY(SELECT public.current_household_ids())))
WITH CHECK (public.is_household_member(household_id));
--> statement-breakpoint
-- Like `enforce_row_limit` (0038), but counts bytes, from the `bytes` column and never from the pictures. Arguments: the
-- column that says whose the rows are, and the limit. Always waits for the household's other photo being saved, so parallel
-- ones cannot pass the limit together. A replaced photo is deleted before, in the same transaction, so it does not count.
-- That works only when the sum sees what the others have just committed, hence the isolation level. It counts as whoever
-- inserts; when that person has been switched off meanwhile, nothing can be counted and nothing is let in.
CREATE FUNCTION public.enforce_photo_limit()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
DECLARE
  maximum constant bigint := TG_ARGV[1]::bigint;
  used bigint;
BEGIN
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'Photos are saved only at READ COMMITTED' USING ERRCODE = 'feature_not_supported';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('row-limit:' || TG_TABLE_NAME || ':' || NEW.household_id, 0));
  SELECT sum(bytes) INTO used FROM public.recipe_photos WHERE household_id = NEW.household_id;
  IF used IS NULL OR used > maximum THEN
    RAISE EXCEPTION 'Photo limit reached' USING ERRCODE = 'LFL01', TABLE = TG_TABLE_NAME;
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.enforce_photo_limit() FROM PUBLIC;
--> statement-breakpoint
-- The same number as in `rowLimits` (src/db/row-limit.ts), as with the other limits. A row at a time: a transition table
-- would hold a second copy of every picture.
CREATE TRIGGER row_limit AFTER INSERT ON public.recipe_photos
FOR EACH ROW EXECUTE FUNCTION public.enforce_photo_limit('household_id', 209715200);

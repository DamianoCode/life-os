-- Three decisions after the security review: who may start a household, a password reset that also ends the calendar link,
-- and how much one household or person may store. Everything here is additive, so an app version from before it keeps working.

-- The invitation's row is spent when the account is created, so the right it gave is kept with the account. An account
-- created by an older app version gets `false`; an administrator can grant the right on "Zaproszenia do aplikacji".
ALTER TABLE "user" ADD COLUMN "can_create_households" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
-- Whoever already runs a household of their own keeps the right.
UPDATE public."user" AS u SET can_create_households = true
WHERE EXISTS (SELECT 1 FROM public.member AS m WHERE m.user_id = u.id AND 'owner' = ANY (string_to_array(m.role, ',')));
--> statement-breakpoint
-- A password reset ends the sessions and the calendar link in one transaction of the sign-in role. It may find a person's
-- link and delete it, never read the token's hash.
GRANT SELECT (user_id), DELETE ON public.calendar_feeds TO life_auth;
CREATE POLICY calendar_feed_reset_find ON public.calendar_feeds FOR SELECT TO life_auth USING (true);
CREATE POLICY calendar_feed_reset ON public.calendar_feeds FOR DELETE TO life_auth USING (true);
--> statement-breakpoint
-- The daily limit on cookbook saves is per person, so it also counts saves in households the person has left.
CREATE POLICY cookbook_import_author_read ON public.cookbook_imports FOR SELECT TO life_app
USING (created_by_user_id = nullif(current_setting('life_os.user_id', true), ''));
--> statement-breakpoint
-- Refuses rows over a limit, whichever way they come. Arguments: the column that says whose the rows are, and the limit.
-- It counts as whoever inserts (no owner's rights): a member sees every row of the household, a person every row of theirs.
-- Close to the limit the inserts wait for each other, so parallel ones cannot pass it together. Far below it they do not
-- wait: the margin is more than the app's few database connections can add at once.
CREATE FUNCTION public.enforce_row_limit()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
DECLARE
  owner_column constant text := TG_ARGV[0];
  maximum constant integer := TG_ARGV[1]::integer;
  margin constant integer := 5000;
  owner_value text;
  counting text;
  used integer;
BEGIN
  FOR owner_value IN EXECUTE format('SELECT DISTINCT %I::text FROM new_rows ORDER BY 1', owner_column) LOOP
    counting := format('SELECT count(*) FROM (SELECT 1 FROM public.%I WHERE %I = %L LIMIT %s) AS counted',
      TG_TABLE_NAME, owner_column, owner_value, maximum + 1);
    EXECUTE counting INTO used;
    IF used > maximum - margin THEN
      PERFORM pg_advisory_xact_lock(hashtextextended('row-limit:' || TG_TABLE_NAME || ':' || owner_value, 0));
      EXECUTE counting INTO used;
      IF used > maximum THEN
        RAISE EXCEPTION 'Row limit reached' USING ERRCODE = 'LFL01', TABLE = TG_TABLE_NAME;
      END IF;
    END IF;
  END LOOP;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
-- The same for changed occurrences, which belong to the author of their event.
CREATE FUNCTION public.enforce_event_exception_limit()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
DECLARE
  maximum constant integer := TG_ARGV[0]::integer;
  margin constant integer := 5000;
  author text;
  used integer;
BEGIN
  FOR author IN
    SELECT DISTINCT e.owner_user_id FROM new_rows AS n JOIN public.calendar_events AS e ON e.id = n.event_id ORDER BY 1
  LOOP
    FOR attempt IN 1..2 LOOP
      SELECT count(*) INTO used FROM (
        SELECT 1 FROM public.calendar_events AS e JOIN public.calendar_event_exceptions AS x ON x.event_id = e.id
        WHERE e.owner_user_id = author LIMIT maximum + 1
      ) AS counted;
      EXIT WHEN used <= maximum - margin;
      IF attempt = 2 AND used > maximum THEN
        RAISE EXCEPTION 'Row limit reached' USING ERRCODE = 'LFL01', TABLE = TG_TABLE_NAME;
      END IF;
      PERFORM pg_advisory_xact_lock(hashtextextended('row-limit:' || TG_TABLE_NAME || ':' || author, 0));
    END LOOP;
  END LOOP;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.enforce_row_limit(), public.enforce_event_exception_limit() FROM PUBLIC;
--> statement-breakpoint
-- The limits. The same numbers as `rowLimits` (src/db/row-limit.ts), which has the messages; a test compares them.
CREATE TRIGGER row_limit AFTER INSERT ON public.recipes REFERENCING NEW TABLE AS new_rows
FOR EACH STATEMENT EXECUTE FUNCTION public.enforce_row_limit('household_id', 3000);
CREATE TRIGGER row_limit AFTER INSERT ON public.tasks REFERENCING NEW TABLE AS new_rows
FOR EACH STATEMENT EXECUTE FUNCTION public.enforce_row_limit('task_list_id', 50000);
CREATE TRIGGER row_limit AFTER INSERT ON public.task_series REFERENCING NEW TABLE AS new_rows
FOR EACH STATEMENT EXECUTE FUNCTION public.enforce_row_limit('task_list_id', 10000);
CREATE TRIGGER row_limit AFTER INSERT ON public.calendar_events REFERENCING NEW TABLE AS new_rows
FOR EACH STATEMENT EXECUTE FUNCTION public.enforce_row_limit('owner_user_id', 20000);
CREATE TRIGGER row_limit AFTER INSERT ON public.calendar_event_exceptions REFERENCING NEW TABLE AS new_rows
FOR EACH STATEMENT EXECUTE FUNCTION public.enforce_event_exception_limit(20000);
CREATE TRIGGER row_limit AFTER INSERT ON public.shopping_list_items REFERENCING NEW TABLE AS new_rows
FOR EACH STATEMENT EXECUTE FUNCTION public.enforce_row_limit('household_id', 20000);
CREATE TRIGGER row_limit AFTER INSERT ON public.shopping_list_changes REFERENCING NEW TABLE AS new_rows
FOR EACH STATEMENT EXECUTE FUNCTION public.enforce_row_limit('household_id', 100000);
CREATE TRIGGER row_limit AFTER INSERT ON public.pantry_items REFERENCING NEW TABLE AS new_rows
FOR EACH STATEMENT EXECUTE FUNCTION public.enforce_row_limit('household_id', 20000);
CREATE TRIGGER row_limit AFTER INSERT ON public.pantry_operations REFERENCING NEW TABLE AS new_rows
FOR EACH STATEMENT EXECUTE FUNCTION public.enforce_row_limit('household_id', 50000);
CREATE TRIGGER row_limit AFTER INSERT ON public.meal_plan_entries REFERENCING NEW TABLE AS new_rows
FOR EACH STATEMENT EXECUTE FUNCTION public.enforce_row_limit('household_id', 50000);
CREATE TRIGGER row_limit AFTER INSERT ON public.meal_plan_imports REFERENCING NEW TABLE AS new_rows
FOR EACH STATEMENT EXECUTE FUNCTION public.enforce_row_limit('household_id', 50000);
CREATE TRIGGER row_limit AFTER INSERT ON public.journal_entries REFERENCING NEW TABLE AS new_rows
FOR EACH STATEMENT EXECUTE FUNCTION public.enforce_row_limit('household_id', 100000);
CREATE TRIGGER row_limit AFTER INSERT ON public.savings_goals REFERENCING NEW TABLE AS new_rows
FOR EACH STATEMENT EXECUTE FUNCTION public.enforce_row_limit('household_id', 300);
CREATE TRIGGER row_limit AFTER INSERT ON public.savings_goal_events REFERENCING NEW TABLE AS new_rows
FOR EACH STATEMENT EXECUTE FUNCTION public.enforce_row_limit('household_id', 50000);
CREATE TRIGGER row_limit AFTER INSERT ON public.recurring_bills REFERENCING NEW TABLE AS new_rows
FOR EACH STATEMENT EXECUTE FUNCTION public.enforce_row_limit('household_id', 300);
CREATE TRIGGER row_limit AFTER INSERT ON public.price_entries REFERENCING NEW TABLE AS new_rows
FOR EACH STATEMENT EXECUTE FUNCTION public.enforce_row_limit('household_id', 100000);
CREATE TRIGGER row_limit AFTER INSERT ON public.price_products REFERENCING NEW TABLE AS new_rows
FOR EACH STATEMENT EXECUTE FUNCTION public.enforce_row_limit('household_id', 20000);
CREATE TRIGGER row_limit AFTER INSERT ON public.capture_keys REFERENCING NEW TABLE AS new_rows
FOR EACH STATEMENT EXECUTE FUNCTION public.enforce_row_limit('user_id', 50000);
CREATE TRIGGER row_limit AFTER INSERT ON public.week_review_rejections REFERENCING NEW TABLE AS new_rows
FOR EACH STATEMENT EXECUTE FUNCTION public.enforce_row_limit('review_id', 2000);

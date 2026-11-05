-- Custom SQL migration (drizzle-kit generate --custom): triggers are not in schema.ts. An app can have 4 tables, up from
-- 3 (MAX_TABLES_PER_APP in packages/shared/src/domain/limits.ts). The function is replaced in place, so the trigger made
-- in 0000_baseline keeps calling it, and it keeps its SECURITY DEFINER, search_path, error code and constraint name.
-- Nothing is rewritten: an app made before keeps its tables and may now add one more.
CREATE OR REPLACE FUNCTION "collections_limit"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF (SELECT count(*) FROM "collections" WHERE "app_id" = NEW."app_id") >= 4 THEN
    RAISE EXCEPTION 'An app can have at most 4 tables' USING ERRCODE = 'check_violation', CONSTRAINT = 'tables_per_app_limit';
  END IF;
  RETURN NEW;
END;
$$;

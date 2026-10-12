-- Starters (Storelah's general bases, listed on the Build page) and a short "Good for" line on every template.
-- pnpm templates:seed marks the starters and writes the defaults' own lines; existing rows start as neither.
ALTER TABLE "templates" ADD COLUMN "starter" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "templates" ADD COLUMN "good_for" text DEFAULT '' NOT NULL;--> statement-breakpoint
-- templates_guard (0023) now also keeps app_user from marking a template as a starter: only the seed (owner) can.
CREATE OR REPLACE FUNCTION "templates_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_user = 'app_user' THEN
    IF TG_OP = 'INSERT' THEN
      NEW."adopt_count" := 0;
      NEW."created_at" := now();
      NEW."starter" := false;
    ELSE
      NEW."adopt_count" := OLD."adopt_count";
      NEW."slug" := OLD."slug";
      NEW."created_at" := OLD."created_at";
      NEW."starter" := OLD."starter";
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

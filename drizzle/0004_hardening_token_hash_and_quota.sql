ALTER TABLE "monitored_sites" RENAME COLUMN "verification_token" TO "verification_token_hash";--> statement-breakpoint
UPDATE "monitored_sites" SET "verification_token_hash" = NULL WHERE "verification_token_hash" LIKE 'aegis-verify-%';--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."enforce_monitored_sites_quota"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  PERFORM 1 FROM "public"."users" WHERE "id" = NEW."user_id" FOR UPDATE;
  IF (SELECT count(*) FROM "public"."monitored_sites" WHERE "user_id" = NEW."user_id") >= 10 THEN
    RAISE EXCEPTION 'AEGIS_SITE_QUOTA_EXCEEDED' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
DROP TRIGGER IF EXISTS "monitored_sites_quota_trigger" ON "public"."monitored_sites";--> statement-breakpoint
CREATE TRIGGER "monitored_sites_quota_trigger"
BEFORE INSERT ON "public"."monitored_sites"
FOR EACH ROW
EXECUTE FUNCTION "public"."enforce_monitored_sites_quota"();

CREATE TYPE "public"."scan_lifecycle_status" AS ENUM('QUEUED', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED');--> statement-breakpoint
ALTER TYPE "public"."finding_category" ADD VALUE 'DNS' BEFORE 'AI';--> statement-breakpoint
ALTER TABLE "scans" ALTER COLUMN "status" SET DEFAULT 'UNKNOWN';--> statement-breakpoint
ALTER TABLE "scans" ALTER COLUMN "headers_hash" SET DEFAULT '';--> statement-breakpoint
ALTER TABLE "scans" ALTER COLUMN "headers_json" SET DEFAULT '{}'::jsonb;--> statement-breakpoint
ALTER TABLE "scans" ADD COLUMN "lifecycle_status" "scan_lifecycle_status" DEFAULT 'QUEUED' NOT NULL;--> statement-breakpoint
ALTER TABLE "scans" ADD COLUMN "error_message" text;--> statement-breakpoint
ALTER TABLE "scans" ADD COLUMN "started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "scans" ADD COLUMN "completed_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "scans_site_lifecycle_idx" ON "scans" USING btree ("site_id","lifecycle_status");
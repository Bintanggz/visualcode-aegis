CREATE TYPE "public"."verification_method" AS ENUM('DNS_TXT', 'HTTP_WELL_KNOWN');--> statement-breakpoint
CREATE TYPE "public"."verification_status" AS ENUM('UNVERIFIED', 'PENDING', 'VERIFIED', 'EXPIRED');--> statement-breakpoint
CREATE TABLE "rate_limits" (
	"key" text PRIMARY KEY NOT NULL,
	"count" integer DEFAULT 1 NOT NULL,
	"window_expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "monitored_sites" ADD COLUMN "verification_status" "verification_status" DEFAULT 'UNVERIFIED' NOT NULL;--> statement-breakpoint
ALTER TABLE "monitored_sites" ADD COLUMN "verification_method" "verification_method";--> statement-breakpoint
ALTER TABLE "monitored_sites" ADD COLUMN "verification_token" text;--> statement-breakpoint
ALTER TABLE "monitored_sites" ADD COLUMN "verification_expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "monitored_sites" ADD COLUMN "verified_at" timestamp with time zone;
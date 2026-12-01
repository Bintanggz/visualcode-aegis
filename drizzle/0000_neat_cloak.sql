CREATE TYPE "public"."finding_category" AS ENUM('HTTP', 'TLS', 'HEADERS', 'AI');--> statement-breakpoint
CREATE TYPE "public"."finding_severity" AS ENUM('CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFO');--> statement-breakpoint
CREATE TYPE "public"."finding_source" AS ENUM('SCANNER', 'AI');--> statement-breakpoint
CREATE TYPE "public"."notification_channel" AS ENUM('TELEGRAM');--> statement-breakpoint
CREATE TYPE "public"."notification_status" AS ENUM('SENT', 'FAILED', 'SKIPPED');--> statement-breakpoint
CREATE TYPE "public"."scan_trigger" AS ENUM('MANUAL', 'CRON', 'TELEGRAM');--> statement-breakpoint
CREATE TYPE "public"."site_status" AS ENUM('UP', 'DEGRADED', 'DOWN', 'UNKNOWN');--> statement-breakpoint
CREATE TYPE "public"."tls_state" AS ENUM('OK', 'WARN_14D', 'CRIT_3D', 'EXPIRED', 'ERROR', 'NONE');--> statement-breakpoint
CREATE TABLE "monitored_sites" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"url" text NOT NULL,
	"hostname" text NOT NULL,
	"label" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"last_status" "site_status" DEFAULT 'UNKNOWN' NOT NULL,
	"last_tls_state" "tls_state" DEFAULT 'NONE' NOT NULL,
	"last_checked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"site_id" uuid NOT NULL,
	"scan_id" uuid,
	"channel" "notification_channel" DEFAULT 'TELEGRAM' NOT NULL,
	"severity" "finding_severity" NOT NULL,
	"message" text NOT NULL,
	"status" "notification_status" NOT NULL,
	"error_detail" text,
	"sent_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "scan_findings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"scan_id" uuid NOT NULL,
	"site_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"source" "finding_source" NOT NULL,
	"severity" "finding_severity" NOT NULL,
	"category" "finding_category" NOT NULL,
	"title" text NOT NULL,
	"description" text NOT NULL,
	"remediation" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "scans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"trigger" "scan_trigger" NOT NULL,
	"status" "site_status" NOT NULL,
	"http_status" integer,
	"latency_ms" integer,
	"redirect_count" integer DEFAULT 0 NOT NULL,
	"error_code" text,
	"tls_valid" boolean,
	"tls_issuer" text,
	"tls_valid_to" timestamp with time zone,
	"tls_days_remaining" integer,
	"headers_score" integer DEFAULT 0 NOT NULL,
	"headers_grade" text DEFAULT 'F' NOT NULL,
	"headers_hash" text NOT NULL,
	"headers_json" jsonb NOT NULL,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "telegram_connections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"chat_id" text NOT NULL,
	"username" text,
	"alerts_enabled" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "telegram_connections_user_id_unique" UNIQUE("user_id"),
	CONSTRAINT "telegram_connections_chat_id_unique" UNIQUE("chat_id")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"name" text,
	"image" text,
	"email_verified" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
ALTER TABLE "monitored_sites" ADD CONSTRAINT "monitored_sites_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_site_id_monitored_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."monitored_sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_scan_id_scans_id_fk" FOREIGN KEY ("scan_id") REFERENCES "public"."scans"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scan_findings" ADD CONSTRAINT "scan_findings_scan_id_scans_id_fk" FOREIGN KEY ("scan_id") REFERENCES "public"."scans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scan_findings" ADD CONSTRAINT "scan_findings_site_id_monitored_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."monitored_sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scan_findings" ADD CONSTRAINT "scan_findings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scans" ADD CONSTRAINT "scans_site_id_monitored_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."monitored_sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scans" ADD CONSTRAINT "scans_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "telegram_connections" ADD CONSTRAINT "telegram_connections_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "monitored_sites_user_url_uidx" ON "monitored_sites" USING btree ("user_id","url");--> statement-breakpoint
CREATE INDEX "monitored_sites_user_id_idx" ON "monitored_sites" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "monitored_sites_cron_idx" ON "monitored_sites" USING btree ("is_active","last_checked_at");--> statement-breakpoint
CREATE INDEX "notifications_user_sent_idx" ON "notifications" USING btree ("user_id","sent_at");--> statement-breakpoint
CREATE INDEX "notifications_site_id_idx" ON "notifications" USING btree ("site_id");--> statement-breakpoint
CREATE INDEX "scan_findings_scan_id_idx" ON "scan_findings" USING btree ("scan_id");--> statement-breakpoint
CREATE INDEX "scan_findings_site_id_idx" ON "scan_findings" USING btree ("site_id");--> statement-breakpoint
CREATE INDEX "scan_findings_user_id_idx" ON "scan_findings" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "scans_site_checked_idx" ON "scans" USING btree ("site_id","checked_at");--> statement-breakpoint
CREATE INDEX "scans_user_checked_idx" ON "scans" USING btree ("user_id","checked_at");
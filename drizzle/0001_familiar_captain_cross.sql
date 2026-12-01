ALTER TABLE "notifications" DROP CONSTRAINT "notifications_user_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "notifications" DROP CONSTRAINT "notifications_site_id_monitored_sites_id_fk";
--> statement-breakpoint
ALTER TABLE "notifications" DROP CONSTRAINT "notifications_scan_id_scans_id_fk";
--> statement-breakpoint
ALTER TABLE "scan_findings" DROP CONSTRAINT "scan_findings_scan_id_scans_id_fk";
--> statement-breakpoint
ALTER TABLE "scan_findings" DROP CONSTRAINT "scan_findings_site_id_monitored_sites_id_fk";
--> statement-breakpoint
ALTER TABLE "scan_findings" DROP CONSTRAINT "scan_findings_user_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "scans" DROP CONSTRAINT "scans_site_id_monitored_sites_id_fk";
--> statement-breakpoint
ALTER TABLE "scans" DROP CONSTRAINT "scans_user_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "monitored_sites" ADD CONSTRAINT "monitored_sites_id_user_uq" UNIQUE("id","user_id");--> statement-breakpoint
ALTER TABLE "scans" ADD CONSTRAINT "scans_id_site_user_uq" UNIQUE("id","site_id","user_id");--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_site_user_fk" FOREIGN KEY ("site_id","user_id") REFERENCES "public"."monitored_sites"("id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_scan_site_user_fk" FOREIGN KEY ("scan_id","site_id","user_id") REFERENCES "public"."scans"("id","site_id","user_id") ON DELETE set null ("scan_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scan_findings" ADD CONSTRAINT "scan_findings_scan_site_user_fk" FOREIGN KEY ("scan_id","site_id","user_id") REFERENCES "public"."scans"("id","site_id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scans" ADD CONSTRAINT "scans_site_user_fk" FOREIGN KEY ("site_id","user_id") REFERENCES "public"."monitored_sites"("id","user_id") ON DELETE cascade ON UPDATE no action;
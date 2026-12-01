import { getTableName } from "drizzle-orm";
import { getTableConfig } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import { getDb } from "@/db";
import * as schema from "@/db/schema";

describe("Phase 1 Database Foundation — 6-Table Schema & Composite Integrity", () => {
  it("exports the 6 core tables plus accounts for DrizzleAdapter", () => {
    expect(getTableName(schema.users)).toBe("users");
    expect(getTableName(schema.accounts)).toBe("accounts");
    expect(getTableName(schema.monitoredSites)).toBe("monitored_sites");
    expect(getTableName(schema.scans)).toBe("scans");
    expect(getTableName(schema.scanFindings)).toBe("scan_findings");
    expect(getTableName(schema.telegramConnections)).toBe(
      "telegram_connections"
    );
    expect(getTableName(schema.notifications)).toBe("notifications");
  });

  it("uses UUID primary keys on all 6 tables", () => {
    const tables = [
      schema.users,
      schema.monitoredSites,
      schema.scans,
      schema.scanFindings,
      schema.telegramConnections,
      schema.notifications,
    ];

    for (const table of tables) {
      const cfg = getTableConfig(table);
      const idCol = cfg.columns.find((c) => c.name === "id");
      expect(idCol).toBeDefined();
      expect(idCol?.dataType).toBe("string");
      expect(idCol?.columnType).toBe("PgUUID");
      expect(idCol?.primary).toBe(true);
    }
  });

  it("enforces composite unique constraints and composite foreign keys", () => {
    const sitesCfg = getTableConfig(schema.monitoredSites);
    expect(
      sitesCfg.uniqueConstraints.some(
        (u) => u.name === "monitored_sites_id_user_uq"
      )
    ).toBe(true);
    expect(sitesCfg.foreignKeys.length).toBe(1);
    expect(sitesCfg.foreignKeys[0]?.onDelete).toBe("cascade");

    const scansCfg = getTableConfig(schema.scans);
    expect(
      scansCfg.uniqueConstraints.some((u) => u.name === "scans_id_site_user_uq")
    ).toBe(true);
    expect(scansCfg.foreignKeys.length).toBe(1);
    expect(scansCfg.foreignKeys[0]?.getName()).toBe("scans_site_user_fk");
    expect(scansCfg.foreignKeys[0]?.onDelete).toBe("cascade");

    const findingsCfg = getTableConfig(schema.scanFindings);
    expect(findingsCfg.foreignKeys.length).toBe(1);
    expect(findingsCfg.foreignKeys[0]?.getName()).toBe(
      "scan_findings_scan_site_user_fk"
    );
    expect(findingsCfg.foreignKeys[0]?.onDelete).toBe("cascade");

    const tgCfg = getTableConfig(schema.telegramConnections);
    expect(tgCfg.foreignKeys.length).toBe(1);
    expect(tgCfg.foreignKeys[0]?.onDelete).toBe("cascade");

    const notifCfg = getTableConfig(schema.notifications);
    expect(notifCfg.foreignKeys.length).toBe(2);
    const fkNames = notifCfg.foreignKeys.map((fk) => fk.getName()).sort();
    expect(fkNames).toEqual([
      "notifications_scan_site_user_fk",
      "notifications_site_user_fk",
    ]);
  });

  it("initializes Drizzle relational query client when DATABASE_URL is set", () => {
    const prev = process.env.DATABASE_URL;
    process.env.DATABASE_URL =
      "postgresql://user:pass@ep-example.us-east-2.aws.neon.tech/aegis?sslmode=require";
    try {
      const db = getDb();
      expect(db.query.users).toBeDefined();
      expect(db.query.accounts).toBeDefined();
      expect(db.query.monitoredSites).toBeDefined();
      expect(db.query.scans).toBeDefined();
      expect(db.query.scanFindings).toBeDefined();
      expect(db.query.telegramConnections).toBeDefined();
      expect(db.query.notifications).toBeDefined();
    } finally {
      if (prev === undefined) {
        delete process.env.DATABASE_URL;
      } else {
        process.env.DATABASE_URL = prev;
      }
    }
  });
});

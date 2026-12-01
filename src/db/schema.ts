import type { AdapterAccountType } from "next-auth/adapters";
import { relations } from "drizzle-orm";
import {
  boolean,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

// --- Enums ---

export const siteStatusEnum = pgEnum("site_status", [
  "UP",
  "DEGRADED",
  "DOWN",
  "UNKNOWN",
]);

export const tlsStateEnum = pgEnum("tls_state", [
  "OK",
  "WARN_14D",
  "CRIT_3D",
  "EXPIRED",
  "ERROR",
  "NONE",
]);

export const scanTriggerEnum = pgEnum("scan_trigger", [
  "MANUAL",
  "CRON",
  "TELEGRAM",
]);

export const findingSourceEnum = pgEnum("finding_source", ["SCANNER", "AI"]);

export const findingSeverityEnum = pgEnum("finding_severity", [
  "CRITICAL",
  "HIGH",
  "MEDIUM",
  "LOW",
  "INFO",
]);

export const findingCategoryEnum = pgEnum("finding_category", [
  "HTTP",
  "TLS",
  "HEADERS",
  "DNS",
  "AI",
]);

export const scanLifecycleStatusEnum = pgEnum("scan_lifecycle_status", [
  "QUEUED",
  "RUNNING",
  "COMPLETED",
  "FAILED",
  "CANCELLED",
]);

export const notificationChannelEnum = pgEnum("notification_channel", [
  "TELEGRAM",
]);

export const notificationStatusEnum = pgEnum("notification_status", [
  "SENT",
  "FAILED",
  "SKIPPED",
]);

export const verificationStatusEnum = pgEnum("verification_status", [
  "UNVERIFIED",
  "PENDING",
  "VERIFIED",
  "EXPIRED",
]);

export const verificationMethodEnum = pgEnum("verification_method", [
  "DNS_TXT",
  "HTTP_WELL_KNOWN",
]);

// --- 1. users ---

export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name"),
  image: text("image"),
  emailVerified: timestamp("email_verified", {
    mode: "date",
    withTimezone: true,
  }),
  createdAt: timestamp("created_at", { mode: "date", withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { mode: "date", withTimezone: true })
    .defaultNow()
    .notNull(),
});

// --- 1b. accounts (Auth.js v5 OAuth provider linkage) ---

export const accounts = pgTable(
  "accounts",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").$type<AdapterAccountType>().notNull(),
    provider: text("provider").notNull(),
    providerAccountId: text("provider_account_id").notNull(),
    refresh_token: text("refresh_token"),
    access_token: text("access_token"),
    expires_at: integer("expires_at"),
    token_type: text("token_type"),
    scope: text("scope"),
    id_token: text("id_token"),
    session_state: text("session_state"),
  },
  (account) => [
    primaryKey({
      columns: [account.provider, account.providerAccountId],
    }),
    index("accounts_user_id_idx").on(account.userId),
  ]
);

// --- 2. monitored_sites ---

export const monitoredSites = pgTable(
  "monitored_sites",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    hostname: text("hostname").notNull(),
    label: text("label"),
    isActive: boolean("is_active").default(true).notNull(),
    verificationStatus: verificationStatusEnum("verification_status")
      .default("UNVERIFIED")
      .notNull(),
    verificationMethod: verificationMethodEnum("verification_method"),
    verificationTokenHash: text("verification_token_hash"),
    verificationExpiresAt: timestamp("verification_expires_at", {
      mode: "date",
      withTimezone: true,
    }),
    verifiedAt: timestamp("verified_at", {
      mode: "date",
      withTimezone: true,
    }),
    lastStatus: siteStatusEnum("last_status").default("UNKNOWN").notNull(),
    lastTlsState: tlsStateEnum("last_tls_state").default("NONE").notNull(),
    lastCheckedAt: timestamp("last_checked_at", {
      mode: "date",
      withTimezone: true,
    }),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { mode: "date", withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique("monitored_sites_id_user_uq").on(table.id, table.userId),
    uniqueIndex("monitored_sites_user_url_uidx").on(table.userId, table.url),
    index("monitored_sites_user_id_idx").on(table.userId),
    index("monitored_sites_cron_idx").on(table.isActive, table.lastCheckedAt),
  ]
);

// --- 3. scans ---

export interface HeaderAuditEntry {
  present: boolean;
  status: "PASS" | "WEAK" | "MISSING";
  value: string | null;
}

export const scans = pgTable(
  "scans",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    siteId: uuid("site_id").notNull(),
    userId: uuid("user_id").notNull(),
    trigger: scanTriggerEnum("trigger").notNull(),
    lifecycleStatus: scanLifecycleStatusEnum("lifecycle_status")
      .default("QUEUED")
      .notNull(),
    status: siteStatusEnum("status").default("UNKNOWN").notNull(),
    httpStatus: integer("http_status"),
    latencyMs: integer("latency_ms"),
    redirectCount: integer("redirect_count").default(0).notNull(),
    errorCode: text("error_code"),
    errorMessage: text("error_message"),
    tlsValid: boolean("tls_valid"),
    tlsIssuer: text("tls_issuer"),
    tlsValidTo: timestamp("tls_valid_to", {
      mode: "date",
      withTimezone: true,
    }),
    tlsDaysRemaining: integer("tls_days_remaining"),
    headersScore: integer("headers_score").default(0).notNull(),
    headersGrade: text("headers_grade").default("F").notNull(),
    headersHash: text("headers_hash").default("").notNull(),
    headersJson: jsonb("headers_json")
      .$type<Record<string, HeaderAuditEntry>>()
      .default({})
      .notNull(),
    startedAt: timestamp("started_at", { mode: "date", withTimezone: true }),
    completedAt: timestamp("completed_at", {
      mode: "date",
      withTimezone: true,
    }),
    checkedAt: timestamp("checked_at", { mode: "date", withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique("scans_id_site_user_uq").on(table.id, table.siteId, table.userId),
    foreignKey({
      columns: [table.siteId, table.userId],
      foreignColumns: [monitoredSites.id, monitoredSites.userId],
      name: "scans_site_user_fk",
    }).onDelete("cascade"),
    index("scans_site_checked_idx").on(table.siteId, table.checkedAt),
    index("scans_user_checked_idx").on(table.userId, table.checkedAt),
    index("scans_site_lifecycle_idx").on(table.siteId, table.lifecycleStatus),
  ]
);

// --- 4. scan_findings ---

export const scanFindings = pgTable(
  "scan_findings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    scanId: uuid("scan_id").notNull(),
    siteId: uuid("site_id").notNull(),
    userId: uuid("user_id").notNull(),
    source: findingSourceEnum("source").notNull(),
    severity: findingSeverityEnum("severity").notNull(),
    category: findingCategoryEnum("category").notNull(),
    title: text("title").notNull(),
    description: text("description").notNull(),
    remediation: text("remediation"),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.scanId, table.siteId, table.userId],
      foreignColumns: [scans.id, scans.siteId, scans.userId],
      name: "scan_findings_scan_site_user_fk",
    }).onDelete("cascade"),
    index("scan_findings_scan_id_idx").on(table.scanId),
    index("scan_findings_site_id_idx").on(table.siteId),
    index("scan_findings_user_id_idx").on(table.userId),
  ]
);

// --- 5. telegram_connections ---

export const telegramConnections = pgTable("telegram_connections", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: "cascade" }),
  chatId: text("chat_id").notNull().unique(),
  username: text("username"),
  alertsEnabled: boolean("alerts_enabled").default(true).notNull(),
  createdAt: timestamp("created_at", { mode: "date", withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { mode: "date", withTimezone: true })
    .defaultNow()
    .notNull(),
});

// --- 6. notifications ---

export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id").notNull(),
    siteId: uuid("site_id").notNull(),
    scanId: uuid("scan_id"),
    channel: notificationChannelEnum("channel").default("TELEGRAM").notNull(),
    severity: findingSeverityEnum("severity").notNull(),
    message: text("message").notNull(),
    status: notificationStatusEnum("status").notNull(),
    errorDetail: text("error_detail"),
    sentAt: timestamp("sent_at", { mode: "date", withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.siteId, table.userId],
      foreignColumns: [monitoredSites.id, monitoredSites.userId],
      name: "notifications_site_user_fk",
    }).onDelete("cascade"),
    // Note: Migration SQL uses PostgreSQL 15+ column-specific `ON DELETE SET NULL ("scan_id")`
    // so pruning a scan nulls only `scan_id` while keeping `site_id` and `user_id` NOT NULL.
    foreignKey({
      columns: [table.scanId, table.siteId, table.userId],
      foreignColumns: [scans.id, scans.siteId, scans.userId],
      name: "notifications_scan_site_user_fk",
    }).onDelete("set null"),
    index("notifications_user_sent_idx").on(table.userId, table.sentAt),
    index("notifications_site_id_idx").on(table.siteId),
  ]
);

// --- 7. rate_limits (Serverless PostgreSQL rate limiting) ---

export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  count: integer("count").default(1).notNull(),
  windowExpiresAt: timestamp("window_expires_at", {
    mode: "date",
    withTimezone: true,
  }).notNull(),
});

// --- Drizzle Relations ---

export const usersRelations = relations(users, ({ many, one }) => ({
  accounts: many(accounts),
  monitoredSites: many(monitoredSites),
  scans: many(scans),
  scanFindings: many(scanFindings),
  telegramConnection: one(telegramConnections, {
    fields: [users.id],
    references: [telegramConnections.userId],
  }),
  notifications: many(notifications),
}));

export const accountsRelations = relations(accounts, ({ one }) => ({
  user: one(users, {
    fields: [accounts.userId],
    references: [users.id],
  }),
}));

export const monitoredSitesRelations = relations(
  monitoredSites,
  ({ one, many }) => ({
    user: one(users, {
      fields: [monitoredSites.userId],
      references: [users.id],
    }),
    scans: many(scans),
    scanFindings: many(scanFindings),
    notifications: many(notifications),
  })
);

export const scansRelations = relations(scans, ({ one, many }) => ({
  site: one(monitoredSites, {
    fields: [scans.siteId],
    references: [monitoredSites.id],
  }),
  user: one(users, {
    fields: [scans.userId],
    references: [users.id],
  }),
  findings: many(scanFindings),
  notifications: many(notifications),
}));

export const scanFindingsRelations = relations(scanFindings, ({ one }) => ({
  scan: one(scans, {
    fields: [scanFindings.scanId],
    references: [scans.id],
  }),
  site: one(monitoredSites, {
    fields: [scanFindings.siteId],
    references: [monitoredSites.id],
  }),
  user: one(users, {
    fields: [scanFindings.userId],
    references: [users.id],
  }),
}));

export const telegramConnectionsRelations = relations(
  telegramConnections,
  ({ one }) => ({
    user: one(users, {
      fields: [telegramConnections.userId],
      references: [users.id],
    }),
  })
);

export const notificationsRelations = relations(notifications, ({ one }) => ({
  user: one(users, {
    fields: [notifications.userId],
    references: [users.id],
  }),
  site: one(monitoredSites, {
    fields: [notifications.siteId],
    references: [monitoredSites.id],
  }),
  scan: one(scans, {
    fields: [notifications.scanId],
    references: [scans.id],
  }),
}));

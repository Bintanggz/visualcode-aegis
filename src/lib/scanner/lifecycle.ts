import { and, count, eq, inArray } from "drizzle-orm";
import { getDb, type Database } from "@/db";
import { monitoredSites, scans, type HeaderAuditEntry } from "@/db/schema";
import { AppError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { assertRateLimit } from "@/lib/security/rate-limit";
import { uuidSchema } from "@/lib/sites/service";
import {
  scanTriggerSchema,
  type ScanLifecycleStatus,
  type ScanTrigger,
} from "@/lib/scanner/types";

export const MAX_ACTIVE_SCANS_PER_SITE = 1;
export const MAX_ACTIVE_SCANS_PER_USER = 2;

export const ALLOWED_SCAN_TRANSITIONS: Record<
  ScanLifecycleStatus,
  readonly ScanLifecycleStatus[]
> = {
  QUEUED: ["RUNNING", "CANCELLED"],
  RUNNING: ["COMPLETED", "FAILED", "CANCELLED"],
  COMPLETED: [],
  FAILED: [],
  CANCELLED: [],
};

export function canTransitionScanStatus(
  from: ScanLifecycleStatus,
  to: ScanLifecycleStatus
): boolean {
  return ALLOWED_SCAN_TRANSITIONS[from].includes(to);
}

export function assertValidScanTransition(
  from: ScanLifecycleStatus,
  to: ScanLifecycleStatus
): void {
  if (!canTransitionScanStatus(from, to)) {
    throw new AppError(
      "BAD_REQUEST",
      `Invalid scan lifecycle transition from ${from} to ${to}.`,
      400
    );
  }
}

export interface QueuedScanRecord {
  scanId: string;
  siteId: string;
  userId: string;
  url: string;
  hostname: string;
  trigger: ScanTrigger;
  lifecycleStatus: ScanLifecycleStatus;
}

export async function createQueuedScan(
  userId: string,
  siteId: string,
  rawTrigger: unknown = "MANUAL",
  deps: { db?: Database; skipRateLimit?: boolean } = {}
): Promise<QueuedScanRecord> {
  const db = deps.db ?? getDb();
  const parsedSiteId = uuidSchema.safeParse(siteId);
  if (!parsedSiteId.success) {
    throw new AppError("BAD_REQUEST", "Invalid website ID.", 400);
  }

  const parsedTrigger = scanTriggerSchema.safeParse(rawTrigger);
  if (!parsedTrigger.success) {
    throw new AppError("BAD_REQUEST", "Invalid scan trigger.", 400);
  }

  if (!deps.skipRateLimit) {
    await assertRateLimit(`scan:${userId}`, 10, 300, db);
  }

  const [site] = await db
    .select({
      id: monitoredSites.id,
      userId: monitoredSites.userId,
      url: monitoredSites.url,
      hostname: monitoredSites.hostname,
      verificationStatus: monitoredSites.verificationStatus,
    })
    .from(monitoredSites)
    .where(
      and(
        eq(monitoredSites.id, parsedSiteId.data),
        eq(monitoredSites.userId, userId)
      )
    )
    .limit(1);

  if (!site) {
    throw new AppError("NOT_FOUND", "Website not found.", 404);
  }

  if (site.verificationStatus !== "VERIFIED") {
    throw new AppError(
      "FORBIDDEN",
      "Website ownership must be verified before scanning.",
      403
    );
  }

  const activeStatuses: ScanLifecycleStatus[] = ["QUEUED", "RUNNING"];

  const [[siteActiveRow], [userActiveRow]] = await Promise.all([
    db
      .select({ total: count() })
      .from(scans)
      .where(
        and(
          eq(scans.siteId, site.id),
          eq(scans.userId, userId),
          inArray(scans.lifecycleStatus, activeStatuses)
        )
      ),
    db
      .select({ total: count() })
      .from(scans)
      .where(
        and(
          eq(scans.userId, userId),
          inArray(scans.lifecycleStatus, activeStatuses)
        )
      ),
  ]);

  if (Number(siteActiveRow?.total ?? 0) >= MAX_ACTIVE_SCANS_PER_SITE) {
    throw new AppError(
      "RATE_LIMITED",
      "A scan is already active for this website.",
      429
    );
  }

  if (Number(userActiveRow?.total ?? 0) >= MAX_ACTIVE_SCANS_PER_USER) {
    throw new AppError(
      "RATE_LIMITED",
      "Maximum concurrent scans per user reached.",
      429
    );
  }

  const [created] = await db
    .insert(scans)
    .values({
      siteId: site.id,
      userId,
      trigger: parsedTrigger.data,
      lifecycleStatus: "QUEUED",
      status: "UNKNOWN",
      headersHash: "",
      headersJson: {},
    })
    .returning({
      id: scans.id,
      lifecycleStatus: scans.lifecycleStatus,
    });

  if (!created) {
    throw new AppError("INTERNAL_ERROR", "Failed to create scan job.", 500);
  }

  logger.info("Scan queued", {
    userId,
    siteId: site.id,
    scanId: created.id,
    trigger: parsedTrigger.data,
  });

  return {
    scanId: created.id,
    siteId: site.id,
    userId,
    url: site.url,
    hostname: site.hostname,
    trigger: parsedTrigger.data,
    lifecycleStatus: created.lifecycleStatus,
  };
}

export interface ScanTransitionPatch {
  status?: "UP" | "DEGRADED" | "DOWN" | "UNKNOWN";
  httpStatus?: number | null;
  latencyMs?: number | null;
  redirectCount?: number;
  errorCode?: string | null;
  errorMessage?: string | null;
  tlsValid?: boolean | null;
  tlsIssuer?: string | null;
  tlsValidTo?: Date | null;
  tlsDaysRemaining?: number | null;
  headersScore?: number;
  headersGrade?: string;
  headersHash?: string;
  headersJson?: Record<string, HeaderAuditEntry>;
  startedAt?: Date;
  completedAt?: Date;
  checkedAt?: Date;
}

export async function transitionScanStatus(
  userId: string,
  scanId: string,
  nextStatus: ScanLifecycleStatus,
  patch: ScanTransitionPatch = {},
  db: Database = getDb()
): Promise<{ id: string; lifecycleStatus: ScanLifecycleStatus }> {
  const [current] = await db
    .select({
      id: scans.id,
      lifecycleStatus: scans.lifecycleStatus,
    })
    .from(scans)
    .where(and(eq(scans.id, scanId), eq(scans.userId, userId)))
    .limit(1);

  if (!current) {
    throw new AppError("NOT_FOUND", "Scan not found.", 404);
  }

  assertValidScanTransition(current.lifecycleStatus, nextStatus);

  const [updated] = await db
    .update(scans)
    .set({
      lifecycleStatus: nextStatus,
      ...patch,
    })
    .where(
      and(
        eq(scans.id, scanId),
        eq(scans.userId, userId),
        eq(scans.lifecycleStatus, current.lifecycleStatus)
      )
    )
    .returning({
      id: scans.id,
      lifecycleStatus: scans.lifecycleStatus,
    });

  if (!updated) {
    throw new AppError(
      "BAD_REQUEST",
      "Scan status changed concurrently; transition aborted.",
      409
    );
  }

  return updated;
}

export async function cancelScan(
  userId: string,
  scanId: string,
  db: Database = getDb()
): Promise<{ id: string; lifecycleStatus: ScanLifecycleStatus }> {
  const result = await transitionScanStatus(
    userId,
    scanId,
    "CANCELLED",
    {
      errorCode: "CANCELLED",
      errorMessage: "Scan cancelled by user.",
      completedAt: new Date(),
    },
    db
  );

  logger.info("Scan cancelled", { userId, scanId });
  return result;
}

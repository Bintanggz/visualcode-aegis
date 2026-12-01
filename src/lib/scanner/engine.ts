import { and, eq } from "drizzle-orm";
import { getDb, type Database } from "@/db";
import { monitoredSites, scanFindings } from "@/db/schema";
import { logger } from "@/lib/logger";
import { classifyScannerError, withTimeout } from "@/lib/scanner/errors";
import { transitionScanStatus } from "@/lib/scanner/lifecycle";
import type { ScannerRegistry } from "@/lib/scanner/registry";
import {
  scanFindingInputSchema,
  type ProbeRequestFn,
  type ScanExecutionContext,
  type ScanFindingInput,
  type ScanLifecycleStatus,
  type ScanModuleMetrics,
} from "@/lib/scanner/types";
import {
  validateTargetUrlWithDns,
  type DnsLookupFn,
} from "@/lib/security/url-ssrf";

export const DEFAULT_MODULE_TIMEOUT_MS = 5_000;

export interface ExecuteScanOptions {
  db?: Database;
  lookupFn?: DnsLookupFn;
  probeRequestFn?: ProbeRequestFn;
  moduleTimeoutMs?: number;
  signal?: AbortSignal;
}

export interface ExecuteScanOutput {
  scanId: string;
  lifecycleStatus: ScanLifecycleStatus;
  siteStatus: "UP" | "DEGRADED" | "DOWN" | "UNKNOWN";
  findingsCount: number;
  errorCode: string | null;
}

export async function executeScan(
  userId: string,
  siteId: string,
  scanId: string,
  targetUrl: string,
  registry: ScannerRegistry,
  options: ExecuteScanOptions = {}
): Promise<ExecuteScanOutput> {
  const db = options.db ?? getDb();
  const moduleTimeoutMs = options.moduleTimeoutMs ?? DEFAULT_MODULE_TIMEOUT_MS;
  const startedAt = new Date();

  await transitionScanStatus(userId, scanId, "RUNNING", { startedAt }, db);

  try {
    const validatedTarget = await validateTargetUrlWithDns(
      targetUrl,
      options.lookupFn
    );

    const context: ScanExecutionContext = {
      scanId,
      siteId,
      userId,
      url: validatedTarget.url,
      hostname: validatedTarget.hostname,
      protocol: validatedTarget.protocol,
      port: validatedTarget.port,
      resolvedAddresses: validatedTarget.addresses,
      signal: options.signal ?? new AbortController().signal,
      timeoutMs: moduleTimeoutMs,
      lookupFn: options.lookupFn,
      probeRequestFn: options.probeRequestFn,
    };

    const modules = registry.list();
    const collectedFindings: ScanFindingInput[] = [];
    const mergedMetrics: ScanModuleMetrics = {};
    let successfulModules = 0;

    for (const mod of modules) {
      if (context.signal.aborted) {
        await transitionScanStatus(
          userId,
          scanId,
          "CANCELLED",
          {
            errorCode: "CANCELLED",
            errorMessage: "Scan execution was cancelled.",
            completedAt: new Date(),
          },
          db
        );
        return {
          scanId,
          lifecycleStatus: "CANCELLED",
          siteStatus: "UNKNOWN",
          findingsCount: 0,
          errorCode: "CANCELLED",
        };
      }

      try {
        const result = await withTimeout(
          (signal) => mod.run({ ...context, signal }),
          moduleTimeoutMs,
          context.signal
        );

        if (result.ok) {
          successfulModules += 1;
          if (result.metrics) {
            Object.assign(mergedMetrics, result.metrics);
          }
        }

        for (const rawFinding of result.findings) {
          const parsedFinding = scanFindingInputSchema.parse(rawFinding);
          collectedFindings.push(parsedFinding);
        }
      } catch (moduleErr) {
        const classified = classifyScannerError(moduleErr);
        if (classified.code === "CANCELLED") {
          await transitionScanStatus(
            userId,
            scanId,
            "CANCELLED",
            {
              errorCode: "CANCELLED",
              errorMessage: classified.message,
              completedAt: new Date(),
            },
            db
          );
          return {
            scanId,
            lifecycleStatus: "CANCELLED",
            siteStatus: "UNKNOWN",
            findingsCount: 0,
            errorCode: "CANCELLED",
          };
        }

        logger.warn("Scanner module failed", {
          scanId,
          moduleId: mod.id,
          errorCode: classified.code,
        });

        collectedFindings.push({
          source: "SCANNER",
          severity: "MEDIUM",
          category: mod.id.toUpperCase() as "HTTP" | "TLS" | "HEADERS" | "DNS",
          title: `${mod.name} module failed`,
          description: classified.message,
          remediation: null,
        });
      }
    }

    if (modules.length > 0 && successfulModules === 0) {
      const completedAt = new Date();
      await transitionScanStatus(
        userId,
        scanId,
        "FAILED",
        {
          status: "DOWN",
          errorCode: "MODULE_ERROR",
          errorMessage: "All scanner modules failed to complete.",
          completedAt,
          checkedAt: completedAt,
        },
        db
      );

      if (collectedFindings.length > 0) {
        await db.insert(scanFindings).values(
          collectedFindings.map((f) => ({
            scanId,
            siteId,
            userId,
            source: f.source,
            severity: f.severity,
            category: f.category,
            title: f.title,
            description: f.description,
            remediation: f.remediation ?? null,
          }))
        );
      }

      return {
        scanId,
        lifecycleStatus: "FAILED",
        siteStatus: "DOWN",
        findingsCount: collectedFindings.length,
        errorCode: "MODULE_ERROR",
      };
    }

    const completedAt = new Date();
    const finalSiteStatus = mergedMetrics.siteStatus ?? "UP";

    if (collectedFindings.length > 0) {
      await db.insert(scanFindings).values(
        collectedFindings.map((f) => ({
          scanId,
          siteId,
          userId,
          source: f.source,
          severity: f.severity,
          category: f.category,
          title: f.title,
          description: f.description,
          remediation: f.remediation ?? null,
        }))
      );
    }

    await transitionScanStatus(
      userId,
      scanId,
      "COMPLETED",
      {
        status: finalSiteStatus,
        httpStatus: mergedMetrics.httpStatus ?? null,
        latencyMs: mergedMetrics.latencyMs ?? null,
        redirectCount: mergedMetrics.redirectCount ?? 0,
        tlsValid: mergedMetrics.tlsValid ?? null,
        tlsIssuer: mergedMetrics.tlsIssuer ?? null,
        tlsValidTo: mergedMetrics.tlsValidTo ?? null,
        tlsDaysRemaining: mergedMetrics.tlsDaysRemaining ?? null,
        headersScore: mergedMetrics.headersScore ?? 0,
        headersGrade: mergedMetrics.headersGrade ?? "F",
        headersHash: mergedMetrics.headersHash ?? "",
        headersJson: mergedMetrics.headersJson ?? {},
        completedAt,
      },
      db
    );

    await db
      .update(monitoredSites)
      .set({
        lastStatus: finalSiteStatus,
        lastCheckedAt: completedAt,
        updatedAt: completedAt,
      })
      .where(
        and(eq(monitoredSites.id, siteId), eq(monitoredSites.userId, userId))
      );

    logger.info("Scan completed", {
      userId,
      siteId,
      scanId,
      siteStatus: finalSiteStatus,
      findingsCount: collectedFindings.length,
    });

    return {
      scanId,
      lifecycleStatus: "COMPLETED",
      siteStatus: finalSiteStatus,
      findingsCount: collectedFindings.length,
      errorCode: null,
    };
  } catch (error) {
    const classified = classifyScannerError(error);
    const nextStatus: ScanLifecycleStatus =
      classified.code === "CANCELLED" ? "CANCELLED" : "FAILED";

    await transitionScanStatus(
      userId,
      scanId,
      nextStatus,
      {
        status: nextStatus === "FAILED" ? "DOWN" : "UNKNOWN",
        errorCode: classified.code,
        errorMessage: classified.message,
        completedAt: new Date(),
      },
      db
    );

    logger.warn("Scan execution failed", {
      userId,
      siteId,
      scanId,
      errorCode: classified.code,
    });

    return {
      scanId,
      lifecycleStatus: nextStatus,
      siteStatus: nextStatus === "FAILED" ? "DOWN" : "UNKNOWN",
      findingsCount: 0,
      errorCode: classified.code,
    };
  }
}

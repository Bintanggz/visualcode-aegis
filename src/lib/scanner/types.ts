import { z } from "zod";
import type { HeaderAuditEntry } from "@/db/schema";
import type { DnsAddressRecord } from "@/lib/security/url-ssrf";

export const scanLifecycleStatusSchema = z.enum([
  "QUEUED",
  "RUNNING",
  "COMPLETED",
  "FAILED",
  "CANCELLED",
]);
export type ScanLifecycleStatus = z.infer<typeof scanLifecycleStatusSchema>;

export const scanTriggerSchema = z.enum(["MANUAL", "CRON", "TELEGRAM"]);
export type ScanTrigger = z.infer<typeof scanTriggerSchema>;

export const scannerModuleIdSchema = z.enum(["http", "tls", "headers", "dns"]);
export type ScannerModuleId = z.infer<typeof scannerModuleIdSchema>;

export const scanFindingInputSchema = z.object({
  source: z.enum(["SCANNER", "AI"]).default("SCANNER"),
  severity: z.enum(["CRITICAL", "HIGH", "MEDIUM", "LOW", "INFO"]),
  category: z.enum(["HTTP", "TLS", "HEADERS", "DNS", "AI"]),
  title: z.string().min(1).max(200),
  description: z.string().min(1).max(2000),
  remediation: z.string().max(2000).nullable().optional(),
});
export type ScanFindingInput = z.infer<typeof scanFindingInputSchema>;

export interface ScanExecutionContext {
  scanId: string;
  siteId: string;
  userId: string;
  url: string;
  hostname: string;
  protocol: "http:" | "https:";
  port: 80 | 443;
  resolvedAddresses: DnsAddressRecord[];
  signal: AbortSignal;
  timeoutMs: number;
}

export interface ScanModuleMetrics {
  siteStatus?: "UP" | "DEGRADED" | "DOWN";
  httpStatus?: number | null;
  latencyMs?: number | null;
  redirectCount?: number;
  tlsValid?: boolean | null;
  tlsIssuer?: string | null;
  tlsValidTo?: Date | null;
  tlsDaysRemaining?: number | null;
  headersScore?: number;
  headersGrade?: string;
  headersHash?: string;
  headersJson?: Record<string, HeaderAuditEntry>;
}

export interface ScanModuleResult {
  moduleId: ScannerModuleId;
  ok: boolean;
  metrics?: ScanModuleMetrics;
  findings: ScanFindingInput[];
  errorCode?: string;
  errorMessage?: string;
}

export interface ScannerModule {
  readonly id: ScannerModuleId;
  readonly name: string;
  run(context: ScanExecutionContext): Promise<ScanModuleResult>;
}

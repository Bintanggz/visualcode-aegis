# Phase 3A Plan — Security Scanner Foundation (Aegis by VisualCode)

> **Status:** Pre-Implementation Plan
> **Prerequisite:** Phase 2 Website Management + Final Hardening completed and verified.
> **Scope:** Modular Scanner Foundation only. HTTP, SSL/TLS, Security Headers, DNS scanners, Telegram, Gemini, and Scheduled Monitoring are **out of scope** for Phase 3A.

---

## 1. Pre-Implementation Audit Summary

- **Existing SSRF Defense (`src/lib/security/url-ssrf.ts`):**
  - Already provides URL syntax normalization, protocol (`http`/`https`) & port (`80`/`443`) allowlisting, IPv4/IPv6 bogon/private/loopback/metadata CIDR blocking, and DNS A/AAAA resolution validation.
  - **Gap for Scanning:** `ssrfSafeFetchText` rejects all `3xx` redirects. Phase 3 scanning needs a reusable **IP-pinned outbound probe** (`ssrfSafeRequest`) that resolves DNS fresh at scan time, pins the socket IP (`Host` + TLS `servername` SNI), validates every `3xx` redirect hop against the SSRF blocklist (max `3` hops), and enforces strict per-request timeouts and response size caps (`256KB`).
- **Existing Schema (`src/db/schema.ts`):**
  - `scans` currently tracks target health (`status: site_status`) and module outputs, but lacks explicit scan execution lifecycle fields (`lifecycle_status`, `started_at`, `completed_at`, `error_message`) and defaults for `QUEUED` rows.
  - `finding_category` enum lacks `"DNS"` for upcoming Phase 3B DNS scanner findings.
  - Composite ownership FKs (`scans_site_user_fk`, `scan_findings_scan_site_user_fk`) are already enforced at PostgreSQL level and will remain untouched.

---

## 2. Planned Architecture

### 2.1 Database Migration (`0005_*`)
- Add `scan_lifecycle_status` enum: `QUEUED`, `RUNNING`, `COMPLETED`, `FAILED`, `CANCELLED`.
- Add `"DNS"` value to `finding_category` enum.
- Extend `scans` with `lifecycle_status` (default `'QUEUED'`), `started_at`, `completed_at`, `error_message`, default values for `status` (`'UNKNOWN'`), `headers_hash` (`''`), `headers_json` (`'{}'`), and index `scans_site_lifecycle_idx` on `(site_id, lifecycle_status)`.

### 2.2 Modular Scanner Architecture (`src/lib/scanner/`)
1. **`types.ts`:** Strict TypeScript interfaces & Zod schemas for `ScanLifecycleStatus`, `ScannerModuleId`, `ScannerModule`, `ScanExecutionContext`, `ScanModuleResult`, `ScanFindingInput`, and `ScanSummaryResult`.
2. **`errors.ts`:** Error classification (`TIMEOUT`, `DNS_ERROR`, `TLS_ERROR`, `CONNECTION_REFUSED`, `SSRF_BLOCKED`, `TOO_MANY_REDIRECTS`, `RESPONSE_TOO_LARGE`, `MODULE_ERROR`, `CANCELLED`) + `withTimeout(promise, ms, signal)`.
3. **`registry.ts`:** `ScannerRegistry` allowing independent registration, ordering, and lookup of scanner modules without coupling to Phase 3B implementations.
4. **`ssrf-probe.ts`:** Reusable scan-time outbound probe built on `url-ssrf.ts`: fresh DNS A/AAAA resolution, IP pinning, manual redirect validation (max `3` hops), `5,000ms` timeout, and `256KB` response cap.
5. **`lifecycle.ts`:** Deterministic state machine (`QUEUED -> RUNNING | CANCELLED`, `RUNNING -> COMPLETED | FAILED | CANCELLED`, zero transitions out of terminal states) + DB persistence helpers enforcing:
   - Site exists & belongs to authenticated `userId`.
   - `site.verificationStatus === "VERIFIED"` (unverified/pending/expired sites are rejected).
   - Target URL comes strictly from `monitored_sites.url` in DB (never arbitrary user-supplied URLs).
   - Concurrency guard (max 1 active `QUEUED`/`RUNNING` scan per site, max 2 concurrent scans per user) + PostgreSQL rate limit (`10` scans / `5` minutes per user).
6. **`engine.ts`:** `runScanLifecycle(...)` orchestrating `QUEUED -> RUNNING -> COMPLETED | FAILED | CANCELLED`, running registered modules with per-module timeout isolation, classifying errors, and persisting `scans` + `scan_findings`.

---

## 3. Verification Plan
- Unit tests for lifecycle state transitions, invalid transitions, timeout handling, error classification, module registry, and SSRF redirect/IP-pinning probe against local test HTTP server (no unauthorized third-party targets).
- Neon DB integration tests for unverified website rejection, cross-user scan rejection, concurrency limits, and full `QUEUED -> RUNNING -> COMPLETED / FAILED / CANCELLED` persistence.
- Run `npm run typecheck`, `npm run lint`, `npm run test`, `npm run test:db`, `npm run build`, and `git diff --check`.
- Deliver `docs/PHASE_3A_IMPLEMENTATION_REPORT.md` and `docs/PHASE_3A_SECURITY_REVIEW.md`.

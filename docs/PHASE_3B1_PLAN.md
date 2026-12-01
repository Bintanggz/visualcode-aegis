# Phase 3B-1 Plan — HTTP Security Scanner (Aegis by VisualCode)

> **Status:** Pre-Implementation Plan
> **Prerequisite:** Phase 3A Security Scanner Foundation completed and verified.
> **Scope:** First concrete scanner module (`http`) plugged into `ScannerRegistry` + `executeScan`. SSL/TLS, Security Headers, DNS scanners, Telegram, Gemini, and Scheduled Monitoring remain **out of scope**.

---

## 1. Pre-Implementation Audit

- **Scanner Core (`src/lib/scanner/`):**
  - `ScannerModule`, `ScannerRegistry`, `withTimeout`, `classifyScannerError`, `createQueuedScan`, and `executeScan` are ready and verified against Neon PostgreSQL.
  - `ssrfSafeProbe` (`src/lib/scanner/ssrf-probe.ts`) performs DNS re-resolution, IPv4/IPv6 CIDR validation, IP-pinned `node:http`/`node:https` requests, manual redirect validation (max 3 hops), and 256KB response caps.
  - **Refinement needed in `ssrfSafeProbe`:**
    1. Enforce a **total request deadline** across all redirect hops (not just per-hop socket timeout).
    2. Return `redirectChain` (`Array<{ url, statusCode }>`) so the HTTP Scanner records the full redirect path and final URL.
    3. Support an injectable `requestFn` transport hook for deterministic unit testing against local mock servers while keeping `validateTargetUrlWithDns` 100% strict in production.

---

## 2. HTTP Scanner Module Design (`src/lib/scanner/modules/http.ts`)

Implements `ScannerModule` with `id: "http"`, `name: "HTTP Security Scanner"`:
1. **Probe Execution:** Calls `ssrfSafeProbe(context.url, { method: "GET", timeoutMs: context.timeoutMs, signal: context.signal })`.
2. **Telemetry Collected:**
   - HTTP status code (`httpStatus`)
   - Redirect count & redirect chain (`redirectCount`, `redirectChain`, `finalUrl`)
   - Total response latency (`latencyMs`)
   - HTTPS availability (`httpsAvailable`: `true` if initial or final URL is `https:`, or if an `http://` target also responds over `https://`)
   - Response headers (`Content-Type`, `Content-Length`, and observed `Server` / `X-Powered-By` banner headers)
3. **Findings & Observations (Strictly Separated):**
   - **Observations (`INFO`):** Reachability summary (status, latency, `Content-Type`, `Content-Length`), and observed `Server` / `X-Powered-By` banner (explicitly noting banners are self-reported and not definitive proof of backend technology).
   - **Issues (`MEDIUM` / `HIGH` / `CRITICAL`):**
     - `5xx` server error → `CRITICAL` (`siteStatus: "DOWN"`).
     - `404` / `410` → `HIGH` (`siteStatus: "DEGRADED"`).
     - `http://` target that does not redirect to `https://` → `MEDIUM` (unencrypted HTTP transport).
     - Probe failures (`TIMEOUT`, `SSRF_BLOCKED`, `TOO_MANY_REDIRECTS`, `RESPONSE_TOO_LARGE`, `DNS_ERROR`, `CONNECTION_REFUSED`, `TLS_ERROR`) → classified via `classifyScannerError` with actionable evidence.

---

## 3. Verification Plan
- Local Node `http.createServer` tests verifying status codes, normal redirects, redirect-to-localhost/private IP rejection, redirect loops (>3 hops), timeouts, oversized responses (>256KB), and IP pinning (`opts.host === pinnedIp` + `Host` header).
- Neon DB integration test running `executeScan` with the real `httpScannerModule` registered in `ScannerRegistry` (with local mock transport), verifying `COMPLETED` / `FAILED` status, `scans` metrics, and `scan_findings` persistence, plus unverified/cross-user rejection.
- Run `npm run typecheck`, `npm run lint`, `npm run test`, `npm run test:db`, and `npm run build`.

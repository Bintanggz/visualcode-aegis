# Phase 3A Implementation Report — Security Scanner Foundation (Aegis by VisualCode)

> **Tanggal:** 2026-12-02
> **Status:** Selesai & Terverifikasi
> **Cakupan:** Fondasi arsitektur Security Scanner Engine (types, error classification, timeout management, module registry, SSRF scan-time probe, lifecycle state machine, dan engine orchestrator). Modul scanner Phase 3B (HTTP, SSL/TLS, Security Headers, DNS) belum diimplementasikan sesuai batasan.

---

## 1. Perubahan File & Database

### Database & Migration
- **[src/db/schema.ts](file:///c:/Users/ADVAN/Documents/visualcode-aegis/src/db/schema.ts):**
  - Menambahkan enum `scan_lifecycle_status` (`QUEUED`, `RUNNING`, `COMPLETED`, `FAILED`, `CANCELLED`) dan menambahkan nilai `"DNS"` ke `finding_category`.
  - Memperluas tabel `scans` dengan `lifecycle_status` (default `'QUEUED'`), `started_at`, `completed_at`, `error_message`, nilai default untuk `status` (`'UNKNOWN'`), `headers_hash` (`''`), `headers_json` (`'{}'`), serta index `scans_site_lifecycle_idx` pada `(site_id, lifecycle_status)`.
- **Migration:** [drizzle/0005_cute_fallen_one.sql](file:///c:/Users/ADVAN/Documents/visualcode-aegis/drizzle/0005_cute_fallen_one.sql) diterapkan ke Neon dev database (`[✓] migrations applied successfully!`).

### Scanner Foundation (`src/lib/scanner/`)
1. **[types.ts](file:///c:/Users/ADVAN/Documents/visualcode-aegis/src/lib/scanner/types.ts):** Schema Zod (`scanLifecycleStatusSchema`, `scanTriggerSchema`, `scannerModuleIdSchema`, `scanFindingInputSchema`) dan interface strict TypeScript (`ScannerModule`, `ScanExecutionContext`, `ScanModuleResult`, `ScanModuleMetrics`).
2. **[errors.ts](file:///c:/Users/ADVAN/Documents/visualcode-aegis/src/lib/scanner/errors.ts):** Klasifikasi error (`classifyScannerError` untuk `TIMEOUT`, `DNS_ERROR`, `TLS_ERROR`, `CONNECTION_REFUSED`, `SSRF_BLOCKED`, `TOO_MANY_REDIRECTS`, `RESPONSE_TOO_LARGE`, `CANCELLED`, `MODULE_ERROR`) dan `withTimeout()` dengan propagasi `AbortSignal`.
3. **[registry.ts](file:///c:/Users/ADVAN/Documents/visualcode-aegis/src/lib/scanner/registry.ts):** `ScannerRegistry` untuk registrasi/lookup modul scanner secara independen dan terurut.
4. **[ssrf-probe.ts](file:///c:/Users/ADVAN/Documents/visualcode-aegis/src/lib/scanner/ssrf-probe.ts):** `ssrfSafeProbe()` dengan resolusi DNS ulang saat scan, socket IP pinning (`Host` + TLS `servername` SNI), validasi ulang setiap redirect hop (maks. `3` redirect), batas respons `256KB`, dan timeout `5.000ms`.
5. **[lifecycle.ts](file:///c:/Users/ADVAN/Documents/visualcode-aegis/src/lib/scanner/lifecycle.ts):** State machine `ALLOWED_SCAN_TRANSITIONS`, `createQueuedScan` (wajib `VERIFIED`, ownership scoping, rate limit `10 / 5m`, batas concurrency `1` aktif/site & `2` aktif/user), `transitionScanStatus` (conditional `UPDATE` atomik), dan `cancelScan`.
6. **[engine.ts](file:///c:/Users/ADVAN/Documents/visualcode-aegis/src/lib/scanner/engine.ts):** `executeScan` yang menjalankan transisi `QUEUED -> RUNNING -> COMPLETED | FAILED | CANCELLED`, isolasi timeout per modul, persistensi `scan_findings`, dan pembaruan ringkasan `monitored_sites`.

---

## 2. Hasil Pengujian Aktual

1. **`npm run typecheck`** (`tsc --noEmit`): **PASS** (exit `0`).
2. **`npm run lint`** (`eslint .`): **PASS** (exit `0`).
3. **`npm run test`** (`vitest run`): **PASS** (`5` files, `25/25` tests passed — termasuk [phase3a-scanner.test.ts](file:///c:/Users/ADVAN/Documents/visualcode-aegis/src/lib/__tests__/phase3a-scanner.test.ts) `7/7`).
4. **`npm run test:db`** ([integrity.db.test.ts](file:///c:/Users/ADVAN/Documents/visualcode-aegis/src/db/__tests__/integrity.db.test.ts)): **PASS** (`1` file, `5/5` tests passed dalam `23.69s` langsung terhadap Neon PostgreSQL — termasuk guard website unverified `403`, cross-user `404`, batas concurrency `1/site` & `2/user`, cancel `CANCELLED`, penolakan transisi terminal, dan eksekusi penuh `COMPLETED` + `scan_findings`).
5. **`npm run build`** (`next build --webpack`): **PASS** (exit `0`).
6. **`git diff --check`**: Workspace belum diinisialisasi sebagai repository git (`warning: Not a git repository`).

---

## 3. Risiko yang Tersisa

1. **Stuck `RUNNING` Scan pada Lambda Timeout:** Jika Vercel serverless function terhenti mendadak (hard timeout) di tengah `executeScan`, baris `scans` dapat tertinggal di status `RUNNING` dan memblokir slot concurrency site. Mitigasi lanjutan (Phase 3B/6): anggap scan `RUNNING` yang `started_at` lebih lama dari `60 detik` sebagai stale/expired saat mengecek concurrency atau bersihkan via cron.
2. **Redirect Loop Server Test:** Pengujian `TOO_MANY_REDIRECTS` terhadap server HTTP live dengan IP publik akan dilengkapi pada Phase 3B saat modul HTTP Scanner diimplementasikan dengan fixture HTTP lokal terkontrol.

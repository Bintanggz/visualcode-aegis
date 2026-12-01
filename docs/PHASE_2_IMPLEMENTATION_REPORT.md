# Phase 2 Implementation Report — Website Management (Aegis by VisualCode)

> **Tanggal:** 2026-12-02
> **Status:** Selesai & Terverifikasi (CRUD, SSRF Pre-Flight, Ownership Verification, UI Website Management, dan seluruh test/build gates lulus).
> **Cakupan:** Hanya Website Management. Security Scanner (Phase 3), Telegram Bot, Gemini AI, dan Scheduled Monitoring belum diimplementasikan sesuai batasan.

---

## 1. Fitur yang Selesai

### 1.1 Database & Migration
- **[src/db/schema.ts](file:///c:/Users/ADVAN/Documents/visualcode-aegis/src/db/schema.ts):**
  - Penambahan enum `verification_status` (`UNVERIFIED`, `PENDING`, `VERIFIED`, `EXPIRED`) dan `verification_method` (`DNS_TXT`, `HTTP_WELL_KNOWN`).
  - Penambahan kolom kepemilikan pada `monitored_sites`: `verification_status`, `verification_method`, `verification_token_hash` (hanya menyimpan SHA-256 hex digest), `verification_expires_at`, `verified_at`.
  - Penambahan tabel `rate_limits` (`key`, `count`, `window_expires_at`) untuk rate limiting serverless berbasis PostgreSQL.
- **Migration:** [drizzle/0003_amazing_iron_monger.sql](file:///c:/Users/ADVAN/Documents/visualcode-aegis/drizzle/0003_amazing_iron_monger.sql) & [drizzle/0004_hardening_token_hash_and_quota.sql](file:///c:/Users/ADVAN/Documents/visualcode-aegis/drizzle/0004_hardening_token_hash_and_quota.sql) (rename `verification_token` → `verification_token_hash` + trigger PostgreSQL atomik `enforce_monitored_sites_quota`) diterapkan ke Neon dev database (`[✓] migrations applied successfully!`).

### 1.2 Website CRUD & API Routes (`runtime = "nodejs"`)
- **[src/lib/sites/service.ts](file:///c:/Users/ADVAN/Documents/visualcode-aegis/src/lib/sites/service.ts):**
  - `listUserSites`, `getUserSite`, `createUserSite` (kuota MVP max 10 website/user), `updateUserSite` (mengubah URL otomatis mereset status verifikasi ke `UNVERIFIED`), dan `deleteUserSite`.
  - Seluruh query dibatasi oleh `userId` dari `requireUser()`, tidak pernah menerima `user_id` dari body request.
- **API Endpoints:**
  - `GET / POST` [src/app/api/sites/route.ts](file:///c:/Users/ADVAN/Documents/visualcode-aegis/src/app/api/sites/route.ts)
  - `GET / PATCH / DELETE` [src/app/api/sites/[id]/route.ts](file:///c:/Users/ADVAN/Documents/visualcode-aegis/src/app/api/sites/%5Bid%5D/route.ts)
  - `POST` [src/app/api/sites/[id]/verify/challenge/route.ts](file:///c:/Users/ADVAN/Documents/visualcode-aegis/src/app/api/sites/%5Bid%5D/verify/challenge/route.ts)
  - `POST` [src/app/api/sites/[id]/verify/route.ts](file:///c:/Users/ADVAN/Documents/visualcode-aegis/src/app/api/sites/%5Bid%5D/verify/route.ts)

### 1.3 Ownership Verification ([src/lib/sites/verification.ts](file:///c:/Users/ADVAN/Documents/visualcode-aegis/src/lib/sites/verification.ts))
- **Metode Utama (Direkomendasikan): `DNS_TXT`** — Memeriksa record TXT pada `_aegis-verify.<hostname>` (dengan fallback apex `<hostname>`) via `node:dns/promises`. Tidak melakukan koneksi HTTP keluar ke target sehingga bebas permukaan serangan SSRF.
- **Metode Sekunder: `HTTP_WELL_KNOWN`** — Memeriksa `/.well-known/aegis-verification.txt` via `ssrfSafeFetchText` (IP-pinned `node:http`/`node:https`, tanpa redirect, batas 64KB, timeout 4.000ms).
- Token 128-bit acak (`aegis-verify-<32 hex>`), masa berlaku 24 jam, perbandingan `crypto.timingSafeEqual`, dan rate limit PostgreSQL (`5` percobaan / `10` menit per website).

### 1.4 Website Management UI
- [src/app/page.tsx](file:///c:/Users/ADVAN/Documents/visualcode-aegis/src/app/page.tsx) — Halaman masuk dengan CTA `Continue with Google` (redirect ke `/sites` jika sudah login).
- [src/components/app-shell.tsx](file:///c:/Users/ADVAN/Documents/visualcode-aegis/src/components/app-shell.tsx) — Left navigation rail `240px` + mobile drawer + top bar `48px` + `Sign out`.
- [src/app/sites/page.tsx](file:///c:/Users/ADVAN/Documents/visualcode-aegis/src/app/sites/page.tsx), [loading.tsx](file:///c:/Users/ADVAN/Documents/visualcode-aegis/src/app/sites/loading.tsx), & [src/components/sites-manager.tsx](file:///c:/Users/ADVAN/Documents/visualcode-aegis/src/components/sites-manager.tsx) — Ringkasan metrik nyata, filter pencarian, tabel `44px` rows, modal Add/Edit dengan validasi SSRF inline, konfirmasi Delete, dan empty state.
- [src/app/sites/[id]/page.tsx](file:///c:/Users/ADVAN/Documents/visualcode-aegis/src/app/sites/%5Bid%5D/page.tsx) & [src/components/site-detail-client.tsx](file:///c:/Users/ADVAN/Documents/visualcode-aegis/src/components/site-detail-client.tsx) — Panel Domain Ownership Verification (DNS TXT / HTTP Well-Known + copy instruksi) dan Website Settings.

---

## 2. Hasil Pengujian Aktual

1. **`npm run typecheck`** (`tsc --noEmit`): **PASS** (exit `0`).
2. **`npm run lint`** (`eslint .`): **PASS** (exit `0`).
3. **`npm run test`** (`vitest run`): **PASS** (`4` files, `18/18` tests passed — termasuk [phase2-sites.test.ts](file:///c:/Users/ADVAN/Documents/visualcode-aegis/src/lib/__tests__/phase2-sites.test.ts) `5/5`).
4. **`npm run test:db`** ([integrity.db.test.ts](file:///c:/Users/ADVAN/Documents/visualcode-aegis/src/db/__tests__/integrity.db.test.ts)): **PASS** (`1` file, `4/4` tests passed dalam `23.33s` langsung terhadap Neon PostgreSQL — termasuk regression test hash-only token SHA-256 & concurrency test kuota 10 website dengan 12 request paralel).
5. **`npm run build`** (`next build --webpack`): **PASS** (exit `0`, seluruh route `/`, `/sites`, `/sites/[id]`, dan `/api/sites/*` terkompilasi).
6. **`git diff --check`**: Workspace belum diinisialisasi sebagai git repository (`warning: Not a git repository`).
7. **Audit Secret:** Pemindaian `src/` untuk `NEXT_PUBLIC_`, `AIza`, `GOCSPX-`, dan `postgresql://` tidak menemukan kebocoran secret produksi (hanya URL contoh `ep-example` di 2 file unit test).

---

## 3. Batasan & Risiko yang Tersisa

1. **Verifikasi Browser End-to-End:** Pengujian interaktif UI `/sites` dan `/sites/[id]` dengan login Google di browser perlu diverifikasi manual pada `npm run dev` oleh pemilik kredensial OAuth.
2. **Validasi Pendaftaran vs. Scan-Time:** Validasi DNS saat pendaftaran website tidak mencegah DNS rebinding di masa depan; seluruh outbound probe di Phase 3 tetap wajib melakukan resolusi DNS ulang + IP pinning pada setiap scan dan redirect hop.

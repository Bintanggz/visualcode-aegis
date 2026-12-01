# Phase 1 Report — Database Schema & Auth.js Foundation

> **Status:** Selesai secara kode & verifikasi lokal (Live Neon DB push berstatus **BLOCKED** karena `.env.local` / `DATABASE_URL` belum tersedia di lingkungan ini).
> **Cakupan:** Perbaikan audit Phase 0, Drizzle ORM schema + migration tracking, Auth.js v5 (GitHub & Google OAuth), `requireUser()`, PostgreSQL-backed serverless rate limiter, dan unit tests.

---

## 1. Perubahan File & Dependency

### Dependency yang Ditambahkan
- `next-auth@beta` (`5.0.0-beta.*`)
- `@auth/drizzle-adapter`

### File yang Dibuat / Diperbarui
1. [src/lib/logger.ts](file:///c:/Users/ADVAN/Documents/visualcode-aegis/src/lib/logger.ts) — Perbaikan audit Phase 0: redaksi rekursif (`sanitizeValue`) untuk nested object, array, circular reference (`[CIRCULAR]`), serta key sensitif (`authorization`, `cookie`, `set-cookie`, `access_token`, `refresh_token`, `id_token`, `token`, `apikey`, `api_key`, `secret`, `password`, `database_url`).
2. [src/lib/env.ts](file:///c:/Users/ADVAN/Documents/visualcode-aegis/src/lib/env.ts) — Validasi OAuth env (`AUTH_GITHUB_ID`/`SECRET`, `AUTH_GOOGLE_ID`/`SECRET`) dengan `superRefine` agar pasangan ID/Secret konsisten, validasi panjang `AUTH_SECRET` (`>= 32`), serta helper `getConfiguredOAuthProviders()`.
3. [.env.example](file:///c:/Users/ADVAN/Documents/visualcode-aegis/.env.example) — Penambahan `AUTH_GOOGLE_ID` & `AUTH_GOOGLE_SECRET` serta pengingat memakai branch/dev Neon URL (bukan production).
4. [src/db/schema.ts](file:///c:/Users/ADVAN/Documents/visualcode-aegis/src/db/schema.ts) — Schema lengkap Drizzle PostgreSQL (12 tabel + 7 enum).
5. [drizzle/0000_first_colonel_america.sql](file:///c:/Users/ADVAN/Documents/visualcode-aegis/drizzle/0000_first_colonel_america.sql) (dan metadata `drizzle/meta/`) — Migration SQL awal hasil `npm run db:generate`.
6. [src/lib/auth.ts](file:///c:/Users/ADVAN/Documents/visualcode-aegis/src/lib/auth.ts) — Konfigurasi Auth.js v5 lazy (`NextAuth(() => buildAuthConfig())`) dengan `DrizzleAdapter(getDb(), ...)`, database session strategy, injeksi `session.user.id`, serta helper `requireUser()` (melempar `401 UNAUTHORIZED` jika session tidak ada).
7. [src/app/api/auth/[...nextauth]/route.ts](file:///c:/Users/ADVAN/Documents/visualcode-aegis/src/app/api/auth/[...nextauth]/route.ts) — Route handler Auth.js v5 (`runtime = "nodejs"`).
8. [src/lib/security/rate-limit.ts](file:///c:/Users/ADVAN/Documents/visualcode-aegis/src/lib/security/rate-limit.ts) — Serverless PostgreSQL rate limiter (`checkRateLimit`, `assertRateLimit`) berbasis atomic `INSERT ... ON CONFLICT DO UPDATE` pada tabel `rate_limits`.
9. [src/lib/__tests__/phase1.test.ts](file:///c:/Users/ADVAN/Documents/visualcode-aegis/src/lib/__tests__/phase1.test.ts) — 8 unit test untuk logger rekursif, validasi env OAuth, kelengkapan 12 tabel schema, inisialisasi `getDb()`, `requireUser()` (401 & valid session), serta `checkRateLimit`/`assertRateLimit` (`429`).

---

## 2. Ringkasan Schema Database (`src/db/schema.ts`)

- **Auth.js v5:** `users`, `accounts`, `sessions`, `verification_tokens`.
- **Monitored Websites:** `targets` (`userId`, `url`, `hostname`, `label`, `isActive`, `lastStatus`, `lastTlsState`, `lastCheckedAt`, indeks `targets_user_id_idx` & `targets_cron_lookup_idx`).
- **Scan Records & Findings:**
  - `scans` (`targetId`, `trigger`, `status`, `httpStatus`, `latencyMs`, `redirectCount`, `errorCode`, `tlsValid`, `tlsIssuer`, `tlsValidTo`, `tlsDaysRemaining`, `headersScore`, `headersGrade`, `headersHash`, `headersJson`, `checkedAt`).
  - `scan_findings` (`scanId`, `targetId`, `source`, `severity`, `category`, `title`, `description`, `remediation`).
  - `ai_reports` (`targetId`, `scanId`, `headersHash`, `summary`, `findingsJson`, `model`).
- **Telegram & Notifications:** `telegram_links`, `telegram_link_tokens`, `notifications`.
- **Rate Limiting:** `rate_limits` (`key`, `count`, `windowExpiresAt`).

---

## 3. Hasil Pengujian Aktual

1. **`npm run db:generate`** → Exit code `0` — Menghasilkan `drizzle/0000_first_colonel_america.sql` untuk 12 tabel.
2. **`npm run typecheck`** (`tsc --noEmit`) → Exit code `0`.
3. **`npm run lint`** (`eslint .`) → Exit code `0`.
4. **`npm run test`** (`vitest run`) → Exit code `0` — `2` file test, `13/13` passed (`foundation.test.ts`: `5/5`, `phase1.test.ts`: `8/8`).
5. **`npm run build`** (`next build --webpack`) → Exit code `0` — Static (`/`, `/_not-found`) & Dynamic (`/api/auth/[...nextauth]`, `/api/health`) berhasil dikompilasi.
6. **Live Neon DB (`drizzle-kit push` / query live & OAuth roundtrip):** **BLOCKED** — `.env.local` dengan `DATABASE_URL` branch development Neon serta OAuth Client ID/Secret belum tersedia di lingkungan saat ini.

---

## 4. Masalah yang Ditemukan & Diselesaikan

1. **`DATABASE_URL` di `src/lib/env.ts` sempat wajib pada `optionalNonEmpty`:** Transformasi string kosong sebelumnya tidak membungkus outer schema dengan `.optional()`, menyebabkan `parseServerEnv({ NODE_ENV: "test" })` gagal. Diperbaiki menggunakan `optionalNonEmpty.pipe(...)`.
2. **Testabilitas `requireUser()`:** Memanggil `auth()` langsung menyulitkan stubbing ESM pada Vitest; ditambahkan parameter opsional `getSession = auth` di `requireUser()` sehingga tetap zero-overhead di runtime dan teruji penuh di unit test.

---

## 5. Rekomendasi Langkah Berikutnya

1. Buat `.env.local` berisi `DATABASE_URL` (Neon development branch), `AUTH_SECRET`, dan OAuth credentials (`AUTH_GITHUB_ID`/`SECRET` atau `AUTH_GOOGLE_ID`/`SECRET`), lalu jalankan `npm run db:push` (atau `drizzle-kit migrate`) untuk memverifikasi migrasi pada Neon dev branch.
2. Setelah disetujui, lanjut ke **Phase 2 — SSRF-Safe Scanning Engine** (URL/CIDR validation, IP pinning, HTTP health checker, TLS certificate inspector, dan security headers analyzer).

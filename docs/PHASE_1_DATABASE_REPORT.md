# Phase 1 Database Foundation Report — Aegis by VisualCode

> **Tanggal:** 2026-12-01
> **Cakupan:** Database foundation (6 tabel inti dengan UUID primary key, relasi kepemilikan, Drizzle migration pada Neon dev database, dan unit tests). Auth.js, Telegram bot, dan scanner belum diimplementasikan.

---

## 1. Struktur 6 Tabel & Relasi (`src/db/schema.ts`)

Seluruh tabel menggunakan `uuid("id").defaultRandom().primaryKey()` dan timestamp `withTimezone: true`.

| # | Tabel | Primary Key | Foreign Keys & Delete Strategy | Unique Constraints & Indexes |
|---|---|---|---|---|
| 1 | `users` | `id` (UUID) | — | `email` (`UNIQUE`), `created_at`, `updated_at` |
| 2 | `monitored_sites` | `id` (UUID) | `user_id` → `users.id` (`ON DELETE CASCADE`) | `monitored_sites_user_url_uidx` (`UNIQUE(user_id, url)`), `monitored_sites_user_id_idx`, `monitored_sites_cron_idx` (`is_active, last_checked_at`) |
| 3 | `scans` | `id` (UUID) | `site_id` → `monitored_sites.id` (`CASCADE`), `user_id` → `users.id` (`CASCADE`) | `scans_site_checked_idx` (`site_id, checked_at`), `scans_user_checked_idx` (`user_id, checked_at`) |
| 4 | `scan_findings` | `id` (UUID) | `scan_id` → `scans.id` (`CASCADE`), `site_id` → `monitored_sites.id` (`CASCADE`), `user_id` → `users.id` (`CASCADE`) | `scan_findings_scan_id_idx`, `scan_findings_site_id_idx`, `scan_findings_user_id_idx` |
| 5 | `telegram_connections` | `id` (UUID) | `user_id` → `users.id` (`CASCADE`, `UNIQUE`) | `user_id` (`UNIQUE`), `chat_id` (`UNIQUE`) |
| 6 | `notifications` | `id` (UUID) | `user_id` → `users.id` (`CASCADE`), `site_id` → `monitored_sites.id` (`CASCADE`), `scan_id` → `scans.id` (`SET NULL`) | `notifications_user_sent_idx` (`user_id, sent_at`), `notifications_site_id_idx` |

### Strategi Kepemilikan & Penghapusan Data
- **Ownership Scoping:** `monitored_sites`, `scans`, `scan_findings`, `telegram_connections`, dan `notifications` seluruhnya memiliki kolom `user_id` yang merujuk langsung ke `users.id` sehingga query otorisasi dapat memfilter pemilik secara langsung.
- **Cascade Delete:** Menghapus `user` akan otomatis membersihkan seluruh `monitored_sites`, `scans`, `scan_findings`, `telegram_connections`, dan `notifications` miliknya. Menghapus `monitored_site` juga membersihkan `scans`, `scan_findings`, dan `notifications` terkait.
- **Audit Preservation (`SET NULL`):** Jika record `scans` dipruning (retensi 30 hari), `notifications.scan_id` otomatis diset `NULL` agar histori notifikasi pengguna tetap terjaga.

---

## 2. Migration yang Dijalankan

- **File Migration:** [drizzle/0000_neat_cloak.sql](file:///c:/Users/ADVAN/Documents/visualcode-aegis/drizzle/0000_neat_cloak.sql) (dihasilkan via `npm run db:generate`).
- **Eksekusi ke Neon Dev DB:** `node --env-file=.env.local ./node_modules/drizzle-kit/bin.cjs migrate` → `[✓] migrations applied successfully!` (exit code `0`).
- **Verifikasi Live Database (`information_schema`):**
  - `TABLES`: `["monitored_sites","notifications","scan_findings","scans","telegram_connections","users"]` (tepat 6 tabel).
  - `FOREIGN_KEYS`: 10 constraint terverifikasi (`9` `CASCADE`, `1` `SET NULL` pada `notifications.scan_id`).

---

## 3. Hasil Pengujian Aktual

1. **`npm run typecheck`** (`tsc --noEmit`): **PASS** (exit code `0`).
2. **`npm run lint`** (`eslint .`): **PASS** (exit code `0`).
3. **`npm run test`** (`vitest run`): **PASS** (`2` file test, `9/9` tests passed — [schema.test.ts](file:///c:/Users/ADVAN/Documents/visualcode-aegis/src/db/__tests__/schema.test.ts) `4/4`, [foundation.test.ts](file:///c:/Users/ADVAN/Documents/visualcode-aegis/src/lib/__tests__/foundation.test.ts) `5/5`).
4. **`npm run build`** (`next build --webpack`): **PASS** (exit code `0`, output: `○ /`, `○ /_not_found`, `ƒ /api/health`).

---

## 4. Catatan & Langkah Berikutnya

- File Auth.js/rate-limit yang sempat dibuat sebelum pemisahan tahap (`src/lib/auth.ts`, `src/app/api/auth/[...nextauth]/route.ts`, `src/lib/security/rate-limit.ts`) telah dibersihkan agar ruang lingkup tetap murni **Database Foundation**.
- Siap melanjutkan ke implementasi **Auth.js v5** (adapter/session tables atau JWT session strategy + `requireUser()`) setelah mendapat persetujuan Anda.

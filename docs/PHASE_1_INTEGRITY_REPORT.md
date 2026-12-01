# Phase 1 Database Integrity Hardening Report — Aegis by VisualCode

> **Tanggal:** 2026-12-01
> **Target Database:** Neon PostgreSQL 18.7 (`server_version_num = 180007`, development database)
> **Cakupan:** Penguatan integritas ownership lintas-tabel dengan Composite Unique Constraints & Composite Foreign Keys, custom SQL `ON DELETE SET NULL ("scan_id")`, serta pengujian langsung (positive & negative tests) terhadap Neon PostgreSQL.

---

## 1. Perubahan Schema & Migration

### Schema Drizzle ([src/db/schema.ts](file:///c:/Users/ADVAN/Documents/visualcode-aegis/src/db/schema.ts))
- **`monitored_sites`:** Menambahkan `UNIQUE (id, user_id)` (`monitored_sites_id_user_uq`).
- **`scans`:** Mengganti FK tunggal menjadi composite FK `scans_site_user_fk`: `(site_id, user_id)` → `monitored_sites(id, user_id)` (`ON DELETE CASCADE`), serta menambahkan `UNIQUE (id, site_id, user_id)` (`scans_id_site_user_uq`).
- **`scan_findings`:** Mengganti 3 FK tunggal menjadi composite FK `scan_findings_scan_site_user_fk`: `(scan_id, site_id, user_id)` → `scans(id, site_id, user_id)` (`ON DELETE CASCADE`).
- **`notifications`:**
  - `notifications_site_user_fk`: `(site_id, user_id)` → `monitored_sites(id, user_id)` (`ON DELETE CASCADE`).
  - `notifications_scan_site_user_fk`: `(scan_id, site_id, user_id)` → `scans(id, site_id, user_id)` (`ON DELETE SET NULL ("scan_id")`).

### Alasan Custom SQL Migration ([drizzle/0001_familiar_captain_cross.sql](file:///c:/Users/ADVAN/Documents/visualcode-aegis/drizzle/0001_familiar_captain_cross.sql))
1. **Urutan DDL Constraint:** `drizzle-kit generate` menghasilkan `ADD CONSTRAINT ... FOREIGN KEY` sebelum `ADD CONSTRAINT ... UNIQUE`. Di PostgreSQL, `UNIQUE` target harus dibuat terlebih dahulu sebelum `FOREIGN KEY` yang merujuknya; urutan pada `0001_familiar_captain_cross.sql` disesuaikan agar migration berjalan atomik dan tidak merusak data.
2. **Column-Specific `ON DELETE SET NULL ("scan_id")`:** Karena `notifications.site_id` dan `notifications.user_id` bernilai `NOT NULL`, `ON DELETE SET NULL` standar pada composite FK 3-kolom akan mencoba men-NULL-kan ketiga kolom dan gagal. PostgreSQL 15+ (Neon menjalankan PostgreSQL 18.7) mendukung `ON DELETE SET NULL ("scan_id")` sehingga penghapusan baris `scans` hanya men-NULL-kan `scan_id` sementara `site_id`, `user_id`, dan histori notifikasi tetap utuh.

---

## 2. Verifikasi Langsung pada Neon PostgreSQL

Eksekusi `drizzle-kit migrate` berhasil (`[✓] migrations applied successfully!`). Query verifikasi langsung ke `information_schema.table_constraints` & `pg_get_constraintdef`:
- `monitored_sites_id_user_uq`: `UNIQUE (id, user_id)`
- `scans_id_site_user_uq`: `UNIQUE (id, site_id, user_id)`
- `scans_site_user_fk`: `FOREIGN KEY (site_id, user_id) REFERENCES monitored_sites(id, user_id) ON DELETE CASCADE`
- `scan_findings_scan_site_user_fk`: `FOREIGN KEY (scan_id, site_id, user_id) REFERENCES scans(id, site_id, user_id) ON DELETE CASCADE`
- `notifications_site_user_fk`: `FOREIGN KEY (site_id, user_id) REFERENCES monitored_sites(id, user_id) ON DELETE CASCADE`
- `notifications_scan_site_user_fk`: `FOREIGN KEY (scan_id, site_id, user_id) REFERENCES scans(id, site_id, user_id) ON DELETE SET NULL (scan_id)`

---

## 3. Hasil Pengujian Aktual (Setelah Edit Terakhir)

### A. Real PostgreSQL Integration Tests (`npm run test:db` — [integrity.db.test.ts](file:///c:/Users/ADVAN/Documents/visualcode-aegis/src/db/__tests__/integrity.db.test.ts))
**Status: PASS (`1/1` test suite passed, `5.49s`)** langsung terhadap Neon PostgreSQL:
- **Negative Test 1:** `scans` dengan `site_id` milik User A dan `user_id` milik User B → ditolak PostgreSQL (`23503`).
- **Negative Test 2:** `scan_findings` dengan `scan_id` milik Site A1 dan `site_id` milik Site B1 atau `user_id` milik User B → ditolak PostgreSQL (`23503`).
- **Negative Test 3:** `notifications` dengan `site_id` milik User A dan `user_id` milik User B → ditolak PostgreSQL (`23503`).
- **Negative Test 4:** `notifications` dengan `site_id` milik Site A2 (User A) dan `scan_id` milik Site A1 (User A) → ditolak PostgreSQL (`23503`).
- **Positive Test 1 & 2:** Insert valid `users`, `monitored_sites`, `scans`, `scan_findings`, `telegram_connections`, dan `notifications` berhasil.
- **Positive Test 3 (`ON DELETE SET NULL ("scan_id")`):** Menghapus `scans` otomatis menghapus `scan_findings` (`CASCADE`), sementara baris `notifications` tetap bertahan dengan `scan_id = NULL` dan `site_id` / `user_id` utuh.
- **Positive Test 4 (`CASCADE` & Cleanup):** Menghapus `users` otomatis menghapus seluruh `monitored_sites`, `telegram_connections`, dan `notifications` terkait, serta `afterAll` membersihkan data uji.

### B. Verification Gates Lainnya
- `npm run typecheck` (`tsc --noEmit`): **PASS** (exit `0`)
- `npm run lint` (`eslint .`): **PASS** (exit `0`)
- `npm run test` (`vitest run`): **PASS** (`2` file, `9/9` tests passed)
- `npm run build` (`next build --webpack`): **PASS** (exit `0`)

---

## 4. Kesimpulan

Integritas relasional multi-tenant di level PostgreSQL kini terjamin secara matematis melalui composite foreign keys dan terverifikasi langsung pada Neon PostgreSQL 18.7 tanpa mengubah/menghapus data yang ada. Siap melanjutkan ke implementasi **Auth.js v5** setelah mendapat persetujuan Anda.

# Phase 1 Auth & Database Design Review — Aegis by VisualCode

> **Tanggal Review:** 2026-12-01
> **Cakupan:** Review integritas ownership pada 6 tabel (`src/db/schema.ts`), evaluasi tabel Auth.js, perbandingan JWT vs. Database Session untuk Neon + Vercel, serta kompatibilitas `users` dengan `@auth/drizzle-adapter`.
> **Status:** Read-only review (tidak mengubah schema, tidak menjalankan migration, dan tidak mengimplementasikan Auth.js).

---

## 1. Review Konsistensi Ownership & Integritas Relasional

### Kondisi Saat Ini (`src/db/schema.ts`)
Saat ini seluruh tabel anak memiliki kolom `user_id` dan foreign key tunggal masing-masing:
- `monitored_sites.user_id` → `users.id` (`CASCADE`)
- `scans.site_id` → `monitored_sites.id` (`CASCADE`), `scans.user_id` → `users.id` (`CASCADE`)
- `scan_findings.scan_id` → `scans.id` (`CASCADE`), `scan_findings.site_id` → `monitored_sites.id` (`CASCADE`), `scan_findings.user_id` → `users.id` (`CASCADE`)
- `notifications.user_id` → `users.id` (`CASCADE`), `notifications.site_id` → `monitored_sites.id` (`CASCADE`), `notifications.scan_id` → `scans.id` (`SET NULL`)

### Temuan Kritis: Celah Cross-Tenant pada Level Database
Karena `scans`, `scan_findings`, dan `notifications` memakai **foreign key tunggal yang terpisah**, PostgreSQL saat ini **tidak mencegah** secara matematis apabila ada bug di layer aplikasi yang mencoba menyisipkan:
1. Baris `scans` dengan `site_id` milik **User A**, tetapi `user_id` diisi **User B**.
2. Baris `scan_findings` dengan `scan_id` milik **Site A**, tetapi `site_id` diisi **Site B** atau `user_id` diisi **User B**.
3. Baris `notifications` dengan `site_id` milik **Site A**, tetapi `user_id` diisi **User B** (atau `scan_id` milik **Site C**).

### Rekomendasi Solusi: Composite Foreign Keys
Untuk menjaga performa query per-user (`WHERE user_id = $1`) **sekaligus** menjamin integritas lintas-tabel di level PostgreSQL:

1. **Pada `monitored_sites`:** Tambahkan `UNIQUE (id, user_id)`.
2. **Pada `scans`:** Ganti FK terpisah menjadi **Composite FK** `(site_id, user_id)` → `monitored_sites(id, user_id)` (`ON DELETE CASCADE`).
   - *Hasil:* Sebuah `scan` **mustahil** mengacu pada `monitored_sites` milik user lain.
   - Tambahkan `UNIQUE (id, site_id, user_id)` pada `scans`.
3. **Pada `scan_findings`:** Ganti 3 FK terpisah menjadi **Composite FK** `(scan_id, site_id, user_id)` → `scans(id, site_id, user_id)` (`ON DELETE CASCADE`).
   - *Hasil:* `scan_findings` **mustahil** memiliki kombinasi `user_id`, `site_id`, dan `scan_id` yang tidak konsisten.
4. **Pada `notifications`:**
   - Gunakan **Composite FK** `(site_id, user_id)` → `monitored_sites(id, user_id)` (`ON DELETE CASCADE`) untuk menjamin notifikasi selalu milik pemilik website yang benar.
   - Untuk `scan_id` (yang nullable dengan `ON DELETE SET NULL`), **tetap gunakan FK tunggal** `scan_id` → `scans(id)` (`ON DELETE SET NULL`), karena di PostgreSQL `ON DELETE SET NULL` standar pada composite FK `(scan_id, site_id, user_id)` akan mencoba men-NULL-kan `site_id` dan `user_id` yang berstatus `NOT NULL` (kecuali memakai sintaks khusus `ON DELETE SET NULL (scan_id)` PostgreSQL 15+ yang belum didukung native oleh semua versi Drizzle builder). Konsistensi `scan_id` terhadap `site_id` divalidasi di helper server `recordNotification()`.

---

## 2. Evaluasi Kebutuhan Tabel Auth.js

| Tabel Auth.js | Perlu untuk MVP Aegis? | Penjelasan |
|---|---|---|
| `accounts` | **Opsional / Disarankan jika memakai `DrizzleAdapter`** | Menyimpan relasi OAuth (`provider`, `providerAccountId`, token OAuth) ke `users.id`. Berguna jika nanti menambah GitHub selain Google agar akun tidak duplikat. |
| `sessions` | **Tidak perlu** (jika pakai JWT) / **Wajib** (jika pakai DB session) | Hanya dipakai jika `session.strategy === "database"`. |
| `verification_tokens` | **Tidak perlu** | Hanya dipakai untuk login Email / Magic Link. Aegis MVP hanya menggunakan Google OAuth. |

---

## 3. Perbandingan JWT Session vs. Database Session (Neon + Vercel)

| Aspek | JWT Session (`strategy: "jwt"`) | Database Session (`strategy: "database"`) |
|---|---|---|
| **Latency & Neon Free Tier** | **Unggul.** `auth()` memverifikasi cookie terenkripsi secara lokal tanpa query ke Neon pada setiap request halaman/API. Menghemat compute-hours Neon Free Tier. | Setiap request dashboard, Server Action, dan API route melakukan `SELECT` ke Neon melalui HTTP, menambah latency (~50–150ms) dan pemakaian compute Neon. |
| **Edge Middleware Compatibility** | Dapat diverifikasi di Edge Runtime tanpa koneksi DB. | Tidak kompatibel dengan Edge Middleware standar tanpa adapter HTTP tambahan. |
| **Kompleksitas Schema** | Tidak butuh tabel `sessions` maupun `verification_tokens`. | Wajib menambah tabel `sessions` dan pembersihan session kedaluwarsa. |
| **Revokasi Session** | Tidak instan sebelum `maxAge` habis (dapat dimitigasi dengan `maxAge` 7 hari). | Revokasi instan (`DELETE FROM sessions`). |

---

## 4. Rekomendasi Strategi Autentikasi

**Rekomendasi:** Gunakan **Auth.js v5 dengan Google OAuth + JWT Session Strategy (`strategy: "jwt"`)**, dengan sinkronisasi user ke tabel `users` (UUID) di Neon PostgreSQL.

**Alasan Teknis:**
1. **Efisiensi Free Tier:** Menghilangkan query database pada setiap pengecekan session di Vercel Serverless dan Neon Free Tier.
2. **Kesederhanaan Schema:** Tidak perlu menambah tabel `sessions` dan `verification_tokens`. (Jika hanya menggunakan Google OAuth dan melakukan upsert `users` berdasarkan `email` di callback `signIn` + menyematkan `users.id` UUID ke JWT `token.sub`, bahkan tabel `accounts` tidak wajib ditambahkan—atau dapat ditambahkan 1 tabel `accounts` jika ingin memakai `DrizzleAdapter` standar untuk multi-provider OAuth di masa depan.)
3. **Konsistensi UUID:** `session.user.id` selalu berisi UUID `users.id` dari Neon sehingga seluruh query `monitored_sites`, `scans`, `scan_findings`, `telegram_connections`, dan `notifications` tetap terikat ketat pada `users.id`.

---

## 5. Kompatibilitas `users` dengan `@auth/drizzle-adapter`

Berdasarkan inspeksi tipe pada `node_modules/@auth/drizzle-adapter/lib/pg.d.ts`:
- `users.id`: `uuid("id").defaultRandom().primaryKey()` → **Kompatibel** (`PgUUID` didukung eksplisit oleh `DefaultPostgresUsersTable`).
- `users.name`: `text("name")` → **Kompatibel** (`PgText`, nullable).
- `users.email`: `text("email").notNull().unique()` → **Kompatibel** untuk Google OAuth (Google selalu menyertakan `email` terverifikasi; catatan: jika nanti menambah GitHub OAuth dengan email privat, `notNull()` perlu dipertimbangkan ulang).
- `users.emailVerified`: `timestamp("email_verified", { mode: "date", withTimezone: true })` → **Kompatibel** (`PgTimestamp`, nullable).
- `users.image`: `text("image")` → **Kompatibel** (`PgText`, nullable).
- Kolom tambahan (`createdAt`, `updatedAt`) dengan `.defaultNow().notNull()` **kompatibel** karena memiliki nilai default database.

---

## 6. Ringkasan Rekomendasi Sebelum Implementasi Auth.js

1. **Perkuat integritas DB (opsional/disarankan sebelum Auth.js):** Tambahkan composite unique/foreign key pada `monitored_sites(id, user_id)`, `scans(site_id, user_id)` + `(id, site_id, user_id)`, `scan_findings(scan_id, site_id, user_id)`, dan `notifications(site_id, user_id)` melalui satu migration Drizzle baru.
2. **Pilih strategi Auth.js:** Google OAuth + `strategy: "jwt"` + `users` UUID table (tentukan apakah ingin **tanpa tabel tambahan** via `signIn`/`jwt` callback ke `users`, atau **menambah tabel `accounts`** untuk `DrizzleAdapter` standar).

# Phase 1 Auth.js Integration Report — Aegis by VisualCode

> **Tanggal:** 2026-12-01
> **Strategi:** Auth.js v5 + Google OAuth Provider + `DrizzleAdapter` + JWT Session (`strategy: "jwt"`) pada Neon PostgreSQL.
> **Cakupan:** Penambahan tabel `accounts`, konfigurasi Auth.js (`src/lib/auth.ts`), route `/api/auth/[...nextauth]`, endpoint terlindungi `/api/auth/me`, guard `requireUser()`, validasi `requireAuthEnv()`, dan pengujian autentikasi.

---

## 1. Perubahan Schema & Migration

- **Tabel `accounts` ([src/db/schema.ts](file:///c:/Users/ADVAN/Documents/visualcode-aegis/src/db/schema.ts)):**
  - Kolom standar `DrizzleAdapter`: `user_id` (`uuid`, FK → `users.id` `ON DELETE CASCADE`), `type`, `provider`, `provider_account_id`, `refresh_token`, `access_token`, `expires_at`, `token_type`, `scope`, `id_token`, `session_state`.
  - **Primary Key:** Composite PK `(provider, provider_account_id)` — memastikan akun Google selalu terhubung melalui identitas provider stabil (`sub`), bukan hanya email.
  - **Index:** `accounts_user_id_idx` pada `user_id`.
  - Tabel `sessions` dan `verification_tokens` **tidak ditambahkan** sesuai keputusan arsitektur JWT untuk MVP.
- **Migration ([drizzle/0002_worried_the_order.sql](file:///c:/Users/ADVAN/Documents/visualcode-aegis/drizzle/0002_worried_the_order.sql)):** Diterapkan ke Neon dev database via `npm run db:migrate` (`[✓] migrations applied successfully!`).

---

## 2. Konfigurasi Auth.js v5 & Proteksi Akses

1. **[src/lib/env.ts](file:///c:/Users/ADVAN/Documents/visualcode-aegis/src/lib/env.ts):**
   - Menambahkan `requireAuthEnv()` yang memvalidasi `AUTH_SECRET` (`>= 32` karakter), `AUTH_GOOGLE_ID`, dan `AUTH_GOOGLE_SECRET`.
   - Jika tidak lengkap, melempar error dengan daftar nama variabel yang kurang tanpa pernah menyertakan nilai secret.
2. **[src/lib/auth.ts](file:///c:/Users/ADVAN/Documents/visualcode-aegis/src/lib/auth.ts):**
   - Konfigurasi lazy `NextAuth(() => buildAuthConfig())` dengan `DrizzleAdapter(getDb(), { usersTable: users, accountsTable: accounts })`.
   - Provider tunggal MVP: `Google({ clientId, clientSecret })`.
   - `session: { strategy: "jwt", maxAge: 7 * 24 * 60 * 60 }`.
   - Callback `jwt`: menyematkan UUID database user ke `token.sub = user.id`.
   - Callback `session`: menyalin `token.sub` ke `session.user.id`.
   - Helper `requireUser()`: melempar `AppError("UNAUTHORIZED", "Authentication required.", 401)` bila session atau `user.id` tidak ada.
3. **Routes:**
   - [src/app/api/auth/[...nextauth]/route.ts](file:///c:/Users/ADVAN/Documents/visualcode-aegis/src/app/api/auth/%5B...nextauth%5D/route.ts) (`runtime = "nodejs"`).
   - [src/app/api/auth/me/route.ts](file:///c:/Users/ADVAN/Documents/visualcode-aegis/src/app/api/auth/me/route.ts) (`GET /api/auth/me` dilindungi `requireUser()`).

---

## 3. Hasil Pengujian Aktual

1. **`npm run db:migrate`** → **PASS** (exit `0`, tabel `accounts` diterapkan ke Neon dev database).
2. **`npm run test:db`** ([integrity.db.test.ts](file:///c:/Users/ADVAN/Documents/visualcode-aegis/src/db/__tests__/integrity.db.test.ts)) → **PASS** (`2/2` tests passed, `14.19s`) langsung terhadap Neon PostgreSQL:
   - Verifikasi `DrizzleAdapter.createUser`, `linkAccount` (`provider: "google"`), dan `getUserByAccount` mengembalikan UUID user yang sama tanpa duplikasi user.
   - Verifikasi seluruh positive & negative composite FK integrity test tetap lulus.
3. **`npm run test`** (`vitest run`) → **PASS** (`3` files, `13/13` tests passed — termasuk [auth.test.ts](file:///c:/Users/ADVAN/Documents/visualcode-aegis/src/lib/__tests__/auth.test.ts) `4/4`):
   - `requireAuthEnv` gagal dengan pesan jelas tanpa membocorkan secret.
   - `buildAuthConfig` mengonfigurasi Google provider + JWT strategy + `token.sub` & `session.user.id` berisi UUID.
   - `requireUser()` dan `GET /api/auth/me` menolak akses tanpa sesi (`401 UNAUTHORIZED`), mengizinkan akses saat sesi valid (`200`), dan menolak kembali setelah logout (`session = null`).
4. **`npm run typecheck`** (`tsc --noEmit`) → **PASS** (exit `0`).
5. **`npm run lint`** (`eslint .`) → **PASS** (exit `0`).
6. **`npm run build`** (`next build --webpack`) → **PASS** (exit `0`, route terkompilasi: `/`, `/_not-found`, `/api/auth/[...nextauth]`, `/api/auth/me`, `/api/health`).

> **Catatan Kejujuran Pengujian:** Alur OAuth interaktif langsung di browser terhadap `accounts.google.com` memerlukan login Google interaktif oleh pengguna pada server lokal (`npm run dev` / `http://localhost:3000/api/auth/signin`), sehingga bagian tersebut terverifikasi melalui unit test callback JWT/session + integration test `DrizzleAdapter` langsung ke Neon PostgreSQL.

---

## 4. Catatan Keamanan

- **Secret Hygiene:** `AUTH_SECRET`, `AUTH_GOOGLE_ID`, dan `AUTH_GOOGLE_SECRET` hanya dibaca di server via `requireAuthEnv()`, tidak pernah diekspos ke `NEXT_PUBLIC_*`, dan tidak pernah dicatat di log.
- **Fail-Closed Access:** `requireUser()` menolak semua permintaan tanpa `session.user.id` dengan `401 UNAUTHORIZED`.
- **Stable Identity Linking:** Penggunaan `(provider, provider_account_id)` sebagai primary key pada `accounts` mencegah pembajakan/duplikasi akun berbasis perubahan email semata.

Menunggu persetujuan Anda sebelum melanjutkan ke **Phase 2 — SSRF-Safe Scanning Engine**.

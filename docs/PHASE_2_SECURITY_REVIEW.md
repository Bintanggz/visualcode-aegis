# Phase 2 Security Review — Website Management (Aegis by VisualCode)

> **Tanggal:** 2026-12-02
> **Auditor:** Internal Security Review (Phase 2)
> **Cakupan:** Otorisasi multi-tenant, validasi input & SSRF defense, keamanan token verifikasi kepemilikan, rate limiting, dan manajemen secret.

---

## 1. Kontrol Keamanan yang Diterapkan

### 1.1 Tenant Isolation & Authorization
- Semua endpoint `/api/sites*` dan halaman `/sites*` memverifikasi sesi melalui `requireUser()` / `auth()`.
- `userId` selalu diambil dari `session.user.id` (JWT `token.sub` berisi UUID `users.id`), tidak pernah dari request body atau query parameter.
- Semua query CRUD & verifikasi memfilter `and(eq(monitoredSites.id, siteId), eq(monitoredSites.userId, userId))`, diperkuat oleh composite foreign keys di PostgreSQL.
- Pengujian: seluruh route mengembalikan `401 UNAUTHORIZED` tanpa sesi ([phase2-sites.test.ts](file:///c:/Users/ADVAN/Documents/visualcode-aegis/src/lib/__tests__/phase2-sites.test.ts)), dan akses lintas-user ditolak `404 NOT_FOUND` pada Neon PostgreSQL ([integrity.db.test.ts](file:///c:/Users/ADVAN/Documents/visualcode-aegis/src/db/__tests__/integrity.db.test.ts)).

### 1.2 URL Validation & SSRF Protection ([src/lib/security/url-ssrf.ts](file:///c:/Users/ADVAN/Documents/visualcode-aegis/src/lib/security/url-ssrf.ts))
- **Protocol & Port:** Hanya mengizinkan `http:` (port default/80) dan `https:` (port default/443). Menolak kredensial URL (`user:pass@host`).
- **Hostname Blocklist:** Menolak `localhost`, `*.localhost`, `*.local`, `*.internal`, `*.localdomain`, `metadata.google.internal`, `ip6-localhost`, `ip6-loopback`.
- **CIDR Blocklist (IPv4 & IPv6):** Menolak `0.0.0.0/8`, `10.0.0.0/8`, `100.64.0.0/10`, `127.0.0.0/8`, `169.254.0.0/16` (cloud metadata), `172.16.0.0/12`, `192.168.0.0/16`, `224.0.0.0/4`, `240.0.0.0/4`, `::/128`, `::1/128`, `fe80::/10`, `fc00::/7`, `ff00::/8`, serta IPv4-mapped IPv6 (`::ffff:0:0/96`).
- **DNS A & AAAA Resolution:** `validateTargetUrlWithDns` memeriksa seluruh record `A` dan `AAAA` via `dns.lookup(..., { all: true })` dan menolak jika ada satu pun IP yang masuk blocklist.
- **IP-Pinned Well-Known Fetcher:** `ssrfSafeFetchText` menghubungkan socket `node:http` / `node:https` langsung ke IP tervalidasi (`Host` header & TLS SNI `servername` dipertahankan), menonaktifkan redirect, dan membatasi ukuran respons (`64KB`) serta timeout (`4.000ms`).

### 1.3 Ownership Verification & Anti-Bypass
- Token dibuat menggunakan `crypto.randomBytes(16).toString("hex")` (`128-bit` CSPRNG) dengan TTL 24 jam.
- **Hash-Only Storage:** Database (`monitored_sites.verification_token_hash`) hanya menyimpan digest `SHA-256` dari token. Plaintext token hanya dikembalikan satu kali saat `POST /api/sites/[id]/verify/challenge`, tidak pernah disimpan di DB, tidak pernah dikembalikan oleh `GET /api/sites*`, dan tidak pernah dicatat di log.
- Pencocokan token saat verifikasi dilakukan dengan meng-hash token kandidat dari target dan membandingkannya dengan `crypto.timingSafeEqual`.
- Mengubah `url` melalui `PATCH /api/sites/[id]` otomatis mereset `verificationStatus` ke `UNVERIFIED` dan menghapus `verifiedAt` serta `verificationTokenHash` untuk mencegah bypass verifikasi domain-swap.
- Endpoint challenge & verifikasi dilindungi PostgreSQL-backed `assertRateLimit` (`10 / 10 menit` untuk generate token, `5 / 10 menit` per site untuk verifikasi).

### 1.4 Atomic Website Quota (`MAX_SITES_PER_USER = 10`)
- Batas 10 website/user dijaga secara atomik di PostgreSQL melalui trigger `BEFORE INSERT` (`enforce_monitored_sites_quota`) yang melakukan row lock `SELECT 1 FROM users WHERE id = NEW.user_id FOR UPDATE` sebelum menghitung jumlah baris `monitored_sites`.
- Teruji langsung terhadap Neon PostgreSQL dengan 12 request `createUserSite` paralel: tepat `10` berhasil dan `2` ditolak (`P0001` → `400 BAD_REQUEST`).

### 1.5 Secret, Git & Log Hygiene
- [.gitignore](file:///c:/Users/ADVAN/Documents/visualcode-aegis/.gitignore) mengecualikan `.env`, `.env.local`, `.env.*.local`, `node_modules/`, dan `.next/` (catatan: folder workspace belum diinisialisasi sebagai repository `.git`; tidak ada commit otomatis yang dijalankan).
- `logger.ts` melakukan redaksi rekursif untuk key sensitif.
- Pemindaian source code memastikan tidak ada secret atau `NEXT_PUBLIC_*` yang membocorkan kredensial server.

---

## 2. Risiko yang Masih Tersisa (Untuk Phase 3)

1. **TOCTOU / DNS Rebinding Saat Scanning (Phase 3):** Validasi DNS pada Phase 2 terjadi saat pendaftaran/verifikasi. Pada Phase 3, scanner HTTP & TLS wajib melakukan resolusi DNS ulang + socket IP pinning + validasi ulang pada setiap redirect hop (maks. 3 hop).

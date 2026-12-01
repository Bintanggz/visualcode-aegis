# Phase 3A Security Review — Security Scanner Foundation (Aegis by VisualCode)

> **Tanggal:** 2026-12-02
> **Cakupan:** Kontrol otorisasi scan, verifikasi kepemilikan wajib, perlindungan SSRF saat scanning (DNS re-resolution, IP pinning, redirect validation), batas resource, dan isolasi eksekusi.

---

## 1. Kontrol Keamanan yang Diterapkan

### 1.1 Target Authority & Ownership Isolation
- **Strict DB Target Lookup:** `createQueuedScan()` dan `executeScan()` hanya mengambil `url` dan `hostname` dari baris `monitored_sites` yang sudah terdaftar atas nama `userId` (`and(eq(monitoredSites.id, siteId), eq(monitoredSites.userId, userId))`), tidak pernah menerima URL bebas dari parameter scan.
- **Verified-Only Gate:** Website dengan `verificationStatus !== "VERIFIED"` (`UNVERIFIED`, `PENDING`, `EXPIRED`) ditolak dengan `403 FORBIDDEN`.
- **Cross-User Rejection:** Percobaan membuat atau mengubah status scan milik user lain ditolak `404 NOT_FOUND` dan diperkuat composite FK `scans_site_user_fk` di PostgreSQL.

### 1.2 Scan-Time SSRF Defense (`ssrf-probe.ts` & `engine.ts`)
- **Fresh DNS Re-Resolution:** `executeScan()` dan setiap hop di `ssrfSafeProbe()` memanggil `validateTargetUrlWithDns()` ulang saat scan dieksekusi—mencegah celah TOCTOU antara waktu pendaftaran dan waktu scan.
- **Socket IP Pinning:** `ssrfSafeProbe()` menghubungkan `node:http` / `node:https` langsung ke IP tervalidasi sambil mempertahankan header `Host` dan TLS SNI `servername`, sehingga tidak terjadi resolusi DNS kedua oleh OS/HTTP client.
- **Manual Redirect Hop Validation (Max 3):** Redirect otomatis dimatikan; setiap `3xx` `Location` di-resolve relatif terhadap URL hop sebelumnya dan divalidasi ulang melalui `validateTargetUrlWithDns()` (maksimal `3` redirect sebelum melempar `TOO_MANY_REDIRECTS`).

### 1.3 Resource, Concurrency & Abuse Controls
- **Rate Limiting:** `assertRateLimit(\`scan:${userId}\`, 10, 300, db)` membatasi max `10` scan per `5` menit per user di PostgreSQL.
- **Concurrency Limits:** Maksimal `1` scan aktif (`QUEUED`/`RUNNING`) per website dan `2` scan aktif per user.
- **Timeout & Body Caps:** Default `5.000ms` per modul/request via `withTimeout()` + `AbortSignal`, serta batas ukuran respons `256KB` (`RESPONSE_TOO_LARGE`).
- **Non-Destructive Scope:** Tidak ada payload berbahaya, brute force, atau port scanning; hanya request `GET`/`HEAD` standar yang diizinkan.

### 1.4 State Machine Integrity
- `transitionScanStatus()` menggunakan conditional `UPDATE ... WHERE id = $1 AND user_id = $2 AND lifecycle_status = $3` sehingga status terminal (`COMPLETED`, `FAILED`, `CANCELLED`) tidak dapat diubah ulang dan race condition transisi status tertolak.

---

## 2. Risiko yang Masih Tersisa (Untuk Phase 3B)

1. **Stale `RUNNING` Recovery:** Perlu mekanisme TTL (mis. `started_at < now() - 60s`) agar lambda crash tidak mengunci slot concurrency secara permanen.
2. **TLS Socket IP Pinning (Phase 3B):** Modul TLS Scanner di Phase 3B wajib menggunakan `tls.connect({ host: pinnedIp, servername: hostname, port: 443 })` agar pemeriksaan sertifikat juga kebal terhadap DNS rebinding.

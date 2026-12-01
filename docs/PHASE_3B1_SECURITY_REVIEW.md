# Phase 3B-1 Security Review — HTTP Security Scanner (Aegis by VisualCode)

> **Tanggal:** 2026-12-02 (Revisi Security Hardening)
> **Cakupan:** Audit keamanan `httpScannerModule` dan `ssrfSafeProbe` pasca revisi klasifikasi severity dan pengujian TCP/TLS IP pinning nyata.

---

## 1. Kontrol Keamanan Terverifikasi

1. **Target & Tenant Authority:**
   - `httpScannerModule` hanya menerima target dari `monitored_sites` milik `userId` yang sudah berstatus `VERIFIED`.
2. **Anti-DNS-Rebinding & IP Pinning (Teruji pada Socket TCP/TLS Nyata):**
   - `ssrfSafeProbe` memanggil `validateTargetUrlWithDns()` pada setiap hop (initial + max 3 redirect) dan memblokir seluruh CIDR IPv4/IPv6 private, loopback, link-local, multicast, dan cloud metadata.
   - `npm run test:net` ([ssrf-probe.net.test.ts](file:///c:/Users/ADVAN/Documents/visualcode-aegis/src/lib/scanner/__tests__/ssrf-probe.net.test.ts)) membuktikan pada server HTTP & HTTPS lokal nyata bahwa:
     - `options.host` menerima IP ter-pin (`93.184.216.34`), `Host` header menerima `example.test`, dan TLS SNI (`TLSSocket.servername`) menerima `example.test`.
     - Validasi sertifikat TLS tetap aktif (`rejectUnauthorized: true`, menolak mismatch hostname dengan `TLS_ERROR`).
     - DNS rebinding pada hop kedua dan redirect ke `127.0.0.1` ditolak dengan `SSRF_BLOCKED`.
3. **Klasifikasi Severity & Integritas Findings:**
   - `SSRF_BLOCKED` diperlakukan sebagai status keamanan internal scanner (`ok: false`, `errorCode: "SSRF_BLOCKED"`, `findings: []`), tidak mencemari daftar temuan kerentanan website.
   - `HTTP 5xx` (`MEDIUM`, `DOWN`) dan `HTTP 404/410` (`LOW`, `DEGRADED`) dipisahkan sebagai indikator ketersediaan/konfigurasi layanan.
   - HTTP tanpa redirect HTTPS mempertimbangkan `httpsAvailable` (`MEDIUM` jika HTTPS tersedia, `LOW` jika belum tersedia).
   - Header `Server` / `X-Powered-By` tetap berstatus `INFO` tanpa klaim pasti teknologi backend.
4. **Resource & Non-Destructive Guardrails:**
   - Total request deadline lintas hop (`timeoutMs`), batas ukuran body `256KB`, dan hanya `GET`/`HEAD` standar.

---

## 2. Risiko yang Tersisa

- **Pemisahan Test Transport:** `phase3b1-http-scanner.test.ts` memakai mock transport untuk menguji redirect loop > 3 hop, slow timeout, dan body > 256KB di sandbox; sementara perilaku TCP/TLS nyata terverifikasi di `ssrf-probe.net.test.ts`.
- **Stale `RUNNING` Scan Recovery:** Tetap menjadi item hardening sebelum Phase 6 (scheduled monitoring).

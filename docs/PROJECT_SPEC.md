# Aegis by VisualCode — Project Specification

> **Version:** 1.0 (MVP Planning)
> **Owner:** VisualCode (Solo Developer)
> **Product Type:** Website Security & Health Monitoring Platform
> **Interfaces:** Web Dashboard (Next.js App Router) + Telegram Bot (grammY Webhook)

---

## 1. Product Vision & Scope

**Aegis by VisualCode** is a lightweight, security-hardened website monitoring platform built for developers, indie hackers, and small teams who need immediate visibility into **uptime, TLS certificate health, HTTP security headers, and actionable AI security assessments**—accessible both from a clean technical web dashboard and directly inside Telegram.

### Non-Goals for MVP
To keep the MVP shippable by a solo developer on free-tier infrastructure, the following are explicitly **out of scope** for v1:
- Multi-region distributed probes (single-region Vercel serverless probes only).
- Full DAST/port scanning or headless-browser rendering (HTTP/TLS/Header inspection only).
- Team RBAC, billing/Stripe subscriptions, or multi-tenant organizations (single-user ownership per target).
- Custom webhook integrations beyond Telegram (Slack/Discord/PagerDuty deferred to post-MVP).

---

## 2. Target Users & Interfaces

### 2.1 Web Dashboard
- **Purpose:** Primary control plane for managing monitored websites, inspecting detailed scan results, reviewing scan history, reading AI security reports, and linking a Telegram account.
- **Access:** Authenticated via Auth.js (OAuth: GitHub / Google).

### 2.2 Telegram Bot (`@AegisVisualCodeBot`)
- **Purpose:** Instant alerting on status transitions (Healthy → Down, TLS <= 14 days, Critical Header Regression) and lightweight ChatOps commands.
- **Supported MVP Commands:**
  - `/start <link_token>` — Links the user's Telegram `chat_id` to their Aegis account via a one-time, time-limited token generated in the Web Dashboard.
  - `/status` — Lists all monitored targets with current HTTP status, latency, and TLS days remaining.
  - `/scan <domain>` — Triggers an on-demand scan for a registered target (rate-limited).
  - `/unlink` — Revokes the Telegram link for the current chat.
  - `/help` — Lists available commands.

---

## 3. Core MVP Features & Acceptance Criteria

### 3.1 User Authentication
- Users sign in via Auth.js (GitHub and/or Google OAuth) to avoid password-management risk and email-delivery infrastructure on free tier.
- Every API route and Server Action enforces session ownership (`target.userId === session.user.id`).

### 3.2 Website Management (CRUD)
- Users can add, edit (display name, check interval/active toggle), pause, and delete monitored websites.
- **MVP Quota:** Max **10 active targets per user** to protect free-tier Neon storage and Vercel execution budgets.
- **Input Validation:** Strict URL normalization (`https://` or `http://`), hostname validation, and immediate SSRF pre-flight rejection for private/loopback/reserved IPs.

### 3.3 HTTP Health Checker
- Performs an SSRF-safe HTTP/HTTPS request (`GET` or `HEAD` with `GET` fallback) with a strict `5,000ms` timeout.
- Records: HTTP status code, total response latency (`ms`), redirect count (max 3 hops, each SSRF-validated), final resolved URL, and failure reason (`TIMEOUT`, `DNS_ERROR`, `CONNECTION_REFUSED`, `SSRF_BLOCKED`, `TLS_ERROR`).

### 3.4 SSL / TLS Certificate Checker
- Connects via Node.js `tls.connect` (with SNI and IP pinning) on port `443` (or target port).
- Extracts: Issuer CN/O, Subject CN, SANs (Subject Alternative Names), `validFrom`, `validTo`, days remaining until expiry, protocol version (`TLSv1.3` / `TLSv1.2`), and chain validity (`authorized`).
- Flags warning at `<= 14 days` remaining and critical at `<= 3 days` or expired/invalid.

### 3.5 Security Headers Analyzer
- Inspects response headers against a deterministic rubric covering 6 essential headers:
  1. `Strict-Transport-Security` (HSTS)
  2. `Content-Security-Policy` (CSP)
  3. `X-Frame-Options` (or `frame-ancestors` in CSP)
  4. `X-Content-Type-Options` (`nosniff`)
  5. `Referrer-Policy`
  6. `Permissions-Policy`
- Computes a deterministic **Grade (`A+`, `A`, `B`, `C`, `D`, `F`)** and numeric score (`0–100`), plus a SHA-256 fingerprint of the normalized security headers for AI report caching.

### 3.6 Scan History
- Stores immutable scan records in Neon PostgreSQL (`scans` table).
- Dashboard displays the last 24–50 scans per target (latency sparkline, status strip, and paginated log table).
- **Retention Policy (Free-Tier Protection):** Automatically prune scan records older than 30 days (or keep latest 100 scans per target) during scheduled maintenance.

### 3.7 Telegram Integration & Alerting
- Account linking via a cryptographically random 32-byte one-time token (expires in 10 minutes).
- **Alert Deduplication (No Spam):** Alerts are sent **only on state transitions** (e.g., `UP -> DOWN`, `DOWN -> UP`, `TLS_OK -> TLS_EXPIRING_14D`, `TLS_EXPIRING -> TLS_CRITICAL_3D`), never repeatedly for the same ongoing outage.

### 3.8 AI Security Reports (Gemini API)
- Generates a structured, plain-English security assessment and copy-pasteable server header remediation snippets (Nginx / Vercel `next.config.ts` / Cloudflare) using the Gemini API (`gemini-2.5-flash` or `gemini-2.0-flash`).
- **On-Demand & Cached:** Never triggered automatically on background cron scans. Generated only when requested by the user, and cached against `(targetId, headerHash, tlsFingerprint)` so repeat views cost **zero** API calls unless the site's headers or TLS state actually changed.

---

## 4. Infrastructure & Security Constraints Summary

| Constraint | Requirement |
|---|---|
| **Hosting** | Vercel Hobby (Free Tier) + Neon Free Tier PostgreSQL |
| **Compute** | 100% Serverless (Next.js App Router API routes & Server Actions); no persistent Node process |
| **Dependencies** | Minimal npm footprint (`next`, `drizzle-orm`, `@neondatabase/serverless`, `next-auth`, `grammy`, `@google/genai`, `zod`, `lucide-react`) |
| **SSRF Defense** | DNS-resolved IP validation against bogon/private CIDRs, socket IP pinning, manual redirect hop re-validation |
| **Rate Limiting** | PostgreSQL-backed sliding-window limiter on auth, manual scans, AI report generation, and Telegram commands |
| **Secrets** | Environment variables only (`VERCEL` encrypted env); `CRON_SECRET` and `TELEGRAM_WEBHOOK_SECRET` verified with `crypto.timingSafeEqual` |

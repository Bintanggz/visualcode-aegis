# Aegis by VisualCode — Technical Architecture

> **Stack:** Next.js App Router (TypeScript) · Tailwind CSS · Neon PostgreSQL · Drizzle ORM · Auth.js v5 · grammY · Gemini API · Vercel (Hobby Free Tier)

---

## 1. System Architecture Overview

Aegis is a **100% serverless, stateless** Next.js App Router application. All persistent state lives in Neon PostgreSQL, and all external integrations (Telegram, Gemini, Target Probes) execute inside short-lived Node.js serverless invocations.

```mermaid
flowchart LR
  User["Web User"] -->|"HTTPS / Auth.js"| NextApp["Next.js App Router on Vercel"]
  TGUser["Telegram User"] -->|"Bot Chat"| TGAPI["Telegram Bot API"]
  TGAPI -->|"POST /api/telegram/webhook"| NextApp
  Cron["Vercel Cron / Free External Trigger"] -->|"GET /api/cron/check"| NextApp

  NextApp -->|"drizzle-orm/neon-http"| Neon["Neon PostgreSQL"]
  NextApp -->|"SSRF-Safe Node http/tls"| Targets["Monitored Public Websites"]
  NextApp -->|"On-Demand + Cached"| Gemini["Google Gemini API"]
  NextApp -->|"Alert on State Change"| TGAPI
```

### Runtime Boundary Rule
- **Scanner & Webhook Routes MUST use `export const runtime = 'nodejs'`:** TLS certificate inspection (`node:tls`), DNS resolution (`node:dns/promises`), and IP-pinned sockets require Node.js core modules unavailable in the Edge Runtime.

---

## 2. Architectural Risks & Contradiction Resolutions

| Risk / Contradiction | Impact | Resolution |
|---|---|---|
| **1. "Continuous Monitoring" vs. "No Permanent Server & Vercel Free Tier"** | Vercel Hobby Cron jobs are limited (once per day per cron) and serverless functions time out at `10s` (Hobby default). Scanning many sites sequentially will fail. | **Bounded Batching + Explicit Modes:**<br>1. **On-Demand Scans** run immediately per target (`< 5s`).<br>2. **Scheduled Sweeps** via `/api/cron/check` process a bounded batch (e.g., max `8` stalest active targets per invocation) concurrently via `Promise.allSettled` with a `4,000ms` per-target abort timeout.<br>3. Default schedule uses Vercel Cron (`1x/day`); users needing 15-min intervals can optionally point a free external trigger (e.g., GitHub Actions schedule) at `/api/cron/check` with `Authorization: Bearer <CRON_SECRET>`. |
| **2. "Strong SSRF Protection" vs. Standard `fetch()`** | Checking DNS before `fetch()` is vulnerable to **DNS Rebinding (TOCTOU)**, and `fetch()` automatically follows `3xx` redirects to `127.0.0.1` or `169.254.169.254`. | **IP-Pinned Custom Request + Manual Redirects:** Resolve DNS once, validate every IP against bogon/private CIDRs, connect directly to the validated IP with the `Host` header & TLS `servername` (SNI) set, and disable auto-redirects (`max 3` manual hops, each re-validated). |
| **3. "grammY" vs. Serverless Cold Starts & "Avoid Unnecessary API Calls"** | `bot.start()` uses long-polling (impossible on Vercel). Also, grammY's `webhookCallback` calls `getMe` on cold start if `botInfo` is not provided. | Use `webhookCallback(bot, 'std/http')` in `POST /api/telegram/webhook`, verify `X-Telegram-Bot-Api-Secret-Token` with `timingSafeEqual`, and pass static `botInfo` (or env-configured bot metadata) to `new Bot(token, { botInfo })` to eliminate cold-start `getMe` calls. |
| **4. "Rate Limiting" vs. "Minimize External Dependencies"** | No Redis (Upstash) means in-memory `Map` limiters reset on every serverless cold start. | Use a lightweight **Neon PostgreSQL sliding-window/fixed-window table (`rate_limits`)** with atomic `INSERT ... ON CONFLICT DO UPDATE`, requiring zero additional external services. |
| **5. "Gemini API" vs. Latency, Quota & Prompt Injection** | Calling Gemini on every scan exhausts free-tier quota and risks timeouts. Malicious target HTTP headers could inject prompts into Gemini. | **On-Demand + Hash Cache + Sanitized Input:** Gemini is called **only** when a user clicks "Generate AI Report". Results are cached by `(targetId, headerHash, tlsStatus)`. All target-supplied header strings are length-capped, stripped of control characters, and wrapped in strict XML/JSON data delimiters in the prompt. |
| **6. Connection Exhaustion in Serverless** | Standard `pg` TCP pools exhaust Neon connection limits across concurrent lambdas. | Use `@neondatabase/serverless` HTTP driver (`drizzle-orm/neon-http`) for stateless single-query HTTP requests—zero persistent TCP pool overhead. |

---

## 3. Database Schema (Drizzle ORM + Neon PostgreSQL)

### Core Tables
1. **`users`, `accounts`, `sessions`** — Standard Auth.js v5 Drizzle adapter tables (`user.id` as UUID/text primary key).
2. **`targets`**
   - `id` (uuid, PK)
   - `userId` (text, FK -> `users.id`, indexed, cascade delete)
   - `url` (text, normalized `https://example.com`)
   - `hostname` (text)
   - `label` (text, optional display name)
   - `isActive` (boolean, default `true`)
   - `lastStatus` (enum: `'UP' | 'DEGRADED' | 'DOWN' | 'UNKNOWN'`, default `'UNKNOWN'`)
   - `lastTlsState` (enum: `'OK' | 'WARN_14D' | 'CRIT_3D' | 'EXPIRED' | 'ERROR' | 'NONE'`)
   - `lastCheckedAt` (timestamp, nullable, indexed for cron ordering)
   - `createdAt` (timestamp)
3. **`scans`**
   - `id` (uuid, PK)
   - `targetId` (uuid, FK -> `targets.id`, indexed, cascade delete)
   - `trigger` (enum: `'MANUAL' | 'CRON' | 'TELEGRAM'`)
   - `status` (enum: `'UP' | 'DEGRADED' | 'DOWN'`)
   - `httpStatus` (integer, nullable)
   - `latencyMs` (integer, nullable)
   - `redirectCount` (integer, default `0`)
   - `errorCode` (text, nullable — e.g., `'TIMEOUT'`, `'SSRF_BLOCKED'`, `'DNS_ERROR'`)
   - `tlsValid` (boolean, nullable)
   - `tlsIssuer` (text, nullable)
   - `tlsValidTo` (timestamp, nullable)
   - `tlsDaysRemaining` (integer, nullable)
   - `headersScore` (integer, `0–100`)
   - `headersGrade` (text, `'A+' | 'A' | 'B' | 'C' | 'D' | 'F'`)
   - `headersHash` (text, SHA-256 of normalized security headers)
   - `headersJson` (jsonb — structured presence/value/status of the 6 core headers)
   - `checkedAt` (timestamp, indexed)
4. **`aiReports`**
   - `id` (uuid, PK)
   - `targetId` (uuid, FK -> `targets.id`, cascade delete)
   - `scanId` (uuid, FK -> `scans.id`, cascade delete)
   - `headersHash` (text, indexed with `targetId` for cache lookup)
   - `summary` (text)
   - `findingsJson` (jsonb — array of `{ severity, title, impact, remediationCode }`)
   - `model` (text, e.g., `'gemini-2.5-flash'`)
   - `createdAt` (timestamp)
5. **`telegramLinks`**
   - `id` (uuid, PK)
   - `userId` (text, FK -> `users.id`, unique, cascade delete)
   - `chatId` (text, unique)
   - `username` (text, nullable)
   - `alertsEnabled` (boolean, default `true`)
   - `createdAt` (timestamp)
6. **`telegramLinkTokens`**
   - `tokenHash` (text, PK — SHA-256 of 32-byte random token)
   - `userId` (text, FK -> `users.id`, cascade delete)
   - `expiresAt` (timestamp)
7. **`rateLimits`**
   - `key` (text, PK — e.g., `scan:user_123`, `ai:user_123`, `tg:chat_456`)
   - `count` (integer)
   - `windowExpiresAt` (timestamp)

---

## 4. Security Architecture

### 4.1 Strong SSRF Protection Pipeline (`src/lib/security/ssrf.ts`)
Every outbound probe (initial URL + every redirect hop) passes through:
1. **Protocol & Port Gate:** Only `http:` and `https:`; only default ports (`80`, `443`). Reject credentials in URL (`user:pass@host`).
2. **Hostname Gate:** Reject literal IP addresses if desired or validate them strictly; reject `localhost`, `*.local`, `*.internal`.
3. **DNS Resolution & CIDR Blocklist:** Call `dns.lookup(hostname, { all: true })`. Reject if **any** returned IPv4/IPv6 address falls inside:
   - IPv4: `0.0.0.0/8`, `10.0.0.0/8`, `100.64.0.0/10` (CGNAT), `127.0.0.0/8`, `169.254.0.0/16` (Link-local / Cloud Metadata), `172.16.0.0/12`, `192.0.0.0/24`, `192.168.0.0/16`, `224.0.0.0/4` (Multicast), `240.0.0.0/4`.
   - IPv6: `::1/128`, `::/128`, `fe80::/10`, `fc00::/7` (ULA), `::ffff:0:0/96` (IPv4-mapped IPv6—extract embedded IPv4 and re-check!).
4. **Socket IP Pinning:** Pass the single validated IP to `http.request` / `https.request` / `tls.connect` with `headers: { Host: hostname }` and `servername: hostname` (for TLS SNI) so a second DNS lookup cannot rebind to a private IP.
5. **Manual Redirects & Size Caps:** `maxRedirects = 3`, `timeout = 5000ms`, abort body read immediately (we only need status + headers, cap response body at `0–64KB`).

### 4.2 Authentication, Authorization & Input Validation
- **Auth.js v5:** HTTP-only secure cookies; every Server Action & API Route calls `auth()` and filters all DB queries with `and(eq(targets.id, id), eq(targets.userId, session.user.id))`.
- **Zod Schemas:** All API payloads, URL inputs, and query params are validated via `zod` before touching the DB or network.

### 4.3 Webhook & Cron Verification
- **Telegram Webhook (`POST /api/telegram/webhook`):** Read `X-Telegram-Bot-Api-Secret-Token`, compare against `process.env.TELEGRAM_WEBHOOK_SECRET` using `crypto.timingSafeEqual` on fixed-length buffers. Reject with `401` on mismatch.
- **Cron Endpoint (`GET /api/cron/check`):** Compare `Authorization: Bearer <CRON_SECRET>` using `crypto.timingSafeEqual`.

### 4.4 Rate Limiting Policy (PostgreSQL-Backed)
- `POST /api/targets/[id]/scan`: max **10 requests / 5 minutes** per user.
- `POST /api/targets/[id]/ai-report`: max **5 requests / 15 minutes** per user.
- Telegram `/scan`: max **5 requests / 5 minutes** per `chatId`.

### 4.5 Secret Management
- All secrets (`DATABASE_URL`, `AUTH_SECRET`, `AUTH_GITHUB_ID/SECRET`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `GEMINI_API_KEY`, `CRON_SECRET`) stored exclusively in `.env.local` (gitignored) locally and Vercel Encrypted Environment Variables in production. Never prefixed with `NEXT_PUBLIC_`.

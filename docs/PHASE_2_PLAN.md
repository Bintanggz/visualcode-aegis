# Phase 2 Plan — Website Management (Aegis by VisualCode)

> **Status:** Pre-Implementation Plan
> **Prerequisite:** Phase 0, Phase 1 Database Foundation, Integrity Hardening, and Auth.js v5 (Google OAuth + JWT) completed and verified.

---

## 1. Pre-Implementation Audit Summary

- **Database (`src/db/schema.ts` & `drizzle/`):**
  - 7 tables live in Neon PostgreSQL 18.7 (`users`, `accounts`, `monitored_sites`, `scans`, `scan_findings`, `telegram_connections`, `notifications`) with composite foreign keys enforcing tenant ownership.
  - `monitored_sites` currently lacks ownership verification columns (`verificationStatus`, `verificationMethod`, `verificationToken`, `verificationExpiresAt`, `verifiedAt`).
  - `rate_limits` table is needed in `src/db/schema.ts` to protect verification and mutation endpoints against abuse without in-memory state.
- **Auth.js v5 (`src/lib/auth.ts`):**
  - `requireUser()` resolves `session.user.id` (UUID) from JWT `token.sub` and throws `401 UNAUTHORIZED` when unauthenticated. No changes needed to Auth.js core architecture.
- **Design System (`docs/DESIGN_SYSTEM.md`, `COLOR_TOKENS.md`, `COMPONENT_GUIDELINES.md`, `DESIGN_DIRECTION.md`):**
  - Dark-first `#09090B` canvas, `Geist` / `Geist Mono`, `tabular-nums`, `1px` hairline borders, max `8px` radius, multi-signal status pills, and zero non-functional buttons or fake statistics.

---

## 2. Planned Changes

### 2.1 Database Schema & Migration (`0003_*`)
1. Add enums `verification_status` (`UNVERIFIED`, `PENDING`, `VERIFIED`, `EXPIRED`) and `verification_method` (`DNS_TXT`, `HTTP_WELL_KNOWN`).
2. Extend `monitored_sites` with:
   - `verificationStatus` (default `"UNVERIFIED"`)
   - `verificationMethod` (nullable)
   - `verificationToken` (nullable)
   - `verificationExpiresAt` (nullable, `timestamptz`)
   - `verifiedAt` (nullable, `timestamptz`)
3. Add `rate_limits` table (`key` PK, `count`, `windowExpiresAt`).
4. Generate and apply migration to Neon development database.

### 2.2 URL Validation & SSRF Protection (`src/lib/security/url-ssrf.ts`)
- Validate URL format, allow only `http:` and `https:`, reject embedded credentials (`user:pass@`), restrict ports (`80`/`443` or default), normalize hostname and URL.
- Block `localhost`, `*.localhost`, `*.local`, `*.internal`, `*.localdomain`, `metadata.google.internal`, and all dangerous IPv4/IPv6 ranges (loopback, private RFC1918, CGNAT, link-local / cloud metadata `169.254.0.0/16`, multicast, reserved, IPv4-mapped IPv6 `::ffff:0:0/96`, ULA `fc00::/7`).
- Resolve DNS A and AAAA records (`node:dns/promises`) and reject if any resolved IP is blocked.
- Also provide a **scan-time/verification-time IP-pinned HTTP requester** (`ssrfSafeFetchText`) for HTTP well-known verification so no raw `fetch(userUrl)` is ever used.

### 2.3 Ownership Verification Strategy
- **Primary Recommended Method: DNS TXT (`_aegis-verify.<hostname>`)** — Zero outbound HTTP connection to target, zero SSRF risk, works behind WAF/auth.
- **Secondary Supported Method: HTTP Well-Known (`/.well-known/aegis-verification.txt`)** — Executed via IP-pinned `node:http`/`node:https` (manual redirect disabled, max 64KB, 4s timeout) + `crypto.timingSafeEqual`.
- Tokens: `aegis-verify-<32 hex chars>` (128-bit `crypto.randomBytes(16)`), 24-hour expiration, rate-limited (`5` attempts / `10` minutes per site).
- Editing a site's `url` automatically resets `verificationStatus` to `"UNVERIFIED"` and clears `verifiedAt` / token.

### 2.4 Website CRUD & API Routes (`runtime = "nodejs"`)
- `GET /api/sites` — List user's sites (paginated, scoped by `session.user.id`, omits raw verification token).
- `POST /api/sites` — Create site (Zod validated, SSRF checked, max 10 sites per user MVP quota).
- `GET /api/sites/[id]` — Site detail (scoped by `user_id` + `id`).
- `PATCH /api/sites/[id]` — Update `label`, `url`, `isActive` (resets verification if `url` changes).
- `DELETE /api/sites/[id]` — Delete site (scoped by `user_id` + `id`, cascades child records).
- `POST /api/sites/[id]/verify/challenge` — Generate/rotate 24h verification token for chosen method.
- `POST /api/sites/[id]/verify` — Server-side verification check (rate-limited).

### 2.5 Website Management UI
- Root `/` entry page with Google Sign-In CTA (or link to `/sites` when signed in).
- Authenticated `/sites` and `/sites/[id]` App Shell (`240px` left rail, `48px` top bar, real-data summary strip, `44px` table rows, Add/Edit modal, Delete confirmation, Ownership Verification panel).
- Zero Phase 3/4/5 placeholders or dead buttons.

---

## 3. Verification Plan
- Unit + DB integration tests covering CRUD, cross-user isolation, unauthorized `401`, invalid URLs, SSRF IPv4/IPv6/DNS rejection, token expiry, invalid token, successful verification, and cascade delete.
- Run `npm run typecheck`, `npm run lint`, `npm run test`, `npm run test:db`, `npm run build`, and `git diff --check`.
- Deliver `docs/PHASE_2_IMPLEMENTATION_REPORT.md` and `docs/PHASE_2_SECURITY_REVIEW.md`.

# Aegis by VisualCode — Implementation Roadmap

> **Target:** Solo Developer MVP
> **Strategy:** Vertical slices—establish security & database foundations first, then build the core scanning engine, web dashboard, Telegram integration, and AI reports.

---

## Phase 0: Project Bootstrap & Design System Setup
**Goal:** Clean Next.js App Router workspace with database connectivity, styling tokens, and lint/typecheck gates.
- [ ] Initialize Next.js (App Router, TypeScript, Tailwind CSS) and configure `Geist` + `Geist Mono` fonts.
- [ ] Implement CSS custom properties from [COLOR_TOKENS.md](file:///c:/Users/ADVAN/Documents/visualcode-aegis/docs/COLOR_TOKENS.md) and base typography/radius utilities from [DESIGN_SYSTEM.md](file:///c:/Users/ADVAN/Documents/visualcode-aegis/docs/DESIGN_SYSTEM.md).
- [ ] Configure Neon PostgreSQL (`@neondatabase/serverless`) + Drizzle ORM (`drizzle.config.ts`).
- [ ] Create `.env.example` documenting all required secrets.
- **Verification:** `npm run typecheck` and `drizzle-kit push` succeed against a Neon dev branch.

---

## Phase 1: Database Schema & Auth.js Foundation
**Goal:** Authenticated user sessions and strict ownership boundaries.
- [ ] Define Drizzle schema (`users`, `accounts`, `sessions`, `targets`, `scans`, `aiReports`, `telegramLinks`, `telegramLinkTokens`, `rateLimits`).
- [ ] Configure Auth.js v5 with Drizzle adapter and GitHub/Google OAuth provider.
- [ ] Build reusable `requireUser()` helper for Server Components, Server Actions, and Route Handlers.
- [ ] Build PostgreSQL-backed `checkRateLimit(key, limit, windowSec)` utility.
- **Verification:** User can sign in, sign out, and unauthenticated requests to `/api/*` or `/dashboard` are rejected/redirected.

---

## Phase 2: SSRF-Safe Scanning Engine (Core Backend)
**Goal:** Deterministic, security-hardened HTTP + TLS + Security Header scanner.
- [ ] Implement `src/lib/security/ssrf.ts` (URL normalization, DNS resolution, IPv4/IPv6 CIDR blocklist, IP-pinned `http`/`https` request, manual redirect loop).
- [ ] Implement `src/lib/scanner/http.ts` (latency measurement, status code, error classification).
- [ ] Implement `src/lib/scanner/tls.ts` (`node:tls` IP-pinned handshake, issuer/validity/days-remaining extraction).
- [ ] Implement `src/lib/scanner/headers.ts` (6-header rubric, `0–100` score, `A+`–`F` grade, SHA-256 `headersHash`).
- [ ] Combine into `runTargetScan(target, trigger)` orchestrator that persists to `scans` and updates `targets` summary state.
- **Verification:** Unit tests pass for SSRF blocking (`127.0.0.1`, `169.254.169.254`, `10.0.0.1`, `::1`, `::ffff:127.0.0.1`, redirect-to-localhost) and header grading.

---

## Phase 3: Web Dashboard & Target Management UI
**Goal:** Complete, high-density Operate UI following [COMPONENT_GUIDELINES.md](file:///c:/Users/ADVAN/Documents/visualcode-aegis/docs/COMPONENT_GUIDELINES.md).
- [ ] Build App Shell (240px collapsible left rail, 48px top utility bar, dark/light theme toggle).
- [ ] Build Target CRUD (`Add Target` modal with inline SSRF/URL validation, `Targets` table with 44px rows, `tabular-nums`, status pills, 24-check uptime strip, `Run Scan` action).
- [ ] Build Target Detail Page (`/targets/[id]`):
  - Latency SVG sparkline + HTTP summary.
  - Security Headers Matrix (6 core headers).
  - TLS Certificate Inspector rail.
  - Scan History log table.
- [ ] Add skeleton loaders and actionable empty states.
- **Verification:** Full CRUD + manual scan flow works end-to-end in browser; zero console errors; responsive at `390px`, `768px`, and `1440px`.

---

## Phase 4: Telegram Bot Integration & Alerting
**Goal:** Serverless grammY webhook + state-transition alerts.
- [ ] Build `POST /api/telegram/webhook` (`runtime = 'nodejs'`) with `timingSafeEqual` verification of `X-Telegram-Bot-Api-Secret-Token`.
- [ ] Implement Web Dashboard Telegram linking UI (generate 10-min one-time `/start <token>` deep link + unlink action).
- [ ] Implement grammY command handlers (`/start`, `/status`, `/scan <domain>`, `/unlink`, `/help`) with rate limiting.
- [ ] Implement `notifyStateTransition(target, previousState, newScan)` helper sending formatted alerts only when health or TLS severity changes.
- **Verification:** Webhook rejects forged secret tokens (`401`); `/start`, `/status`, and `/scan` work via `ngrok`/Vercel preview; duplicate alerts are suppressed.

---

## Phase 5: Gemini AI Security Reports
**Goal:** On-demand, cached, prompt-injection-safe AI remediation reports.
- [ ] Implement `POST /api/targets/[id]/ai-report` (`runtime = 'nodejs'`) with Auth + Rate Limit (`5 / 15m`).
- [ ] Check `aiReports` cache by `(targetId, headersHash)` before calling Gemini API.
- [ ] Build sanitized prompt template with strict data delimiters and structured JSON output schema (`summary`, `findings[]`).
- [ ] Render the Technical Editorial AI Security Report panel on `/targets/[id]` with copyable remediation snippets.
- **Verification:** First request calls Gemini and caches; second request with unchanged headers returns cached report in `< 200ms` with `0` Gemini calls.

---

## Phase 6: Scheduled Cron, Hardening & Vercel Deployment
**Goal:** Production-ready deployment on Vercel Hobby Free Tier.
- [ ] Implement `GET /api/cron/check` (`CRON_SECRET` verified, bounded batch of stalest active targets, 30-day scan pruning).
- [ ] Configure `vercel.json` cron schedule.
- [ ] Run full security checklist: verify no `NEXT_PUBLIC_` secrets, verify `timingSafeEqual` on all webhook/cron routes, verify SSRF tests, verify WCAG contrast and keyboard navigation.
- [ ] Deploy to Vercel, register Telegram webhook URL (`setWebhook` with `secret_token`), and run live smoke test.

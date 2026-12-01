# AGENTS.md — Aegis by VisualCode

Permanent engineering rules for all coding agents and contributors working on **Aegis by VisualCode**.

## 1. Architecture & Runtime Rules
- **100% Serverless:** Never introduce long-running background workers, `bot.start()` polling, or persistent TCP connection pools.
- **Node.js Runtime for Probes & Webhooks:** Any route performing DNS lookup, TLS inspection (`node:tls`), IP-pinned HTTP requests, or grammY webhook handling MUST declare `export const runtime = "nodejs"`.
- **Database Access:** Always use `@neondatabase/serverless` via `getDb()` (`drizzle-orm/neon-http`) and scope every user-owned query by `session.user.id`.
- **No Premature Dependencies:** Keep dependencies minimal and justified against `docs/TECHNICAL_ARCHITECTURE.md`.

## 2. Security Non-Negotiables
- **SSRF Defense:** All outbound target probes and redirect hops must pass DNS resolution + bogon/private CIDR validation + socket IP pinning. Never use raw `fetch(userUrl)` for target scanning.
- **Secrets:** Never hardcode secrets or expose server secrets via `NEXT_PUBLIC_*`. Validate env vars through `src/lib/env.ts` (`zod`).
- **Webhook & Cron Auth:** Verify `X-Telegram-Bot-Api-Secret-Token` and `Authorization: Bearer <CRON_SECRET>` using `crypto.timingSafeEqual`.
- **Input Validation & Rate Limiting:** Validate all external inputs with `zod` and enforce PostgreSQL-backed rate limits on auth, manual scans, AI reports, and Telegram commands.
- **Logging:** Use `src/lib/logger.ts` and never log raw tokens, cookies, or database URLs.

## 3. Design System Integrity
- Never alter verified design system docs (`docs/DESIGN_SYSTEM.md`, `docs/COLOR_TOKENS.md`, `docs/COMPONENT_GUIDELINES.md`, `docs/DESIGN_DIRECTION.md`) without explicit approval.
- Follow the **Technical Editorial + Minimalist Monitoring** direction:
  - No purple gradients, no glassmorphism, no floating shadow cards, no oversized rounded containers (`max 8px`).
  - Use `tabular-nums` for telemetry, `68ch` max prose measure for AI reports, and multi-signal status indicators (color + shape/icon + text).

## 4. Verification Gates
Before marking any phase complete, run and report actual outputs of:
- `npm run typecheck`
- `npm run lint`
- `npm run test`
- `npm run build`

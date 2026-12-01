# Aegis by VisualCode — Design Direction

> **Aesthetic:** Technical Editorial + Minimalist Monitoring
> **Mode:** Operate-first Dashboard, Read-grade AI Reports
> **Design System References:** [DESIGN_SYSTEM.md](file:///c:/Users/ADVAN/Documents/visualcode-aegis/docs/DESIGN_SYSTEM.md), [COLOR_TOKENS.md](file:///c:/Users/ADVAN/Documents/visualcode-aegis/docs/COLOR_TOKENS.md), [COMPONENT_GUIDELINES.md](file:///c:/Users/ADVAN/Documents/visualcode-aegis/docs/COMPONENT_GUIDELINES.md)

---

## 1. Visual Identity & Tone

Aegis should feel like a precision developer instrument—calm, dense, and immediately trustworthy.

- **Visual Quality References (Principles, Not Templates):**
  - **Linear:** Crisp `1px` hairline borders, restrained dark surface hierarchy, keyboard-first ergonomics (`⌘K`), zero visual clutter.
  - **Vercel:** High-contrast monochrome primary actions, clean tabular telemetry, understated status pills.
  - **Raycast:** Compact, high-density list rows, sharp `6px` interactive radius, clear `<kbd>` shortcut affordances.
  - **Stripe:** Technical editorial clarity in prose, structured key-value inspection panels, copyable code remediation blocks.

---

## 2. Anti-AI-Slop Guardrails

Every screen in Aegis is audited against the following hard bans:
1. **No generic purple/indigo gradients** or ambient glowing blobs.
2. **No excessive glassmorphism** (`backdrop-blur` cards over noisy backgrounds).
3. **No floating cards** with heavy drop shadows or oversized `rounded-2xl` / `rounded-3xl` containers (max container radius is `8px`).
4. **No decorative statistics, fake testimonials, or generic SaaS landing patterns.** Even the root entry page (`/`) leads directly with a crisp, honest product statement, a live static preview of what Aegis inspects (HTTP, TLS, Security Headers), and a direct `Sign in` CTA.
5. **No meaningless animations:** Only an actively running scan pulses. Static badges, icons, and page loads do not animate.
6. **No icon overload:** Icons are used only where they disambiguate status (alongside color + text) or anchor primary navigation.

---

## 3. Surface Architecture

### 3.1 Dark-First Operational Canvas
- **Primary Canvas (`#09090B`):** Deep neutral obsidian reduces eye strain during monitoring sessions and makes semantic status indicators (`Emerald`, `Amber`, `Crimson`) immediately legible without neon glare.
- **Light Mode Parity (`#FAFAFA`):** Full support for a crisp editorial paper light mode via CSS custom properties (`COLOR_TOKENS.md`).

### 3.2 Information Hierarchy
1. **Left Navigation Rail (`240px`):** `Overview`, `Targets`, `Scan History`, `Telegram Alerts`, `Settings`.
2. **Top Utility Bar (`48px`):** Contextual breadcrumbs, quick filter/command trigger, and a single primary CTA (`+ Add Target` or `Run Scan`).
3. **Primary Workspace (`max-width: 1280px`):**
   - **Overview / Targets View:** Compact summary strip (Total Targets, Healthy, Warnings, Critical) + high-density Monitored Targets Table (`44px` rows, `tabular-nums` latency, 24-check uptime strip).
   - **Target Detail View (`8/4` Grid Split):**
     - Left `8` columns: HTTP Health & Latency Sparkline, Security Headers Matrix (6 core headers), and the **AI Security Assessment** (Technical Editorial `68ch` prose + copyable remediation snippets).
     - Right `4` columns: TLS Certificate Inspector (Issuer, SANs, Validity dates, Days remaining) + Target Metadata & Scan History link.

---

## 4. UX Principles for Solo-Developer Practicality

- **Progressive Disclosure:** Keep the main table scannable; put deep certificate chains, raw header values, and AI remediation code inside the Target Detail view.
- **Actionable Empty States:** First-time users see a clear explanation and a single `+ Add Target` trigger—never a blank table or "Nothing here" placeholder.
- **Honest Loading & Error States:** Geometric skeleton rows matching exact table dimensions (`CLS = 0`), and explicit, human-readable error banners (including clear SSRF rejection explanations when a user inputs a private/local IP).
- **Cross-Interface Consistency:** Telegram Bot alerts mirror the dashboard's severity prefixes (`[OK]`, `[WARN]`, `[CRITICAL]`) and monospaced telemetry alignment.

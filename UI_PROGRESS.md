# UI_PROGRESS (Obsidian Kinetic)
Refs: Stitch zips in ~/Downloads (`stitch_fintech_banking_platform_dashboard*.zip` → code.html + screen.png). Extracted copies live in the session scratchpad only.

## Implemented
- **Tokens**: `src/app/globals.css` — exported Tailwind config ported to Tailwind 4 (`@theme`: spacing, type scale, fonts, radii) + semantic colors `--k-*` (dark = exact exported palette, light = proposed palette). Same class names as the HTML (`bg-surface-container-low`, `text-on-surface`, `font-metric-table`…). No CDN.
- **Fonts**: Inter / Plus Jakarta Sans / JetBrains Mono via next/font; Material Symbols Outlined self-hosted (`material-symbols` pkg).
- **Shell** (`components/ui.tsx`): sidebar `w-72` (288), header `h-16` (64), grouped nav w/ icons (`navmeta.ts`), active state, sandbox-status card, profile menu (language, sign out), bell, theme toggle (light/dark/system, persisted, no-flash script), off-canvas drawer < 1024px.
- **Search** (`SearchBox.tsx`, `/search`): header box + ⌘/Ctrl-K; server-side, tenant-scoped (merchants: own payments/orders/invoices/products; staff: merchants by permission, payments by id).
- **Mobile card-list tables** (`StackTables.tsx` + CSS): every `main table` becomes a card list < 768px (labels from `<th>`); opt out with `data-no-stack`.
- **Financial Dashboard** → `/dashboard` (ref 1). Real data: payments, fees, refunds, settlements, sandbox card, accounts, activity table (filters + pagination), CSV export (`/dashboard/export`, audited).
- **Banking & Treasury Operations** → `/dashboard/banking` (ref 2). Real data: bank accounts, transfers, cards.
- Existing pages inherit the new shell/tokens via legacy color remaps (zinc/emerald/… under `[data-theme=dark]`).

## Status
- Dark: reference pages implemented. Light: same components/layout, theme variables only.
- Layout-shift test (JS bounding boxes, every element, dark vs light): 0 of 402 (banking @1037px) and 0 of 525 (dashboard @1218px) elements moved. Sidebar 288px, header 64px confirmed.
- Phone (375px): no horizontal overflow on dashboard; drawer and card-list tables checked.

## Remaining differences / not done
- **No pixel-diff vs screen.png was run** (no Playwright/compare tooling set up); similarity % is NOT measured. Comparison so far is by eye + geometry checks.
- Content intentionally differs from refs: DZD, ShyftPay, sandbox wording; no FDIC/yield/T-bill/Stripe claims (non-custodial). KPI card heights differ slightly (172px vs ~163px).
- Light palette deviations (contrast/function): primary-container #7C3AED and on-primary-container #FFFFFF (gradient buttons/badges), tertiary-container #059669, shadows include a 1px violet ring (cards would vanish otherwise).
- Logo is a Material `shield_lock` tile (no ShyftPay logo asset in repo).
- Admin pages rebuilt with reference components (`components/ref.tsx`: PageHead via `<Shell sub chip actions>`, Panel, RefTable, Cell, Pills, Notice): overview, merchants, settlements, orders, kyb queue, disputes, audit, ledger, flags, status, risk, risk/[id], risk/rules, analytics, support, support/[id], support/settings, banking, email. forms, compliance and kyb/[id] were rebuilt as well (panels, reference tables, chips); all admin pages now use the reference components. Auth, /pay, /track, merchant sub-pages likewise; not re-verified after the primitive change. Tablet (768px) and Arabic RTL not visually verified.
- Dev note: the :3000 500 ("Can't resolve fs") was fixed by the other session (node-only startup moved to `src/instrumentation-node.ts`). Do not run `next build` while dev is up (shared `.next`).

## Next
1. Rebuild auth/checkout/track with reference components; re-check merchant pages after the primitive change. 2. Playwright pixel baselines (both themes, 3 sizes). 3. Tablet/RTL pass.

## Auth pages
- login, register (backend chat, `AuthShell`), and now forgot, reset/[token], login/mfa on the same `AuthShell` (`social={false}` hides the Google button/terms). Light theme there follows the backend chat's Stripe-style palette; dark uses Obsidian Kinetic tokens. Checked light, dark and 375px. Not restyled: customer-login (uses SiteLayout), security/setup (inside Shell).

## ShyftPay 2027 (supersedes the look above, nothing removed)
- Tokens/components: last section of `globals.css`. Landing `/` rebuilt; SiteLayout header (floating rounded bar, sticky from md) and footer restyled; `Stat` cards get corner ticks.
- Checked in a browser (Google Fonts blocked in that session, so fallback fonts): landing light (1280) + phone (390, no horizontal overflow), login dark, app shell light + dark. Not re-checked page by page: admin bodies, /pay, /track, merchant sub-pages (they inherit tokens).

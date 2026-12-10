# PROGRESS
**Phase:** 1–2 (foundation, identity/admin) + slice of 5 (sandbox payments). Delivered v0.1 locally.
## Done (tested = vitest 7 passing)
- Next.js 15 / TS strict / Tailwind 4; PGlite embedded Postgres (.data/pg), versioned-by-bootstrap SQL schema
- Auth: argon2id, hashed server-side sessions (HttpOnly), login throttle, RBAC (platform + merchant roles)
- Immutable double-entry ledger (DB triggers: immutable + balanced), idempotent postings
- Payment state machine, sandbox provider (3 test outcomes incl. 3DS), partial/full refunds, over-refund + cross-tenant guards, idempotency
- Hash-chained audit log; feature flags (live ones locked); institutions directory seeded (25)
- UI: landing, login/register, merchant dashboard+payments, hosted sandbox checkout, admin (overview, merchants KYB status, ledger, audit, flags)
## Buyer protection (v0.2) — done
- Orders auto-created on capture with policy snapshot (physical 7d, electronics 14d, digital 5d, service 7d; versioned table)
- Shipments + carrier event ingestion (dedupe, stale/out-of-order ignored); delivery only via carrier event (sandbox simulator in /admin/orders)
- Customer secret-link page /track/<token>: status, dispute open + messages (no account merge)
- Disputes (one active/order), merchant reply, staff resolve (full/partial/reject -> idempotent refund)
- Settlement: pure eligibility fn, request (merchant) -> confirm (staff, maker-checker) -> ledger entry; refunds blocked after settlement
- Tests: 13 passing (6 new). UI manually checked: order list/detail/ship. Not yet clicked through: /track, admin disputes/settlements pages (typecheck + domain tests OK)
- Gaps: evidence uploads, appeals, chargebacks, real carrier adapters, email notifications
## MFA + i18n (v0.3) — done
- TOTP (RFC 6238, verified vs RFC vectors), replay-protected (last step stored), AES-256-GCM encrypted secrets (dev key in .data/enc.key; prod needs APP_ENC_KEY/KMS), 8 hashed one-time recovery codes
- Login: password -> pending session (no access) -> /login/mfa; 5-attempt lockout; mandatory for staff (forced enrollment before admin access)
- Security Center /security: enable/disable (non-staff: password+code), active sessions list, revoke one/all others
- Step-up (code <10 min old) on: settlement confirm, feature flags, staff dispute refunds, merchant refunds (if MFA on)
- i18n fr/en/ar with RTL, cookie-based, switcher in shell/landing/login/register/checkout/track; test enforces all t() keys exist in 3 languages
- i18n coverage: landing, auth, security, merchant dashboard/payments/orders list, checkout, customer track, nav, statuses. NOT translated yet: admin page bodies, merchant order detail, error messages from server logic (French), emails (none yet)
- Dev: `node scripts-reset-mfa.mjs <email>` (server stopped) resets a dev account's MFA. Tests: 21 passing.
- Gaps: passkeys/WebAuthn, phone OTP, email verification, password recovery, device names in session list

## API keys + webhooks (v0.4) — done
- Keys: sk_test_ only (live locked), secret/restricted with scopes, expiry, revoke, roll (old valid 24h), shown once, SHA-256 stored, last-used, request log, 120 req/min/key
- REST v1: POST/GET /payments, GET /payments/:id, POST /payments/:id/refunds (Idempotency-Key required), strict zod (mass-assignment blocked), tenant-scoped 404, openapi.json, docs at /developers
- Webhooks: transactional outbox (events+deliveries in same tx), HMAC-SHA256 `t=,v1=` signatures, 24h dual-secret rotation, exponential backoff 5s→6h, dead-letter after 7, manual replay, in-process dispatcher (2s tick, row leasing)
- SSRF: https only, private/loopback/link-local/mapped-v6 blocked at creation AND send time (DNS-pinned lookup + IP-literal check), no redirects, 8s timeout; dev-only loopback allowance for local receiver
- Console: /dashboard/developers (keys, endpoints, deliveries, API log). Step-up on key/secret changes
- Events: payment.succeeded/failed/requires_authentication, refund.created, order.delivered, dispute.opened/resolved, settlement.confirmed, ping
- Tests: 32 passing (tests found+fixed two real SSRF bypasses: ::ffff:127.0.0.1 and IP-literal hosts skipping DNS hook)
- Gaps: publishable keys, IP allow-lists per key, per-endpoint auto-disable, Redis/Temporal worker (dispatcher is in-process), SDKs, event list/retrieve API, console page not translated

## Design system: Obsidian Kinetic + light mode (v0.5 UI) — done
- Tokens in src/app/globals.css (`:root` light, `[data-theme=dark]` dark). Dark re-maps Tailwind zinc/white/emerald/rose/amber/sky/brand vars, so pages need no edits. Fonts: Plus Jakarta Sans / Inter / JetBrains Mono (next/font).
- ThemeToggle (localStorage `shyftpay-theme`, falls back to system pref, no-flash inline script in layout). NavLinks = active-state sidebar. Shell/Badge/Stat/VolumeChart restyled.
- Conventions: use .card .btn .btn-ghost .input .label .chip, `font-mono tabular-nums` (`.money`) for amounts. Theme-layer files: globals.css, layout.tsx, ui.tsx, ThemeToggle, NavLinks, VolumeChart.
- Top bar (Shell): sandbox env pill, language, theme toggle, user chip + sign out; mobile gets a horizontal nav. No search box (no search backend).
- Not done: bespoke Stitch layouts (treasury cards, sweep/yield, corporate cards) — no such backend features (non-custodial sandbox); only the visual language was applied. Pages with hardcoded colors not re-checked in dark: admin bodies, /pay, /track.

## KYB onboarding (v0.5) — done
- Versioned dynamic form (kyb_default): sections/fields stored as JSON; field types text/textarea/number/date/select/multiselect/checkbox/file; conditional (equals/notEquals/in/notIn), per-field validation (regex, min/max, minAge), sensitive (encrypted at rest, masked), expiring docs, FR/EN/AR labels, bank options from institutions directory
- Admin builder /admin/forms: add/remove field, toggle required, add section -> publishes new version (cases keep their version). No code changes needed
- Merchant /dashboard/onboarding: 6-step wizard + review, draft saves, server-side validation, hidden answers dropped, locked after submit (unlocked on info request), timeline
- Documents: POST /api/kyb/upload (origin check, 5MB, PDF/PNG/JPEG by magic bytes, EICAR/active-PDF heuristic -> quarantine), per-file AES-256-GCM envelope encryption on disk, versioned (history kept), expiry dates
- Review /admin/kyb: queue, assign, approve/reject docs (reason), request more docs, internal notes, decisions (verified requires all required docs approved+unexpired), append-only event history, sensitive reveal audited + step-up, document download audited + step-up (404 for unauthorized)
- Org status now changes only via KYB decisions (removed direct approve buttons/action)
- Tests: 41 passing. Manually e2e in browser: register -> wizard (validation errors, conditional fields) -> uploads -> submit -> review -> approve -> verified
- Gaps: real malware engine (ClamAV) and S3 storage adapter, expiry reminder emails (needs email provider), sanctions/PEP screening (provider), ID liveness/OCR, per-document reviewer four-eyes, drag-reorder in builder, builder UI not translated, form-field rename migration
- Test data left in dev DB: merchant kyb.tester@example.com (password set during test), Test Boutique SARL (verified)

## Commerce tools (v0.6) — done
- Products + prices (immutable; one-time/recurring, trial, variant label), categories map to buyer-protection policy; archive instead of delete
- Coupons (% or fixed, max redemptions enforced atomically in SQL, expiry)
- Payment links: fixed or product×qty, reusable/single-use/max-uses/expiry, server-derived amount, coupon at checkout, QR codes, per-link analytics (views/checkouts/paid/revenue). Single-use enforced at confirm time (second pending payment is blocked)
- Invoices: draft -> open with gapless per-org/year numbers (INV-YYYY-nnnnnn), tax snapshot (0/9/19%), discount, DB triggers make issued invoices/lines immutable, public tokenized page /i/<token>, one payment per invoice (idempotency key), void rules, PDF (FR/EN, dependency-free writer; Arabic text not rendered)
- Credit notes (CN-…): paid invoices only, capped at invoice total, executes refund via ledger (idempotent), step-up required
- Subscriptions: trial or immediate first invoice, per-period invoice generation (idempotent via unique period), activation on payment, past_due, auto-cancel >14d, cancel now / at period end, reminders schedule (-3/0/+3/+7 days) recorded as events; in-process billing loop (60s) + sandbox "run billing now". NO automatic charging (needs provider mandate)
- Webhook events added: invoice.finalized, invoice.paid, subscription.past_due
- Navigation moved to src/lib/nav.ts (design session owns components/ui.tsx); ui.tsx merchantNav is now unused
- Tests: 58 passing (17 new)
- Gaps: reminder emails (no provider), donation/open-amount links, per-link branding, product images, inventory, shipping rates on checkout, discounts on invoices via coupon (manual discount only), UI pages French-only, subscription plan changes/proration

## Risk + compliance (v0.7) — done
- Risk engine: 11 versioned rules (fraud: email velocity, repeated failures email/org, amount outlier, new-merchant-large, refund rate, dispute rate; AML: declared-volume vs KYB, structuring near threshold, large settlement; KYB: duplicate identity via keyed blind index of NIF/NIS/RC/RIB). Score 0-100 (medium>=30, high>=60), every non-trivial evaluation stored immutably with per-rule explanation + rule version
- Decisions: ONLY human-curated controls are adverse (block list, temporary payment pause -> payment fails safely before the provider). Statistical high scores open a manual-review case and hold settlement (generic merchant-facing message, no tipping-off); allow list skips scoring
- Review queue /admin/risk (+case page): take, false positive / confirmed / escalated (STR reference field; no auto-filing), justification required, feedback feeds per-rule precision stats; step-up for confirmed/escalated
- Rules/lists/restrictions page: edit points+params (copy-on-write versions), block/allow lists (emails masked in UI/audit), org settlement_hold / payment_pause with expiry
- Hooks: payment confirm, settlement request+confirm, KYB submit/verify (open compliance case or unresolved screening blocks verification)
- Screening: provider interface; SANDBOX synthetic list only (clearly labelled); without a provider results are 'not_configured' and never 'clear'; flag sanctions_screening_required makes a real clear result mandatory; potential matches need reviewer decision (confirmed -> org restricted)
- Privacy: data-request intake (30-day SLA), access export (staff, MFA, audited), erasure auto-refused for records within retention (default 10y, to be validated legally) or under legal hold, legal holds
- Admin nav moved to src/lib/nav.ts; overview shows open risk cases
- Tests: 74 passing (16 new). Browser-verified: rules page, block list entry, blocked payment declined + event stored
- Gaps: IP/device signals (not captured yet), real sanctions/PEP provider, case SLA alerts/notifications (no channel), merchant-level risk score dashboards, ML models, consent register, automated retention purge jobs, data-correction workflow is intake-only, pages French-only

## Email platform (v0.8) — done
- Provider adapter: sandbox (dev, stores messages; /dev/mail inbox), Brevo transactional API (per public docs, NOT verified live), none (prod default: messages stay queued, never faked as sent). Env in .env.example
- Outbox queue: idempotent dedupe keys, leasing worker (3s loop), retry backoff 1m/5m/30m/2h/12h then failed, manual retry, suppression re-checked at send time, header-injection-safe recipients/subjects
- Suppression: hard bounce/complaint -> global; marketing opt-out only affects marketing; provider webhook /api/email/webhook (bearer secret) maps delivered/bounce/spam/unsubscribe/open/click
- Templates (FR/EN/AR, RTL, escaped, text+HTML): verify email, reset/changed password, new login, MFA enabled, invoice issued/reminder/paid, receipt, refund, KYB status/info request/expiry, settlement, dispute, staff alert
- Wired: payments (receipt), refunds, invoices (issued, reminders replace the old "recorded only" events, paid), KYB decisions (no internal note leaked), disputes, settlements, login/MFA security alerts, KYB expiry notices (30d/7d/expired), stale risk/KYB cases (>48h) to staff
- Auth flows: email verification (confirm-button page so scanners can't burn the token), password reset (no enumeration, 1h, single use, hashed, revokes all sessions, MFA still enforced), rate limits
- Notification center /notifications (in-app + per-category email prefs; security mandatory)
- Marketing /dashboard/marketing: consent-attested imports with immutable consent records, lists, campaigns (plain-text -> safe HTML, mandatory postal address + unsubscribe footer, List-Unsubscribe one-click headers, 1000 recipients / 5 per day caps, test send, stats from provider events), per-merchant signed unsubscribe
- Admin /admin/email: provider status, queue stats, retry, suppression list, real DNS check for SPF/DKIM/DMARC
- CSP framing relaxed to same-origin (frame-ancestors 'self') for previews
- Tests: 94 passing (20 new). Browser-verified: forgot -> dev mailbox -> reset -> password_changed + new_login emails -> login with new password
- Gaps: drag-and-drop builder, A/B tests, automated sequences, SMS/WhatsApp/push adapters, domain-per-merchant, attachments/PDF in emails, bounce-rate throttling, unsubscribed-page i18n, customer language detection (defaults fr), user-facing email change flow

## Banking + cards (v0.9) — done (SANDBOX partners only; live locked)
- Directory: institutions carry capabilities (linking/transfers/cards) + integration status; only 6 sandbox-enabled by default (BEA, BNA, CPA, BADR, SGA, BaridiMob), others NOT assumed compatible; "live" blocked while live_transfers flag locked; admin editor at /admin/banking (MFA)
- Accounts: authorized-link flow via partner adapter (no bank credentials), number encrypted + blind-index dedupe + last4 only, ownership-verification challenge (5 attempts), default settlement account (MFA), partner-reported balance + statement lines clearly distinct from the internal ledger, internal sub-accounts/budgets (explicitly not bank accounts)
- Beneficiaries: maker-checker approval, partner name-check shown (advisory), any edit re-triggers verification
- Transfers: pending_approval -> approved/scheduled -> submitting -> processing/completed/failed, held (risk), pending_reconciliation; creator can never approve (service + DB trigger), instruction immutable (trigger), per-transfer/daily limits, idempotency key, scheduling (<=90d) with background release, cancel only before submission, recover = NEW instruction needing approval, fee estimate, PDF receipt (no full account number)
- Ambiguity handling: partner timeout never becomes "failed" or blind retry: parked as pending_reconciliation, partner status queried with idempotency key; "not found" allows bounded safe resubmission (<=3); verified by tests that debit happens exactly once
- Risk: new rules transfer_large + new_beneficiary_transfer -> review case holds submission; released automatically when case is cleared
- Cards: virtual/physical, permanent/temporary/single-use, request -> approve by another member (trigger-enforced), freeze/unfreeze/terminate (terminated is final), replace, limits (decrease immediate, increase needs approver), MCC/country/validity/per-tx/daily/monthly controls, sandbox authorization simulator, transactions list + webhook event + notifications
- Sensitive details: only last4/expiry stored; PAN/CVV exist only in the sandbox issuer-hosted reveal (single-use 60s token, MFA step-up, rate-limited, audited, never logged); sandbox cards are labelled TEST (BIN 9999, Luhn valid, unusable)
- Webhook events: transfer.completed, transfer.failed, card.transaction; emails: transfer approval/status, card status/transaction
- Added second dev member finance@shyftpay.local (same dev password) for maker-checker demos; finance_manager can approve cards/transfers
- Preview frames use sandbox="allow-same-origin" (no scripts); the fully sandboxed variant rendered blank
- Tests: 117 passing (23 new). Browser-verified: link+verify account, beneficiary approval by 2nd user, transfer approved by 2nd user -> completed, card approval, spend controls (per-tx, MCC), card reveal
- Gaps: real partner/issuer integrations (need contracts/credentials), recurring transfers, team management UI (members only via seed), CSV/PDF statements, card receipts/disputes, physical card activation flow details, bulk transfers, FX

## Support tickets (v1.0) — done
- Tickets for 3 requester kinds: merchant users (/dashboard/support), buyers without accounts (/support, secret emailed link /support/t/<token>; optional order context from the tracking page), staff-visible unified inbox (/admin/support)
- Categories -> department + default priority (security = urgent); statuses open/assigned/in_progress/waiting_customer/waiting_merchant/escalated/resolved/closed; sequential numbers TKT-000001
- Conversation: public replies, internal notes (never reach requesters, enforced in the query layer), append-only messages/history (DB triggers), reopen within 14 days, auto-close resolved after 7 days
- Attachments: PDF/PNG/JPEG by magic bytes, 5 files x 5 MB, envelope-encrypted at rest, malware heuristic quarantine, "sensitive" flag = only uploader + staff with support:sensitive (MFA step-up for staff downloads), all downloads audited
- SLA: policies per priority (editable), clock pauses while waiting on the requester and resumes by extending due times, breach flags, auto-escalation on resolution breach (once), priority bump + manager alert
- Staff tools: take/assign (managers), status/priority/department, escalate with reason, canned responses (managed by managers), search across subject/number/email/messages, filters (status, priority, dept, assignee, SLA breached), stats incl. CSAT
- Context links to your own orders/payments/invoices/transfers/cards/disputes (tenant-checked, IDOR-safe); CSAT 1-5 once, after resolution
- Emails/notifications: created (with link), staff reply, resolved + rating request, idle reminder after 3 days, urgent/escalation/assignment alerts to staff
- Abuse controls: same-origin check on upload routes, honeypot, 3 tickets/hour/email for public form, size caps
- Tests: 132 passing (15 new). Browser-verified: public ticket -> staff take, internal note, public reply, resolve -> customer sees only public thread, rates 5 stars; all 3 emails in /dev/mail
- Gaps: business-hours SLA calendars, merchant-side replies on customer tickets (waiting_merchant is manual), round-robin auto-assignment, live chat, ticket merge/split, per-merchant helpdesk branding, translations of the support UI (French only), real email-reply ingestion (inbound email -> ticket)

## Analytics + reports (v1.1) — done
- Merchant /dashboard/analytics: gross volume, net revenue, fees, refunds, successful payments, AOV, success/refund/dispute rates, delivery % and delay, settlement delay, customers new vs returning; gap-free time series (day/week/month auto), previous-period or previous-year comparison with deltas; breakdowns by category, status, delivery, products (links) and paid invoice lines
- Admin /admin/analytics: GPV, platform revenue (fees net of refunded fees), active/new merchants, top merchants, risk decisions, linked accounts per institution, transfers by status
- Ranges: custom dates (end inclusive), presets, validated (<=800 days, bad formats rejected), [from,to) semantics, tenant isolation tested
- Exports /api/reports/<key>: CSV (UTF-8 BOM, RFC4180, formula-injection neutralised), Excel (.xlsx, hand-written OOXML in a stored zip; validated with unzip + XML parse), PDF (first 300 rows); 6 merchant reports (transactions, refunds, settlements, invoices, products, transfers) + 3 staff reports (daily volume, per merchant, risk trends); 50k row cap
- Data protection: customer emails masked by default; full emails only with reports:pii + explicit option; scheduled files never contain PII and are never emailed (notification + secure download); staff exports need fresh MFA; every export/download audited with metadata only (no data); cross-site export links refused
- Scheduled reports: weekly (Mon 06:00 UTC) / monthly (1st), periods last 7d/30d/previous month, encrypted at rest, idempotent claim, in-app + email notification, max 10 per merchant
- Tests: 148 passing (16 new). Browser-verified: analytics with comparison + charts, CSV masked emails, PII option for owner, platform report refused for merchant
- Gaps: PDF has no charts; revenue by wilaya/payment method/chargebacks not available (data not collected in sandbox); no ad-hoc custom report builder; admin scheduled reports; pages French-only; recharts colours follow brand var but not fully themed for dark mode

## Hardening + deploy (v1.2) — done (Docker/CI files written but NOT executed here: no Docker/GitHub available)
- Real PostgreSQL driver (node-postgres pool) selected by DATABASE_URL; PGlite stays dev/test-only and is refused in production. Explicit migrations (`npm run migrate`: advisory lock, checksum table) instead of schema-on-boot
- Whole suite now also runs on PostgreSQL 17 (`npm run test:pg`, throwaway local cluster, per-file schemas): 169 passing; PGlite run: 161 passing + 8 skipped (PG-only)
- Race-condition tests on real PG: payment confirm x8, parallel refunds, same-key refunds, coupon limit, gapless invoice numbers, rate limiter, transfer approve x5 (single debit), settlement x3, audit chain under 150 parallel writes. They found a real bug (audit chain ordered by id, not by lock order) — fixed with a lock-ordered `seq`
- Audit log: hash chain now computed by a DB trigger under an advisory lock (race-free), `verifyAuditChain()` detects edits/removals (tested by bypassing the guard)
- DB-backed rate limiter replaces all in-memory throttles (login, MFA, step-up, API keys, public tickets, links, resets, account verification)
- Least-privilege DB role script + test: app role cannot UPDATE/DELETE evidence tables, TRUNCATE, create/drop, or be superuser
- Production safety: env validation (fail-fast; found and fixed that Next swallows register() errors -> explicit exit), `__Host-` session cookie, CSP without eval + HSTS preload + COOP/CORP, health/ready endpoints, graceful SIGTERM, background jobs started at boot, structured redacting logger
- Production-mode smoke (`scripts/smoke-local.sh`): 13/13 — migrate+role, standalone start, readiness, headers, dev routes 404, CSRF 403, admin guard, SIGTERM drain, bad-config refusal
- Backup/restore rehearsal with data created by the app in production mode as the least-privilege role: encrypted dump -> restore into temp DB -> 6 invariants pass (ledger balanced, no over-refund, audit chain intact...); wrong passphrase rejected
- Security regression suite (tests/security.test.ts): headers, cookie flags, open redirects, CSRF origin checks, SQLi payloads, dangerous-sink + secret scan of the source tree, log redaction, env validation, RBAC invariants (no role bypasses maker-checker), dev-route lockdown
- Supply chain: Next's vendored postcss pinned via npm overrides -> `npm audit --omit=dev` = 0 vulnerabilities; CI workflows (tests on PGlite+PG, smoke, audit, SBOM, gitleaks, trivy image+fs, CodeQL), Dependabot, k6 script (not run)
- Docs: DEPLOYMENT.md, PRODUCTION_CHECKLIST.md (all section-45 gates OPEN; known code gaps listed), RUNBOOK.md, .env.example
- Remaining code gaps before real money: S3 adapter for uploads, CSP nonces, ClamAV, real provider adapters, OTel/Prometheus, scheduled integrity jobs, team management UI, passkeys, key-rotation tooling for APP_ENC_KEY

## Next
1. MFA/TOTP + passkeys, Security Center, email verify (needs email provider adapter)
2. Orders/shipments/buyer protection/disputes/settlements
3. API keys + signed webhooks, payment links polish, products/invoices
4. i18n (fr/ar RTL/en) — NOT done yet; UI is French only
5. Drizzle schema + migrations (currently raw SQL in src/lib/schema.ts), Redis/Temporal workers
## Known gaps / not claimed
No real SATIM/bank/card integration (needs docs+credentials). No KYB forms/doc uploads yet. No CSRF beyond Next server-action origin check. Login throttle is in-memory.
## Last tests: `npm test` ✔ 7/7; manual: login, dashboard, partial refund.

## Public site + docs (done)
- Pages: `/` (home), `/products/[slug]` (8 products), `/pricing` (live from FEE_BPS/policies/SLA), `/trust`, `/integrations` (live institutions, sandbox-labelled), `/about`, `/contact`, `/help` + `/help/[slug]` (9 FAQ), `/status` (live DB check + incidents), `/legal/[doc]` (terms, privacy, buyer-protection, acceptable-use — all marked DRAFT), `/customer-login` (buyer area: emails tracking links, no enumeration, 3/h per email), `/developers` (restyled), `robots.txt`, `sitemap.xml`.
- Content in `src/lib/site.ts` (fr/en/ar); layout `src/components/SiteLayout.tsx` (own file; design-session UI files untouched).
- Admin: `/admin/status` (perm `site:manage`: super_admin, platform_admin) opens/updates incidents; audited. Tables `status_incidents`, `status_updates`.
- Honesty rules: every regulated product has a sandbox caveat; no certification/compliance claims; no contact address/phone published until a legal entity exists.
- Tests: `tests/site.test.ts`. Note: restart `next dev` after schema changes (migration runs at init).

## S3 storage + integrity (done)
- `src/lib/storage.ts` is now async with an S3-compatible backend (SSE, prefix, test hook); callers updated; env checks for S3.
- `src/lib/integrity.ts` daily audit-chain/ledger check with deduped staff alert; `GET /api/metrics` Prometheus gauges (token-gated). Tests: `storage.test.ts`, `integrity.test.ts`.
- Remaining checklist gaps: CSP nonces (touches design-session layout), ClamAV, provider adapters, OTel traces, team UI/passkeys, durable workflows.

## ClamAV scanning (done)
- `scan()` is async: heuristics + clamd INSTREAM (`CLAMAV_HOST`), fail-closed (`ScannerUnavailable`); compose `clamav` service; env warning; tests in `tests/clamav.test.ts` (fake clamd server). Callers in kyb/support await it.

## Team management + invitations (done)
- `/dashboard/team` (perm `team:manage`: owner, administrator): invite by email (7-day single-use link, token hashed, `/invite/[token]` creates a verified member), change role, remove/reactivate (disables account + kills sessions; `users.disabled_at` blocks login and sessions). Rules: owner never grantable, only owner manages administrators, no self-edits, org-scoped, 20 invites/h/org, all actions audited. Template `team_invite` (fr/en/ar). Tests: `tests/team.test.ts` (incl. concurrent acceptance).

## CSP nonces (done)
- `src/middleware.ts` + `src/lib/csp.ts`: per-request nonce, `strict-dynamic`, theme script by hash (drift-tested), API routes get `default-src 'none'` via next.config. `next.config.mjs` no longer sets a page CSP. Verified: dev browser (no violations, hydration + theme OK), `next build` (no static routes), `scripts/smoke-local.sh` 13/13. Tests: `tests/csp.test.ts`, `tests/security.test.ts`.

## Passkeys / WebAuthn (done)
- `src/lib/webauthn.ts` (SimpleWebAuthn v13): registration (resident key + user verification required), username-less login, DB-backed one-shot challenges (multi-replica safe, 5 min), signature-counter compare-and-set, disabled users excluded, RP pinned to `APP_ORIGIN` in production. Routes `/api/webauthn/{register,login}/{options,verify}` (same-origin, throttled; registration needs fresh 2FA if enabled). UI: "Se connecter avec une clé d'accès" on /login, manage on /security. Passkey login = MFA-complete session with fresh step-up. Email + in-app notice on add; audited add/remove/login. Tests: `tests/webauthn.test.ts` with a software ES256 authenticator running the real verification.
- Not verified here: a real authenticator/biometric prompt (no device in this environment); only the graceful-failure path was exercised in the browser.

## Stripe-style card checkout + payment method display (done)
- `/pay/[id]`: two-column Stripe-like checkout (summary left; email, CIB/Visa/Mastercard selector, joined card number + MM/YY + CVC field with live Luhn + brand detection, name, country, postal; sandbox test-card chips). `src/components/CardForm.tsx`, `CardBrand.tsx`.
- Card data policy: the PAN/CVC/name exist only in the request's memory. Persisted: `payments.card_brand/card_last4/card_exp_month/card_exp_year`, a keyed fingerprint (HMAC, repeat-card detection), billing country/postal. Never in URLs, logs (logger now masks spaced/dashed numbers), audit, webhooks, emails (receipt shows "Visa •••• 4242"). `/pay/*` is `no-store`. Per-payment (6/15 min) and per-IP (30/h) throttles against card testing. Real card numbers are rejected in sandbox (only test numbers).
- Lists/detail: merchant `/dashboard/payments` (+ `/dashboard/payments/[id]`), new staff `/admin/payments` (filters: search, status, brand) + `/admin/payments/[id]` (fingerprint + same-card count). API/webhook payment object has `payment_method {type,brand,last4,exp_month,exp_year}`.
- CIB is chosen by the customer (no reliable public BIN rule); Visa/Mastercard are detected from the number. Real card entry in production needs a certified provider's hosted fields (PCI scope) — not implemented.
- Dev server: another project occupies port 3000 on this Mac; ShyftPay was run on 3001. Never `pkill -f "next dev"` (it kills other projects' servers).

## Customer accounts + saved cards (done)
- Customer = `users.kind='customer'` (no org), sign-up at `/account/signup` or inline at checkout; area `/account` (saved cards, payment history, resend verification). Login/passkey/requireUser redirect customers to `/account`.
- "Save my card": after a SUCCEEDED payment the card becomes a vault token row in `payment_methods` (`pm_sbx_…` sandbox token; brand, last4, expiry, fingerprint, consent timestamp) — never the PAN/CVC/name. Guests create the account in the same step (password validated and email checked BEFORE charging); declined/3-DS payments save nothing. Max 10 cards, deduped by fingerprint, soft-delete = instant revoke, audited (`payment_method.saved/used/removed`), email notice.
- Using a saved card (`confirmSaved`): requires a signed-in customer with a VERIFIED email and an unexpired, undeleted method owned by them; payment is linked via `payments.customer_user_id`. History for guest payments with the same email only shows after verification (blocks pre-registration hijack).
- Tests: `tests/savedcards.test.ts`. Kill switch: `SAVED_CARDS=0`.
- With a real provider the token must come from the provider's vault (hosted fields); the sandbox token only replays a sandbox outcome. Not built: off-session/recurring charges, default card, 3-DS on saved cards, customer password change page (use /forgot).

## Verification link + password change (done)
- `/verify/[token]` now links to the visitor's own home (`homeFor(kind)`: customer `/account`, merchant `/dashboard`, staff `/admin`, signed-out `/login`). Security page uses the customer nav for customers.
- Self-service password change on `/security` (all account kinds): current password required, 10+ chars, must differ, not the email, 5 tries/15 min, step-up for 2FA users, other sessions signed out (current kept), notice email, audited (`auth.password_changed` / `auth.password_change_failed`). Tests: `tests/password.test.ts`.

## OpenTelemetry traces (done)
- `src/lib/telemetry.ts` (API wrapper: `withSpan`, `traced`, `tracedLoop`, `bg`, `annotate`, `safeAttrs`, `sqlInfo`), `src/lib/otel-init.ts` (NodeTracerProvider + OTLP/HTTP exporter, ParentBased ratio sampler, flush on SIGTERM; started from `instrumentation-node.ts`). Enabled only when `OTEL_EXPORTER_OTLP_ENDPOINT` is set.
- Instrumented: every `q()` (op + table only), `withTx`, `payment.settle`, `payment.refund`, `job.integrity`; polling loops suppressed unless `OTEL_TRACE_BACKGROUND=1`; logs gain `trace_id`/`span_id`. Env checks for endpoint/sampler. Deps pinned to a mutually compatible, audit-clean set (api 1.9.1, sdk 2.12.1, exporter 0.220.0, core 2.9.0).
- Verified: unit tests with an in-memory exporter (no PAN/email/name/SQL in spans; error messages never recorded), real OTLP export to a local fake collector (service name, Next + db spans, no idle noise), production build + smoke 13/13. Tests: `tests/telemetry.test.ts`. Example alert rules: `docs/alerts.example.yml`.

## Durable workflows (done, not yet run on real PostgreSQL)
- Engine `src/lib/workflow.ts` + definitions `src/lib/workflow-defs.ts`; tables `workflow_runs`/`workflow_events`; loop started from jobs.ts; admin UI `/admin/workflows` (perm `workflows:manage`, retry/cancel with step-up, audited); metrics `shyftpay_workflow_*`; alert rules in docs/alerts.example.yml. Steps are at-least-once: keep them idempotent, no personal data in workflow state.
- Workflows: `payment_expiry` (PAYMENT_EXPIRY_HOURS, default 168, 0=off; invoice payments excluded; checkout shows "expiré") and `dispute_deadline` (DISPUTE_RESPONSE_HOURS, default 48: merchant reminder then agent escalation).
- Tests: tests/workflow.test.ts (PGlite pass 247). TODO next session: run `LC_ALL=C bash scripts/test-pg.sh` (real PG concurrency), restart dev, browser-check /admin/workflows.

## Public-API adapters (done; UNVERIFIED live)
- Shopify fulfilment connector (`src/lib/integrations.ts`, webhook route, `/dashboard/integrations`, tables `integrations`/`integration_events`, `payments.external_ref` also accepted by `POST /api/v1/payments`). OpenSanctions screening adapter (`src/lib/screening-opensanctions.ts`; outage => not_configured). Tests: `tests/adapters.test.ts`. SATIM/bank/issuer/carrier adapters need partner docs and credentials: not started, nothing invented.

## Ownership transfer (done)
- `/dashboard/ownership` + `src/lib/ownership.ts`, table `ownership_transfers` (one active per business), workflow `ownership_transfer`. Owner-only start with password re-entry + fresh 2FA; successor must be an active, email-verified member with 2FA (TOTP or passkey); explicit acceptance (7 days, `OWNERSHIP_TRANSFER_EXPIRY_DAYS`), then a cooling-off delay (24 h, `OWNERSHIP_TRANSFER_DELAY_HOURS`) during which the owner can cancel; everything is re-validated at application and the swap is one locked transaction (old owner becomes administrator). Emails/in-app notices to owner, successor and administrators at each step; audited. Tests: `tests/ownership.test.ts` (full flow through the workflow timers, cancel, decline, expiry, revalidation, concurrent apply).
- Not built: staff-assisted recovery when the owner cannot sign in.
- Test fix: saved-card test no longer false-fails when a random token contains "737".

## Polling loops moved onto the workflow engine (done)
- `src/lib/recurring.ts`: 6 singleton job workflows (`job_<name>`), `ensureRecurringJobs()` from `startBackgroundJobs()`; the old per-process timers (webhooks, mail, billing, banking, integrity, housekeeping) are removed. Engine gained `quiet` (no per-tick events/spans) and `leaseSec` step options, `resumeJob`, a non-blocking worker pump (`WORKFLOW_POLL_MS`, `WORKFLOW_CONCURRENCY`). Jobs never die: errors back off, 5 consecutive failures alert; metric `shyftpay_recurring_jobs_inactive` + alert rule.
- Verified: tests (`tests/recurring.test.ts`: seeding, rescheduling, quiet history, failure backoff/alert/recovery, single-runner under concurrency, pause/resume), real-PG suite 267, production build + smoke 13/13, dev run shows 6 pending jobs, 0 overdue.
- Behavioural change to remember: webhook/mail throughput is one tick at a time fleet-wide (batch 25/2 s for webhooks).

## WooCommerce connector (done; UNVERIFIED live)
- `handleWooWebhook` in `src/lib/integrations.ts` (+ route `/api/integrations/woocommerce/webhook`, merchant form on `/dashboard/integrations`), shared `attachShipment`/`connectStore` with Shopify; `integrations.kind` now allows 'woocommerce'. Contract: custom fields `shyftpay_carrier`/`shyftpay_tracking_number` (or Shipment Tracking extension fallback), order id = payment `external_ref`. Tests in `tests/adapters.test.ts` (signature, ping, dedupe, source binding, org isolation, fallbacks).

## PrestaShop connector (done; UNVERIFIED live)
- Pull-based (`src/lib/prestashop.ts`, job `job_prestashop`, `safeGetJson` in webhooks.ts, `integrations.kind` + `last_error` columns, form on /dashboard/integrations). Tests: `tests/prestashop.test.ts` (injected fetch; URL normalisation, key verification errors, hijack protection, lenient parsing, hourly poll dedupe, org isolation, numeric-ref-only URLs, auth-failure disable + notice, 14-day horizon, SSRF client refusals).

## Magento connector (done; UNVERIFIED live)
- `src/lib/magento.ts` + shared `src/lib/pull-sync.ts` (PrestaShop re-based on it; `__setPrestaFetch` kept as alias), job `job_magento`, form on /dashboard/integrations, `integrations.kind` allows 'magento'. Tests: `tests/magento.test.ts`.

## SDK + hosted card fields (done, sandbox)
- Browser: `public/sdk/shyftpay.js` (`ShyftPay().mountCheckout({paymentId, container, onSuccess…})` or `<div data-shyftpay-payment=ID>`), iframe to `/embed/pay/[id]` (CardForm only). Framing is an ALLOWLIST: per-business `organizations.embed_origins` (https origins, max 10, MFA step-up + audit, page `/dashboard/embed`); middleware looks the origins up per payment via `/api/embed-origins/[id]` and sets `frame-ancestors 'self' <origins>`; no origin or lookup failure = same-origin only; never `*`. Every other page stays same-origin. Messages are status-only (ready/resize/succeeded/failed/requires_action), origin+source checked. 3DS redirects to the hosted page. Embedded submit never saves cards (no third-party cookies). SDK file is served cross-origin (next.config rule `/sdk/:path*`).
- Node: `sdk/node` (zero deps): payments.create/retrieve/list/refund with auto Idempotency-Key + safe retries, `ShyftPay.constructEvent` (webhook signature, rotation-aware, 5 min tolerance). Docs: `/developers/sdk`.
- Tests: tests/sdk.test.ts. Verified in a real browser with a cross-origin host page (test card → `succeeded` event).
- Verified in a browser: registered origin frames and pays; unregistered origin gets a blank frame. Note: X-Frame-Options SAMEORIGIN is still sent on /embed/* — Chrome lets CSP frame-ancestors supersede it (tested); keep an eye on other browsers.
- Gaps: publishable keys / client secrets (the payment id is the capability), npm publish, PHP/Python clients, React component, i18n of embed beyond existing checkout strings.

## IP & device risk signals
- `src/lib/netsignals.ts`: keyed hashes of IP, network (/24, /48) and user-agent+language; IP country on Vercel only. No raw IP/UA stored.
- `checkout_attempts` table (hashed card paths only), purged after 90 days by the housekeeping job; privacy policy updated (fr/en/ar).
- Rules: velocity_ip, failures_ip, cards_ip, cards_device, emails_ip, ip_country_mismatch. Score/flag only; blocking stays block list/pause. Thresholds are uncalibrated (carrier NAT).
- Default risk rules are now inserted (if missing) in production by `npm run migrate` and by MIGRATE_ON_START; before this only the dev seed added them.
- Tests: `tests/netsignals.test.ts`. Not checked in a browser.

## Credit note PDFs
- `creditNotePdf` (fr/en) for issued notes only, with original invoice reference and apportioned tax. Merchant download `/api/credit-notes/<id>/pdf`, customer download from `/i/<token>`. Invoice PDFs already existed.
- PDF writer now maps typographic apostrophes/dashes/quotes instead of printing "?". Arabic is still not rendered. Not checked in a browser.

## Serverless scheduler
- `/api/cron/tick` (Bearer `CRON_SECRET`, 404 otherwise) drains due jobs; daily cron in `vercel.json`. Email and S3 storage adapters already existed: they need keys (docs/DEPLOYMENT.md, "Vercel").
- Pending: Brevo account/key, S3 bucket, `CRON_SECRET` in Vercel; nothing verified against real providers.

## Checkout light/dark — done
- Payment link setting `payment_links.theme` (auto/light/dark; new schema column: applied by MIGRATE_ON_START on Vercel, otherwise run `npm run migrate` first). Buyer light/dark switch on /l/<slug> and /pay/<id> (`shyftpay-pay-theme`; buyer choice > link theme > app/device). public/pay-theme.js applies it before paint.
- Browser-checked phone (375px) + laptop (1280px). Not covered: invoice page /i, embed card fields, theme on existing links (set at creation only).

## ShyftPay 2027 design + mobile app (Dec 2026)
- **Design:** final layer at the end of `src/app/globals.css` (`html:not(#sp27)` prefix, earlier themes kept): ShyftPay 2027 tokens for light + dark (same language as ShyftCom 2027 — canvas "ShyftPay 2027 Platform Design"), Saira + JetBrains Mono (next/font), dot-grid ground, 18 px cards, `.sp-tk` corner ticks, pill chips, gradient buttons, mono uppercase table headers. Landing page rebuilt to the canvas (hero + checkout card, COD vs ShyftPay, 4 steps, products, developers, pricing from `FEE_BPS`, CTA); public header/footer restyled. Every page picks the tokens up through the shared classes.
- **Mobile API** `src/lib/mobile.ts`, routes `/api/mobile/v1/*`: `auth/login` (password → pending token; merchant accounts with TOTP only) → `auth/mfa` (TOTP or recovery code → fresh 30-day token, pending token single-use) → `auth/logout`; `me`, `summary`, `payments` (status/q/before cursor), `payments/:id`, `disputes`, `settlements`, `payment-links` (GET + POST fixed-amount links via `createLink`). Bearer tokens are rows in `sessions` (hashed), so Security Center lists/revokes them. RBAC per route, 240 req/min per session, login + MFA throttles, audit events `auth.mobile_*`. Read-only for money: settlement requests and dispute replies stay on the web (step-up MFA). Tests: `tests/mobile.test.ts`.
- **Mobile app** `mobile/` (Expo SDK 58, TypeScript; excluded from the web tsconfig, Docker and Vercel uploads). See `mobile/README.md`. Typecheck + Android bundle (`expo export`) pass; not run on a device yet.
- Fee: `FEE_BPS = 250` (2.5 %), per the business plan. Snapshotted per payment, so payments created before the change keep their 1.5 %.

## Canvas layouts on the remaining pages (Dec 2026)
- Shared: `PageHead` (eyebrow, 30 px title), `Panel` (18 px card), round avatar `Cell`, status pills with a dot; new `KpiStrip`, `Bars`, `QueueTile` in `src/components/ref.tsx`.
- Ops: `/admin` (30-day KPI strip, daily volume, work queues, top merchants; earlier stat cards and recent activity kept), KPI strips on `/admin/kyb`, `/admin/risk` (score bars), `/admin/disputes` (ticked case cards, chat bubbles), `/admin/settlements`.
- Merchant `/dashboard`: KPI strip (today vs yesterday, under protection, net balance, disputes), protection pipeline by order stage, recent payments, "needs your attention"; recommendations, API key and overview tiles kept.
- Buyer: `/pay/[id]` (order card + protection steps, form in a card, logo), `/track/[token]` (status headline, countdown while protection runs, tracking steps, report-a-problem form, chat bubbles).
- Mobile app driven end to end in a phone-sized browser against the local backend (login + TOTP, home, payments, detail, link creation, money, account, dark). Fixed: token storage on web, gradient fill, figure wrapping. Web build deps added (react-dom, react-native-web).

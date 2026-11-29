# Operations runbook (draft — adapt to your organisation)

## Severity & first response
SEV1: money movement uncertain/incorrect, data exposure, auth bypass. SEV2: degraded payments/webhooks/email. SEV3: single-tenant issue.
1. **Stop the bleeding** — Admin → Feature flags: live capabilities are locked by default; for sandbox/partner issues pause a merchant (Risk → restriction: payment pause / settlement hold) or an institution (Banking → Institutions → status).
2. **Preserve evidence** — do not delete anything (it is append-only anyway). Export `audit_logs` for the window; run `verifyAuditChain()`.
3. **Assess** — `/api/ready`, logs (JSON, redacted), queue backlogs (Admin → Emails; Developers → webhook deliveries; Transfers “pending reconciliation”).
4. **Communicate** — merchants via support tickets/notifications; regulators/partners per contracts. Avoid tipping-off on AML cases.

## Ambiguous financial operations
Never resubmit by hand. Transfers in `pending_reconciliation`: Admin → run transfer jobs, or merchant “verify with partner”. The partner's answer is authoritative; the system resubmits at most 3 times with the same idempotency key.

## Key rotation
- `APP_ENC_KEY`: ciphertext is versioned `v1.` — add a second key + re-encryption job before rotating (not implemented: plan a maintenance window). Never rotate by simply replacing the value.
- API keys: merchants roll keys (24 h overlap). Webhook secrets rotate with 24 h dual signing.
- Database passwords: rotate the `shyftpay_app` password, update the secret, rolling restart.

## Restore
`BACKUP_PASSPHRASE=… RESTORE_ADMIN_URL=… bash scripts/restore-test.sh <file>` proves a backup. For a real restore: restore into a new database, run `npm run migrate`, point the app at it, run `verifyAuditChain()` and compare ledger totals with partner statements.

## Routine
Daily: backup + restore-test (weekly at minimum), audit-chain check, reconciliation, dependency alerts. Weekly: review open risk/KYB cases > 48 h, SLA breaches. Quarterly: access review, backup restore on production infra, rotate credentials.

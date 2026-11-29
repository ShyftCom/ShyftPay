#!/usr/bin/env bash
# Restores an encrypted backup into a TEMPORARY database and verifies business invariants, then drops it. Run regularly (the restore must be proven, not assumed).
#   RESTORE_ADMIN_URL=postgres://admin@host:5432/postgres  BACKUP_PASSPHRASE=...  bash scripts/restore-test.sh backups/shyftpay-<stamp>.dump.enc
set -euo pipefail
FILE="${1:?backup file}"; : "${RESTORE_ADMIN_URL:?}"; : "${BACKUP_PASSPHRASE:?}"; DB="restore_test_$$"; TMP="$(mktemp)"; trap 'psql "$RESTORE_ADMIN_URL" -qc "drop database if exists $DB" >/dev/null 2>&1 || true; rm -f "$TMP"' EXIT
openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -pass env:BACKUP_PASSPHRASE -in "$FILE" -out "$TMP"
psql "$RESTORE_ADMIN_URL" -qc "create database $DB"; BASE="${RESTORE_ADMIN_URL%/*}"; TARGET="$BASE/$DB"
pg_restore --no-owner --dbname "$TARGET" "$TMP"
FAIL=0; check() { local name="$1" sql="$2"; local out; out="$(psql "$TARGET" -Atqc "$sql")"; if [ "$out" = "ok" ]; then echo "PASS  $name"; else echo "FAIL  $name -> $out"; FAIL=1; fi; }
check "ledger balanced (debits = credits)" "select case when coalesce(sum(debit),0)=coalesce(sum(credit),0) then 'ok' else 'unbalanced' end from journal_lines"
check "every journal entry balanced" "select case when count(*)=0 then 'ok' else count(*)||' unbalanced entries' end from (select entry_id from journal_lines group by 1 having sum(debit)<>sum(credit)) x"
check "payments never over-refunded" "select case when count(*)=0 then 'ok' else count(*)||' over-refunded' end from payments where refunded_minor > amount_minor"
check "audit hash chain intact" "with o as (select *, lag(hash) over (order by coalesce(seq,id)) lh from audit_logs) select case when count(*)=0 then 'ok' else count(*)||' broken rows' end from o where prev_hash is distinct from coalesce(lh,'genesis') or (v>=2 and hash <> encode(sha256(convert_to(concat_ws('|', prev_hash, actor_id::text, actor_role, action, resource, resource_id, meta::text, to_char(created_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US')),'UTF8')),'hex'))"
check "schema migration recorded" "select case when count(*)>0 then 'ok' else 'missing' end from schema_migrations"
check "invoice numbers unique per merchant" "select case when count(*)=0 then 'ok' else 'duplicates' end from (select org_id, number from invoices where number is not null group by 1,2 having count(*)>1) x"
echo "restored tables: $(psql "$TARGET" -Atqc "select count(*) from information_schema.tables where table_schema='public'")"
[ "$FAIL" = 0 ] && echo "RESTORE VERIFIED" || { echo "RESTORE CHECKS FAILED"; exit 1; }

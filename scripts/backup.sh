#!/usr/bin/env bash
# Encrypted logical backup: pg_dump (custom format) -> AES-256 (PBKDF2) -> SHA-256 manifest. Run from cron/CI with least-privilege credentials.
#   DATABASE_URL=...  BACKUP_PASSPHRASE=...  [BACKUP_DIR=./backups] [UPLOAD_DIR=...] [RETENTION_DAYS=30]  bash scripts/backup.sh
# The master encryption key (APP_ENC_KEY) is NOT part of the backup: keep it in your KMS/HSM, otherwise encrypted columns and files cannot be read after restore.
set -euo pipefail
: "${DATABASE_URL:?}"; : "${BACKUP_PASSPHRASE:?}"; OUT="${BACKUP_DIR:-./backups}"; STAMP="$(date -u +%Y%m%dT%H%M%SZ)"; mkdir -p "$OUT"; umask 077
F="$OUT/shyftpay-$STAMP.dump.enc"
pg_dump --format=custom --no-owner --no-privileges "$DATABASE_URL" | openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -salt -pass env:BACKUP_PASSPHRASE -out "$F"
if [ -n "${UPLOAD_DIR:-}" ] && [ -d "$UPLOAD_DIR" ]; then tar -C "$UPLOAD_DIR" -czf "$OUT/uploads-$STAMP.tgz" . ; fi   # files are already envelope-encrypted individually
( cd "$OUT" && shasum -a 256 shyftpay-$STAMP.dump.enc $( [ -f uploads-$STAMP.tgz ] && echo uploads-$STAMP.tgz ) > "manifest-$STAMP.sha256" )
find "$OUT" -type f -mtime +"${RETENTION_DAYS:-30}" -delete
echo "backup written: $F"

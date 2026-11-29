-- Least-privilege database roles. Run as the schema owner AFTER each migration (it is idempotent).
--   sed -e 's/__SCHEMA__/public/g' -e "s/__APP_PASSWORD__/$APP_DB_PASSWORD/g" scripts/db-roles.sql | psql "$OWNER_DATABASE_URL"
-- The application connects as shyftpay_app: it can read/write business tables but can never rewrite history.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'shyftpay_app') then create role shyftpay_app login password '__APP_PASSWORD__' nosuperuser nocreatedb nocreaterole; end if;
end $$;
grant usage on schema __SCHEMA__ to shyftpay_app;
revoke create on schema __SCHEMA__ from shyftpay_app;
grant select, insert, update, delete on all tables in schema __SCHEMA__ to shyftpay_app;
grant usage, select on all sequences in schema __SCHEMA__ to shyftpay_app;
revoke truncate on all tables in schema __SCHEMA__ from shyftpay_app;
-- append-only evidence: no UPDATE / DELETE even if an application bug or injection tried (triggers already refuse; this is defence in depth)
revoke update, delete on __SCHEMA__.audit_logs, __SCHEMA__.journal_entries, __SCHEMA__.journal_lines, __SCHEMA__.risk_events, __SCHEMA__.risk_feedback, __SCHEMA__.consent_records, __SCHEMA__.ticket_messages, __SCHEMA__.ticket_events, __SCHEMA__.kyb_events from shyftpay_app;
revoke delete on __SCHEMA__.ticket_attachments, __SCHEMA__.kyb_documents, __SCHEMA__.credit_notes, __SCHEMA__.refunds, __SCHEMA__.ledger_accounts from shyftpay_app;
alter default privileges in schema __SCHEMA__ grant select, insert, update, delete on tables to shyftpay_app;
alter default privileges in schema __SCHEMA__ grant usage, select on sequences to shyftpay_app;

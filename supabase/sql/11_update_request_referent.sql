-- =============================================================================
-- Italian Rainforest — 11 · database_update_requests: the referent
-- Form "Aggiorna il database / Update the database" → POST /api/suggest
--
-- Adds the referent's first name, last name and phone (the email column already exists).
-- All four are mandatory in the form and on the server (src/lib/leads.ts); the columns are
-- nullable only for the rows stored before this migration. Additive and non-destructive:
-- no existing value is changed. Run once in Supabase → SQL Editor (project qwdajoztlpisrzieziup)
-- BEFORE deploying the site version that sends these fields (otherwise the form answers 503).
-- RLS unchanged (on, no policy, service_role only).
-- =============================================================================
begin;

alter table public.database_update_requests
  add column if not exists first_name text,
  add column if not exists last_name text,
  add column if not exists phone text;

alter table public.database_update_requests
  add constraint database_update_requests_first_name_check check (first_name is null or length(btrim(first_name)) between 1 and 100),
  add constraint database_update_requests_last_name_check check (last_name is null or length(btrim(last_name)) between 1 and 100),
  add constraint database_update_requests_phone_check check (phone is null or (length(btrim(phone)) between 6 and 30 and phone ~ '^\+?[0-9 ().\/-]+$'));

commit;

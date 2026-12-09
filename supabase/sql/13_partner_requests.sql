-- =============================================================================
-- Italian Rainforest — 13 · partner_requests
-- Form "Diventa partner / Become a partner" (IT and EN, same form) → POST /api/partner
--
-- Run in Supabase → SQL Editor (project qwdajoztlpisrzieziup), BEFORE deploying the site
-- version with the form (otherwise the form answers 503). Touches public.partner_requests
-- only: no other table, function, scheduler or integration.
--
-- One transaction (BEGIN … COMMIT): any error rolls EVERYTHING back, the database stays as it was.
-- Section 0 handles the table that may already exist:
--   · absent                 → created below;
--   · PRELIMINARY structure  (id uuid, columns reference_name / reference_surname / language /
--                             privacy_accepted / airtable_sync_status, no airtable_next_attempt_at,
--                             and the preliminary constraints partner_requests_language_check /
--                             _request_type_check / _privacy_accepted_check / _airtable_sync_status_check)
--                            → exclusive lock, re-checked EMPTY (stops on even one row),
--                              DROP TABLE … RESTRICT (no CASCADE: any external dependency stops it),
--                              then recreated below with the definitive structure;
--   · DEFINITIVE structure   (exactly the 34 columns below, id bigint identity) → left untouched,
--                            never dropped: running the script again is a no-op for the table and
--                            only re-applies the same privileges;
--   · anything else          → the script stops, nothing is changed.
--
-- Every request is stored BEFORE any integration runs and is kept whatever happens to the
-- integrations (Airtable down, SMTP down, kill switch on). No automatic deletion: the
-- retention period is set by the privacy notice (draft awaiting legal validation);
-- erasure requests are handled by hand. Written only by the site server (service_role).
--
-- Airtable (IRF - USERS REQUESTS, TYPE OF REQUEST = REQUEST SOURCE = BECOME A PARTNER),
-- through the existing reconciliation (Supabase Cron 09 + lease lock 12):
--   PENDING  to be synced (also when held by the kill switch / Preview allowlist / cutoff)
--   SYNCED   record created or updated (key "SUPABASE ID" = partner_requests:<id>)
--   ERROR    refused or failed: retried at airtable_next_attempt_at (5, 20, 80 min … 24 h, max 10)
--   SKIPPED  never synced (QA test records test-irf-qa+…@example.com)
--
-- Internal notification (Brevo SMTP → INTERNAL_NOTIFICATION_EMAIL, subject
-- "ITALIAN RAINFOREST – BECOME A PARTNER"), at most once per request:
--   PENDING    not attempted yet
--   CLAIMED    taken by one server instance (conditional update) just before SMTP is called:
--              a retry, a second instance or a repeated submission can never send it again
--   SENT       accepted by SMTP (notification_message_id)
--   RETRY      certainly not sent (connection refused, SMTP 4xx / 5xx before the message was
--              accepted): retried by the reconciliation at notification_next_attempt_at
--   AMBIGUOUS  no answer after the message was handed over, or CLAIMED left by a crashed
--              instance: SMTP may have delivered it — never resent automatically
--   SKIPPED    not to be sent (notifications switched off, Preview address not allowlisted,
--              QA test record); the request itself stays stored and synced
-- =============================================================================
begin;

-- Do not wait forever behind another session holding the table: fail (and roll back) instead.
set local lock_timeout = '10s';

-- ---------------------------------------------------------------------------
-- 0. Existing table: keep the definitive one, replace the empty preliminary one, stop otherwise.
-- ---------------------------------------------------------------------------
do $$
declare
  definitive_columns constant text[] := array[
    'id', 'created_at', 'request_id', 'source', 'request_type',
    'first_name', 'last_name', 'email', 'phone', 'organization_name', 'website', 'role', 'message',
    'locale', 'page_path', 'page_section', 'cta', 'utm',
    'privacy_consent', 'consent_at', 'privacy_policy_version',
    'airtable_record_id', 'airtable_sync_status', 'airtable_synced_at', 'airtable_sync_error',
    'airtable_sync_attempts', 'airtable_next_attempt_at',
    'notification_status', 'notification_attempts', 'notification_next_attempt_at',
    'notification_claimed_at', 'notification_sent_at', 'notification_message_id', 'notification_error'];
  preliminary_constraints constant text[] := array[
    'partner_requests_language_check', 'partner_requests_request_type_check',
    'partner_requests_privacy_accepted_check', 'partner_requests_airtable_sync_status_check'];
  preliminary_columns constant text[] := array[
    'reference_name', 'reference_surname', 'language', 'privacy_accepted', 'airtable_sync_status'];
  tbl regclass := to_regclass('public.partner_requests');
  id_type text;
  id_identity "char";
  column_names text[];
  found_constraints int;
  external_refs int;
begin
  if tbl is null then
    raise notice 'partner_requests: absent, it will be created';
    return;
  end if;

  -- Exclusive lock FIRST: from here on no other session can read, write or alter the table
  -- until COMMIT / ROLLBACK, so the checks below cannot be invalidated.
  lock table public.partner_requests in access exclusive mode;

  select format_type(a.atttypid, a.atttypmod), a.attidentity into id_type, id_identity
    from pg_attribute a where a.attrelid = tbl and a.attname = 'id' and not a.attisdropped;
  select array_agg(a.attname::text order by a.attname) into column_names
    from pg_attribute a where a.attrelid = tbl and a.attnum > 0 and not a.attisdropped;

  -- Definitive structure already in place: never dropped.
  -- (with or without the "environment" column added by 14_partner_requests_environment.sql)
  if id_type = 'bigint' and id_identity = 'a'
     and (column_names = (select array_agg(c order by c) from unnest(definitive_columns) c)
          or column_names = (select array_agg(c order by c) from unnest(definitive_columns || 'environment'::text) c)) then
    raise notice 'partner_requests: definitive structure already in place, left untouched';
    return;
  end if;

  -- Only the known preliminary structure may be replaced.
  select count(*) into found_constraints from pg_constraint
   where conrelid = tbl and conname = any (preliminary_constraints);
  if id_type is distinct from 'uuid' or found_constraints <> cardinality(preliminary_constraints)
     or not (column_names @> preliminary_columns)
     or 'airtable_next_attempt_at' = any (column_names) or 'notification_status' = any (column_names) then
    raise exception 'partner_requests: unrecognised structure (id %, % of % preliminary constraints) — stopped, nothing changed',
      coalesce(id_type, 'missing'), found_constraints, cardinality(preliminary_constraints);
  end if;

  -- Re-check emptiness under the lock: even one row stops the migration.
  if exists (select 1 from public.partner_requests) then
    raise exception 'partner_requests (preliminary) is NOT empty — stopped, nothing changed';
  end if;

  -- References that pg_depend does not track (function bodies, scheduled jobs): stop if any.
  select count(*) into external_refs from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname not in ('pg_catalog', 'information_schema') and p.prosrc ilike '%partner_requests%';
  if external_refs > 0 then
    raise exception 'partner_requests is referenced by % function(s) — stopped, nothing changed', external_refs;
  end if;
  if to_regclass('cron.job') is not null then
    execute 'select count(*) from cron.job where command ilike ''%partner_requests%''' into external_refs;
    if external_refs > 0 then
      raise exception 'partner_requests is referenced by % scheduled job(s) — stopped, nothing changed', external_refs;
    end if;
  end if;

  -- RESTRICT (the default, written out): views, foreign keys or other objects depending on the
  -- table make this fail, and the whole transaction is rolled back.
  drop table public.partner_requests restrict;
  raise notice 'partner_requests: empty preliminary structure dropped, the definitive one is created below';
end $$;

-- ---------------------------------------------------------------------------
-- 1. Definitive structure (created only if absent — after section 0 it is absent or definitive).
-- ---------------------------------------------------------------------------
create table if not exists public.partner_requests (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  -- idempotency key generated by the browser for each submission (retries do not duplicate)
  request_id uuid not null,
  source text not null default 'ITALIAN RAINFOREST WEBSITE',
  request_type text not null default 'BECOME A PARTNER',
  -- the applicant (mandatory: first name, last name, email, organisation, message)
  first_name text not null,
  last_name text not null,
  email text not null,
  phone text,                       -- optional, synced to Airtable PHONE NUMBER only if given
  organization_name text not null,
  website text,                     -- optional
  role text,                        -- optional
  message text not null,
  -- provenance: real page language (it / en → Airtable LANGUAGE IT / EN), page, section, CTA, UTM
  locale text not null,
  page_path text not null,
  page_section text not null,
  cta text not null,
  utm jsonb,
  -- privacy acknowledgement (mandatory). No newsletter consent: the form does not collect it.
  privacy_consent boolean not null,
  consent_at timestamptz not null default now(),
  privacy_policy_version text not null,
  -- Airtable sync (same columns and statuses as 07)
  airtable_record_id text,
  airtable_sync_status text not null default 'PENDING',
  airtable_synced_at timestamptz,
  airtable_sync_error text,
  airtable_sync_attempts integer not null default 0,
  airtable_next_attempt_at timestamptz,
  -- internal notification (same at-most-once model as 10)
  notification_status text not null default 'PENDING',
  notification_attempts integer not null default 0,
  notification_next_attempt_at timestamptz,
  notification_claimed_at timestamptz,
  notification_sent_at timestamptz,
  notification_message_id text,
  notification_error text,

  constraint partner_requests_request_id_key unique (request_id),
  constraint partner_requests_airtable_record_id_key unique (airtable_record_id),
  constraint partner_requests_source_check check (source = 'ITALIAN RAINFOREST WEBSITE'),
  constraint partner_requests_request_type_check check (request_type = 'BECOME A PARTNER'),
  constraint partner_requests_first_name_check check (length(btrim(first_name)) between 1 and 100),
  constraint partner_requests_last_name_check check (length(btrim(last_name)) between 1 and 100),
  constraint partner_requests_email_check check (length(email) between 3 and 200 and position('@' in email) > 1),
  constraint partner_requests_phone_check check (phone is null or (length(btrim(phone)) between 6 and 30 and phone ~ '^\+?[0-9 ().\/-]+$')),
  constraint partner_requests_organization_check check (length(btrim(organization_name)) between 1 and 200),
  constraint partner_requests_website_check check (website is null or length(website) <= 300),
  constraint partner_requests_role_check check (role is null or length(btrim(role)) between 1 and 120),
  constraint partner_requests_message_check check (length(btrim(message)) between 10 and 3000),
  constraint partner_requests_locale_check check (locale in ('it', 'en')),
  constraint partner_requests_origin_check check (length(page_path) <= 200 and length(page_section) <= 60 and length(cta) <= 60),
  constraint partner_requests_privacy_consent_check check (privacy_consent = true),
  constraint partner_requests_airtable_sync_status_check check (airtable_sync_status in ('PENDING', 'SYNCED', 'ERROR', 'SKIPPED')),
  constraint partner_requests_airtable_sync_attempts_check check (airtable_sync_attempts >= 0),
  constraint partner_requests_notification_status_check check (notification_status in ('PENDING', 'CLAIMED', 'SENT', 'RETRY', 'AMBIGUOUS', 'SKIPPED')),
  constraint partner_requests_notification_attempts_check check (notification_attempts >= 0),
  constraint partner_requests_notification_sent_check check (notification_status <> 'SENT' or notification_sent_at is not null)
);

create index if not exists partner_requests_created_idx on public.partner_requests (created_at);
create index if not exists partner_requests_airtable_queue_idx on public.partner_requests (airtable_sync_status, airtable_next_attempt_at);
create index if not exists partner_requests_notification_queue_idx on public.partner_requests (notification_status, notification_next_attempt_at);

-- Security: RLS on, no policy; only the server role may read and write. No DELETE grant:
-- the site never deletes a request (rollback keeps every row). Every privilege is revoked
-- first (also the ones Supabase's default privileges give to new tables), then only
-- SELECT / INSERT / UPDATE are granted back to service_role.
alter table public.partner_requests enable row level security;

REVOKE ALL ON TABLE public.partner_requests
FROM PUBLIC, anon, authenticated, service_role;

GRANT SELECT, INSERT, UPDATE
ON TABLE public.partner_requests
TO service_role;

-- Identity sequence of "id": nobody needs a privilege on it. PostgreSQL draws the value of
-- a GENERATED ALWAYS identity column for the INSERT without checking sequence privileges,
-- so service_role inserts work without USAGE. The privileges Supabase's default
-- privileges give to new sequences (anon / authenticated included) are revoked.
do $$
declare
  seq text := pg_get_serial_sequence('public.partner_requests', 'id');
begin
  if seq is null then
    raise exception 'partner_requests.id has no identity sequence';
  end if;
  execute format('revoke all on sequence %s from public, anon, authenticated, service_role', seq);
end $$;

commit;

-- =============================================================================
-- Security checks, after running the script (read-only, except 6, which is rolled back).
-- Remove the leading "-- " and run them one by one.
-- =============================================================================
-- 1. RLS on, no policy — expected: rls = true, policies = 0
-- select c.relrowsecurity as rls,
--        (select count(*) from pg_policies p where p.schemaname = 'public' and p.tablename = 'partner_requests') as policies
--   from pg_class c where c.oid = 'public.partner_requests'::regclass;
--
-- 2. Table privileges — expected: ONE row, grantee = service_role, privileges = INSERT, SELECT, UPDATE
--    (owner "postgres" is not listed: it is the owner, not a grantee). No PUBLIC / anon / authenticated.
-- select coalesce(r.rolname, 'PUBLIC') as grantee, string_agg(a.privilege_type, ', ' order by a.privilege_type) as privileges
--   from pg_class c cross join lateral aclexplode(c.relacl) a left join pg_roles r on r.oid = a.grantee
--  where c.oid = 'public.partner_requests'::regclass and a.grantee <> c.relowner
--  group by 1 order by 1;
--
-- 3. Identity sequence privileges — expected: NO rows
-- select coalesce(r.rolname, 'PUBLIC') as grantee, string_agg(a.privilege_type, ', ' order by a.privilege_type) as privileges
--   from pg_class s cross join lateral aclexplode(s.relacl) a left join pg_roles r on r.oid = a.grantee
--  where s.oid = pg_get_serial_sequence('public.partner_requests', 'id')::regclass and a.grantee <> s.relowner
--  group by 1 order by 1;
--
-- 4. Same result through the privilege functions — expected: service_role sel / ins / upd = true,
--    del = false, seq_usage = false;
--    anon and authenticated false everywhere
-- select r as role,
--        has_table_privilege(r, 'public.partner_requests', 'SELECT') as sel,
--        has_table_privilege(r, 'public.partner_requests', 'INSERT') as ins,
--        has_table_privilege(r, 'public.partner_requests', 'UPDATE') as upd,
--        has_table_privilege(r, 'public.partner_requests', 'DELETE') as del,
--        has_sequence_privilege(r, pg_get_serial_sequence('public.partner_requests', 'id'), 'USAGE') as seq_usage
--   from unnest(array['anon', 'authenticated', 'service_role']) r;
--
-- 5. Empty table — expected: 0
-- select count(*) from public.partner_requests;
--
-- 6. (optional) service_role can insert without sequence privileges — synthetic QA data,
--    ROLLED BACK: nothing stays in the table. Expected: one id returned, then count = 0 again.
-- begin;
-- set local role service_role;
-- insert into public.partner_requests (request_id, first_name, last_name, email, organization_name, message,
--   locale, page_path, page_section, cta, privacy_consent, privacy_policy_version)
-- values (gen_random_uuid(), 'Test', 'QA', 'test-irf-qa+sql@example.com', 'QA Test Org', 'Synthetic SQL check, rolled back.',
--   'en', '/en', 'partners', 'become-partner', true, 'draft-2026-11')
-- returning id;
-- rollback;

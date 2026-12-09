-- =============================================================================
-- Italian Rainforest — 14 · partner_requests.environment (Preview / Production separation)
--
-- PREPARED, NOT YET APPROVED FOR EXECUTION. Run it only with the owner's explicit authorisation,
-- in Supabase → SQL Editor (project qwdajoztlpisrzieziup), BEFORE deploying the site version that
-- writes and filters `environment` (src/lib/supabase/environment.ts). Order and side effects:
--   1. run this script;
--   2. deploy the new site version (Preview) right after.
--   Between 1 and 2 the deployed version (93d8b63) does not write `environment`: its partner
--   submissions are refused by the "required" check (the form answers 503, nothing half-stored).
--   No other table, function, scheduler or integration is touched.
--
-- Why: Preview and Production share this Supabase project. Without an owner column, the
-- reconciliation of one environment could claim, sync or notify a partner request submitted on
-- the other (e.g. a Production RETRY row whose address is in the Preview test allowlist).
--
-- What it adds, non-destructively (no row is changed, nothing is dropped):
--   · environment text — 'production' | 'preview' | 'development', set ONLY by the site server
--     from VERCEL_ENV at insert time (the browser never sends it: /api/partner rejects unknown
--     keys, zod .strict());
--   · partner_requests_environment_check     allowed values (NULL allowed, see below);
--   · partner_requests_environment_required  NOT NULL for every NEW row, NOT VALID: existing rows
--     are not validated and keep NULL — rows of uncertain origin are NEVER attributed
--     automatically. Every query of the site filters `environment = <its own>`, so a NULL row is
--     never claimed, synced, retried or notified by any environment. The owner may classify one
--     by hand (UPDATE … SET environment = '…'); while it is NULL, any other UPDATE of that row
--     fails on this check, which keeps it frozen;
--   · trigger partner_requests_environment_immutable — once set, the value can never change;
--   · two queue indexes led by environment (reconciliation queries).
-- RLS, privileges (service_role SELECT / INSERT / UPDATE only, no DELETE), the identity sequence,
-- the unique request_id (idempotency) and every constraint of 13 are unchanged and re-checked.
--
-- One transaction: any error (also in the final checks) rolls EVERYTHING back. Re-running the
-- script after a successful run changes nothing (every step is "if not exists" / checked).
-- Rollback: section "ROLLBACK" at the end (only together with a site version that does not use
-- the column).
-- =============================================================================
begin;

set local lock_timeout = '10s';

-- ---------------------------------------------------------------------------
-- 0. Preconditions (read-only): migration 13 applied, definitive structure.
-- ---------------------------------------------------------------------------
do $$
declare
  tbl regclass := to_regclass('public.partner_requests');
  id_type text;
  id_identity "char";
begin
  if tbl is null then
    raise exception 'partner_requests is absent: run 13_partner_requests.sql first — stopped, nothing changed';
  end if;
  select format_type(a.atttypid, a.atttypmod), a.attidentity into id_type, id_identity
    from pg_attribute a where a.attrelid = tbl and a.attname = 'id' and not a.attisdropped;
  if id_type is distinct from 'bigint' or id_identity is distinct from 'a'
     or not exists (select 1 from pg_attribute where attrelid = tbl and attname = 'notification_status' and not attisdropped)
     or not exists (select 1 from pg_constraint where conrelid = tbl and conname = 'partner_requests_request_id_key') then
    raise exception 'partner_requests: not the definitive structure of 13 — stopped, nothing changed';
  end if;
  -- An "environment" column created by someone else (other type) is not adopted silently.
  if exists (select 1 from pg_attribute where attrelid = tbl and attname = 'environment' and not attisdropped
             and format_type(atttypid, atttypmod) <> 'text') then
    raise exception 'partner_requests.environment exists with another type — stopped, nothing changed';
  end if;
end $$;

-- Writes wait (or the script fails after 10 s) while the column, checks and trigger are added;
-- reads keep working. Released at COMMIT / ROLLBACK.
lock table public.partner_requests in share row exclusive mode;

-- Rows that exist now: reported, never attributed to an environment.
do $$
declare n bigint;
begin
  select count(*) into n from public.partner_requests;
  raise notice 'partner_requests: % existing row(s) — environment left NULL (uncertain origin, never processed automatically)', n;
end $$;

-- ---------------------------------------------------------------------------
-- 1. Column (no default: the value comes only from the site server).
-- ---------------------------------------------------------------------------
alter table public.partner_requests add column if not exists environment text;

comment on column public.partner_requests.environment is
  'Deployment that stored the request (production | preview | development), set by the site server from VERCEL_ENV; never sent by the browser; immutable once set; NULL = uncertain origin (before migration 14), never processed automatically.';

-- ---------------------------------------------------------------------------
-- 2. Constraints.
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.partner_requests'::regclass
                 and conname = 'partner_requests_environment_check') then
    alter table public.partner_requests add constraint partner_requests_environment_check
      check (environment is null or environment in ('production', 'preview', 'development'));
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.partner_requests'::regclass
                 and conname = 'partner_requests_environment_required') then
    -- NOT VALID: checked for every inserted / updated row from now on, existing rows not validated.
    alter table public.partner_requests add constraint partner_requests_environment_required
      check (environment is not null) not valid;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 3. Immutability: a set environment never changes (NULL → value allowed: manual classification).
-- ---------------------------------------------------------------------------
create or replace function public.partner_requests_environment_immutable()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if old.environment is not null and new.environment is distinct from old.environment then
    raise exception 'partner_requests.environment is immutable (row %)', old.id
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

revoke all on function public.partner_requests_environment_immutable() from public, anon, authenticated, service_role;

drop trigger if exists partner_requests_environment_immutable on public.partner_requests;
create trigger partner_requests_environment_immutable
  before update of environment on public.partner_requests
  for each row execute function public.partner_requests_environment_immutable();

-- ---------------------------------------------------------------------------
-- 4. Queue indexes for the environment-scoped reconciliation.
-- ---------------------------------------------------------------------------
create index if not exists partner_requests_env_airtable_queue_idx
  on public.partner_requests (environment, airtable_sync_status, created_at);
create index if not exists partner_requests_env_notification_queue_idx
  on public.partner_requests (environment, notification_status, created_at);

-- ---------------------------------------------------------------------------
-- 5. Final checks: any failure rolls the whole script back.
-- ---------------------------------------------------------------------------
do $$
declare
  tbl constant regclass := 'public.partner_requests'::regclass;
  grants text;
begin
  if not (select relrowsecurity from pg_class where oid = tbl) then
    raise exception 'check failed: RLS is not enabled';
  end if;
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'partner_requests') then
    raise exception 'check failed: partner_requests has a policy';
  end if;
  select string_agg(g, ',' order by g) into grants
    from (select coalesce(r.rolname, 'PUBLIC') || ':' || a.privilege_type as g
            from pg_class c cross join lateral aclexplode(c.relacl) a left join pg_roles r on r.oid = a.grantee
           where c.oid = tbl and a.grantee <> c.relowner) x;
  if grants is distinct from 'service_role:INSERT,service_role:SELECT,service_role:UPDATE' then
    raise exception 'check failed: unexpected table privileges (%)', coalesce(grants, 'none');
  end if;
  if (select count(*) from pg_constraint where conrelid = tbl
      and conname in ('partner_requests_environment_check', 'partner_requests_environment_required',
                      'partner_requests_request_id_key')) <> 3 then
    raise exception 'check failed: environment / idempotency constraints missing';
  end if;
  if not exists (select 1 from pg_trigger where tgrelid = tbl and tgname = 'partner_requests_environment_immutable' and not tgisinternal) then
    raise exception 'check failed: immutability trigger missing';
  end if;
  if exists (select 1 from public.partner_requests where environment is not null
             and environment not in ('production', 'preview', 'development')) then
    raise exception 'check failed: unexpected environment value';
  end if;
end $$;

commit;

-- =============================================================================
-- VERIFICATION after COMMIT (read-only except 5 and 6, which are rolled back). Remove "-- " and run one by one.
-- =============================================================================
-- 1. Column and constraints — expected: environment text nullable; _check validated = true,
--    _required validated = false (NOT VALID, existing rows untouched)
-- select column_name, data_type, is_nullable from information_schema.columns
--  where table_schema = 'public' and table_name = 'partner_requests' and column_name = 'environment';
-- select conname, convalidated from pg_constraint
--  where conrelid = 'public.partner_requests'::regclass and conname like 'partner_requests_environment%';
--
-- 2. Rows by environment — expected now: only "NULL" for rows stored before 14 (0 on 2026-12-08)
-- select coalesce(environment, 'NULL') as environment, count(*) from public.partner_requests group by 1;
--
-- 3. RLS / policies / privileges unchanged — the checks 1–4 at the end of 13_partner_requests.sql.
--
-- 4. Trigger function not executable by API roles — expected: false, false, false
-- select has_function_privilege('anon', 'public.partner_requests_environment_immutable()', 'execute'),
--        has_function_privilege('authenticated', 'public.partner_requests_environment_immutable()', 'execute'),
--        has_function_privilege('service_role', 'public.partner_requests_environment_immutable()', 'execute');
--
-- 5. A row without environment is refused — expected: ERROR 23514 partner_requests_environment_required
-- begin;
-- insert into public.partner_requests (request_id, first_name, last_name, email, organization_name, message,
--   locale, page_path, page_section, cta, privacy_consent, privacy_policy_version)
-- values (gen_random_uuid(), 'Test', 'Migration14', 'test-irf-qa+m14@example.com', 'QA', 'Migration 14 check',
--   'it', '/it', 'partners', 'become_partner', true, 'draft-2026-11');
-- rollback;
--
-- 6. The environment cannot change — expected: the UPDATE fails with "partner_requests.environment is immutable"
-- begin;
-- insert into public.partner_requests (request_id, first_name, last_name, email, organization_name, message,
--   locale, page_path, page_section, cta, privacy_consent, privacy_policy_version, environment)
-- values ('00000000-0000-4000-8000-000000000014', 'Test', 'Migration14', 'test-irf-qa+m14@example.com', 'QA',
--   'Migration 14 check', 'it', '/it', 'partners', 'become_partner', true, 'draft-2026-11', 'preview');
-- update public.partner_requests set environment = 'production' where request_id = '00000000-0000-4000-8000-000000000014';
-- rollback;

-- =============================================================================
-- ROLLBACK (only with the owner's authorisation, and only AFTER deploying a site version that does not
-- read or write `environment` — otherwise every partner submission answers 503). Rows are kept.
-- =============================================================================
-- begin;
-- set local lock_timeout = '10s';
-- drop trigger if exists partner_requests_environment_immutable on public.partner_requests;
-- drop function if exists public.partner_requests_environment_immutable();
-- drop index if exists public.partner_requests_env_airtable_queue_idx;
-- drop index if exists public.partner_requests_env_notification_queue_idx;
-- alter table public.partner_requests drop constraint if exists partner_requests_environment_required;
-- alter table public.partner_requests drop constraint if exists partner_requests_environment_check;
-- alter table public.partner_requests drop column if exists environment;   -- the recorded origins are lost
-- commit;

-- =============================================================================
-- Italian Rainforest — 15 · Preview / Production separation of every other form and integration
--
-- PREPARED, NOT YET APPROVED FOR EXECUTION. Run only with the owner's explicit authorisation, in
-- Supabase → SQL Editor (project qwdajoztlpisrzieziup), AFTER 14 and BEFORE deploying the site version
-- that writes and filters `environment`. Exact order, kill switch and backup: docs/environment-separation.md
-- § "Transition".
--
-- Same model as 14 (partner_requests), on:
--   download_registrations           complete / filtered database download, map files (REGISTRATION + EVENT)
--   sharing_is_caring_registrations  embed codes (REGISTRATION + EVENT)
--   database_update_requests         "Aggiorna il database"
--   signup_welcome_emails            one SIGNUP welcome per email … now per email AND environment
--   newsletter_subscribers           RAINFOREST RADAR: one row per email … now per email AND environment
-- newsletter_consent_events follows its subscriber (subscriber_id), so it needs no column of its own.
--
-- For each table:
--   · environment text — 'production' | 'preview' | 'development', set ONLY by the site server from
--     VERCEL_ENV (src/lib/supabase/environment.ts); a value sent by the browser is refused or dropped by the
--     form schema and always overwritten by the server (insertOnce in src/lib/supabase/store.ts);
--   · <table>_environment_check     allowed values (NULL allowed);
--   · <table>_environment_required  NOT NULL for every NEW / UPDATED row, NOT VALID: the rows stored before
--     15 are not validated and keep NULL. NULL = uncertain origin = QUARANTINE: no environment ever reads,
--     claims, syncs, emails or updates them (every query filters environment = <its own>, and any UPDATE of a
--     NULL row that does not classify it fails on this check). Classified only by hand by the owner;
--   · trigger <table>_environment_immutable — once set, the value never changes (shared function
--     public.irf_environment_immutable()).
--
-- Newsletter (email unique): the unique index on lower(trim(email)) becomes unique per (environment, email).
-- The same address can hold one Preview row and one Production row: a Preview subscription, double opt-in
-- or unsubscription never reads or changes the Production consent of that address, and vice versa. Same for
-- brevo_contact_id (one Brevo contact shared by both rows) and for the SIGNUP welcome register.
-- Rows stored before 15 stay unique among themselves (key coalesce(environment, 'legacy')).
--
-- integration_locks: one lease per environment (irf-reconcile-production / -preview / -development); the
-- current name irf-reconcile stays allowed (the deployed code uses it until the new version is live).
--
-- Non-destructive: no row is changed or deleted, no column dropped. Indexes / constraints are replaced only
-- AFTER their stricter-or-equal successor exists. One transaction: any error, including the final checks
-- (RLS, policies and privileges compared with a snapshot taken at the start), rolls EVERYTHING back.
-- Re-running after a successful run changes nothing. Rollback: commented section at the end.
-- =============================================================================
begin;

set local lock_timeout = '10s';

-- ---------------------------------------------------------------------------
-- 0. Preconditions (read-only) and snapshot of RLS / policies / privileges.
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['download_registrations', 'sharing_is_caring_registrations', 'database_update_requests',
                           'signup_welcome_emails', 'newsletter_subscribers', 'newsletter_consent_events',
                           'integration_locks', 'partner_requests'] loop
    if to_regclass('public.' || t) is null then
      raise exception 'public.% is absent — stopped, nothing changed', t;
    end if;
  end loop;
  -- 14 must be applied first (partner_requests.environment and its function).
  if not exists (select 1 from pg_attribute where attrelid = 'public.partner_requests'::regclass
                 and attname = 'environment' and not attisdropped) then
    raise exception 'migration 14 not applied (partner_requests.environment missing) — stopped, nothing changed';
  end if;
  -- An "environment" column of another type is never adopted silently.
  foreach t in array array['download_registrations', 'sharing_is_caring_registrations', 'database_update_requests',
                           'signup_welcome_emails', 'newsletter_subscribers'] loop
    if exists (select 1 from pg_attribute where attrelid = ('public.' || t)::regclass and attname = 'environment'
               and not attisdropped and format_type(atttypid, atttypmod) <> 'text') then
      raise exception 'public.%.environment exists with another type — stopped, nothing changed', t;
    end if;
  end loop;
end $$;

-- Writes on these tables wait (or the script fails after 10 s) until COMMIT; reads keep working.
lock table public.download_registrations, public.sharing_is_caring_registrations, public.database_update_requests,
  public.signup_welcome_emails, public.newsletter_subscribers, public.integration_locks
  in share row exclusive mode;

create temporary table irf_m15_before on commit drop as
select c.relname::text as tbl,
       c.relrowsecurity as rls,
       (select count(*) from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname) as policies,
       (select string_agg(g, ',' order by g)
          from (select coalesce(r.rolname, 'PUBLIC') || ':' || a.privilege_type as g
                  from aclexplode(c.relacl) a left join pg_roles r on r.oid = a.grantee
                 where a.grantee <> c.relowner) x) as grants
  from pg_class c
 where c.relnamespace = 'public'::regnamespace
   and c.relname in ('download_registrations', 'sharing_is_caring_registrations', 'database_update_requests',
                     'signup_welcome_emails', 'newsletter_subscribers', 'integration_locks');

-- Existing rows: reported per table, never attributed to an environment.
do $$
declare
  t text;
  n bigint;
begin
  foreach t in array array['download_registrations', 'sharing_is_caring_registrations', 'database_update_requests',
                           'signup_welcome_emails', 'newsletter_subscribers'] loop
    execute format('select count(*) from public.%I', t) into n;
    raise notice '%: % existing row(s) — environment left NULL (quarantine, never processed automatically)', t, n;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 1. Shared immutability function (security invoker, empty search_path, no API role may execute it).
-- ---------------------------------------------------------------------------
create or replace function public.irf_environment_immutable()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if old.environment is not null and new.environment is distinct from old.environment then
    raise exception '%.environment is immutable', tg_table_name using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

revoke all on function public.irf_environment_immutable() from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Column, checks, trigger and queue indexes on each table.
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
  rel regclass;
begin
  foreach t in array array['download_registrations', 'sharing_is_caring_registrations', 'database_update_requests',
                           'signup_welcome_emails', 'newsletter_subscribers'] loop
    rel := ('public.' || t)::regclass;
    execute format('alter table public.%I add column if not exists environment text', t);
    execute format('comment on column public.%I.environment is %L', t,
      'Deployment that stored the row (production | preview | development), set by the site server from VERCEL_ENV; '
      || 'never sent by the browser; immutable once set; NULL = stored before migration 15, quarantined.');
    if not exists (select 1 from pg_constraint where conrelid = rel and conname = t || '_environment_check') then
      execute format('alter table public.%I add constraint %I check (environment is null or environment in (''production'', ''preview'', ''development''))',
        t, t || '_environment_check');
    end if;
    if not exists (select 1 from pg_constraint where conrelid = rel and conname = t || '_environment_required') then
      execute format('alter table public.%I add constraint %I check (environment is not null) not valid', t, t || '_environment_required');
    end if;
    execute format('drop trigger if exists %I on public.%I', t || '_environment_immutable', t);
    execute format('create trigger %I before update of environment on public.%I for each row execute function public.irf_environment_immutable()',
      t || '_environment_immutable', t);
  end loop;
end $$;

create index if not exists download_registrations_env_queue_idx
  on public.download_registrations (environment, airtable_sync_status, brevo_sync_status, created_at);
create index if not exists sharing_is_caring_registrations_env_queue_idx
  on public.sharing_is_caring_registrations (environment, airtable_sync_status, brevo_sync_status, created_at);
create index if not exists database_update_requests_env_queue_idx
  on public.database_update_requests (environment, airtable_sync_status, brevo_sync_status, created_at);
create index if not exists signup_welcome_emails_env_retry_idx
  on public.signup_welcome_emails (environment, status, next_attempt_at);
create index if not exists newsletter_subscribers_env_status_idx
  on public.newsletter_subscribers (environment, subscription_status, brevo_sync_status);
create index if not exists newsletter_subscribers_env_airtable_idx
  on public.newsletter_subscribers (environment, airtable_sync_status);
-- The SIGNUP de-duplication looks up a known Brevo contact by email within one environment.
create index if not exists download_registrations_env_email_idx on public.download_registrations (environment, email);
create index if not exists sharing_is_caring_registrations_env_email_idx on public.sharing_is_caring_registrations (environment, email);
create index if not exists database_update_requests_env_email_idx on public.database_update_requests (environment, email);

-- ---------------------------------------------------------------------------
-- 3. Uniqueness per environment (successor first, then the old one goes; legacy rows stay unique).
-- ---------------------------------------------------------------------------
create unique index if not exists newsletter_subscribers_env_email_key
  on public.newsletter_subscribers (coalesce(environment, 'legacy'), lower(btrim(email)));
drop index if exists public.newsletter_subscribers_email_idx;

create unique index if not exists newsletter_subscribers_env_brevo_contact_key
  on public.newsletter_subscribers (coalesce(environment, 'legacy'), brevo_contact_id);
alter table public.newsletter_subscribers drop constraint if exists newsletter_subscribers_brevo_contact_id_key;

create unique index if not exists signup_welcome_emails_env_email_key
  on public.signup_welcome_emails (coalesce(environment, 'legacy'), email);
alter table public.signup_welcome_emails drop constraint if exists signup_welcome_emails_email_key;

-- ---------------------------------------------------------------------------
-- 4. One reconciliation lease per environment (the current name stays valid for the deployed code).
-- ---------------------------------------------------------------------------
alter table public.integration_locks drop constraint if exists integration_locks_name_check;
alter table public.integration_locks add constraint integration_locks_name_check
  check (name in ('irf-reconcile', 'irf-reconcile-production', 'irf-reconcile-preview', 'irf-reconcile-development'));

-- ---------------------------------------------------------------------------
-- 5. Final checks: any failure rolls the whole script back.
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
  rel regclass;
  diff text;
begin
  -- RLS, policies and privileges exactly as before.
  select string_agg(b.tbl, ', ') into diff
    from irf_m15_before b
    join pg_class c on c.relname = b.tbl and c.relnamespace = 'public'::regnamespace
   where c.relrowsecurity is distinct from b.rls
      or (select count(*) from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname) <> b.policies
      or (select string_agg(g, ',' order by g)
            from (select coalesce(r.rolname, 'PUBLIC') || ':' || a.privilege_type as g
                    from aclexplode(c.relacl) a left join pg_roles r on r.oid = a.grantee
                   where a.grantee <> c.relowner) x) is distinct from b.grants;
  if diff is not null then
    raise exception 'check failed: RLS / policies / privileges changed on %', diff;
  end if;
  if exists (select 1 from irf_m15_before where not rls) then
    raise exception 'check failed: RLS is not enabled on every table';
  end if;
  foreach t in array array['download_registrations', 'sharing_is_caring_registrations', 'database_update_requests',
                           'signup_welcome_emails', 'newsletter_subscribers'] loop
    rel := ('public.' || t)::regclass;
    if (select count(*) from pg_constraint where conrelid = rel
        and conname in (t || '_environment_check', t || '_environment_required')) <> 2 then
      raise exception 'check failed: environment constraints missing on %', t;
    end if;
    if not exists (select 1 from pg_trigger where tgrelid = rel and tgname = t || '_environment_immutable' and not tgisinternal) then
      raise exception 'check failed: immutability trigger missing on %', t;
    end if;
  end loop;
  -- Uniqueness: the per-environment successors exist and are unique; the email-only ones are gone.
  if (select count(*) from pg_index i join pg_class x on x.oid = i.indexrelid
       where i.indisunique and x.relname in ('newsletter_subscribers_env_email_key', 'newsletter_subscribers_env_brevo_contact_key',
                                              'signup_welcome_emails_env_email_key')) <> 3 then
    raise exception 'check failed: per-environment unique indexes missing';
  end if;
  if to_regclass('public.newsletter_subscribers_email_idx') is not null
     or exists (select 1 from pg_constraint where conname in ('newsletter_subscribers_brevo_contact_id_key', 'signup_welcome_emails_email_key')) then
    raise exception 'check failed: an email-only unique key is still in place';
  end if;
  if has_function_privilege('anon', 'public.irf_environment_immutable()', 'execute')
     or has_function_privilege('authenticated', 'public.irf_environment_immutable()', 'execute') then
    raise exception 'check failed: the trigger function is executable by an API role';
  end if;
end $$;

commit;

-- =============================================================================
-- VERIFICATION after COMMIT (read-only except 4, which is rolled back). Remove "-- " and run one by one.
-- =============================================================================
-- 1. Columns and constraints — expected: 5 rows "environment"; each table _check validated, _required NOT validated
-- select table_name, data_type, is_nullable from information_schema.columns
--  where table_schema = 'public' and column_name = 'environment' order by 1;
-- select conrelid::regclass, conname, convalidated from pg_constraint where conname like '%_environment_%' order by 1, 2;
--
-- 2. Quarantine — expected: every row stored before 15 has environment NULL (21 rows on 2026-12-08)
-- select 'download' t, coalesce(environment, 'NULL') e, count(*) from public.download_registrations group by 1, 2
-- union all select 'embed', coalesce(environment, 'NULL'), count(*) from public.sharing_is_caring_registrations group by 1, 2
-- union all select 'update', coalesce(environment, 'NULL'), count(*) from public.database_update_requests group by 1, 2
-- union all select 'newsletter', coalesce(environment, 'NULL'), count(*) from public.newsletter_subscribers group by 1, 2
-- union all select 'welcome', coalesce(environment, 'NULL'), count(*) from public.signup_welcome_emails group by 1, 2;
--
-- 3. Unique keys — expected: the 3 *_env_* indexes; no newsletter_subscribers_email_idx
-- select indexname, indexdef from pg_indexes where schemaname = 'public'
--  and tablename in ('newsletter_subscribers', 'signup_welcome_emails') and indexdef ilike '%unique%' order by 1;
--
-- 4. Same address in both environments, and the quarantine — expected: the 2 inserts succeed, the UPDATE fails
--    with "newsletter_subscribers_environment_required"
-- begin;
-- insert into public.newsletter_subscribers (email, locale, source_form, newsletter_consent, newsletter_consent_at,
--   newsletter_consent_version, privacy_notice_version, privacy_acknowledged, subscription_status, double_opt_in_confirmed,
--   brevo_sync_status, status_changed_at, environment)
-- select 'test-irf-qa+m15@example.com', 'it', 'NEWSLETTER_SIGNUP', true, now(), 'draft-2026-11', 'draft-2026-11', true,
--   'PENDING', false, 'PENDING', now(), e from unnest(array['preview', 'production']) e;
-- update public.newsletter_subscribers set brevo_sync_status = 'SKIPPED' where environment is null;
-- rollback;
--
-- 5. RLS / privileges — the checks at the end of 13_partner_requests.sql, for each table (unchanged by 15).

-- =============================================================================
-- ROLLBACK (owner authorisation only; FIRST deploy a site version that does not use `environment`, otherwise
-- every form answers 503). No row is deleted. If both environments already hold a row for the same address,
-- step R2 fails (the email-only unique index cannot be rebuilt): decide by hand which row to keep first.
-- =============================================================================
-- begin;
-- set local lock_timeout = '10s';
-- -- R1. Lock names: the old check, NOT VALID (lease rows of the new names are kept, never deleted).
-- alter table public.integration_locks drop constraint if exists integration_locks_name_check;
-- alter table public.integration_locks add constraint integration_locks_name_check check (name in ('irf-reconcile')) not valid;
-- -- R2. Email-only uniqueness back, then the per-environment indexes go.
-- create unique index if not exists newsletter_subscribers_email_idx on public.newsletter_subscribers (lower(btrim(email)));
-- alter table public.newsletter_subscribers add constraint newsletter_subscribers_brevo_contact_id_key unique (brevo_contact_id);
-- alter table public.signup_welcome_emails add constraint signup_welcome_emails_email_key unique (email);
-- drop index if exists public.newsletter_subscribers_env_email_key;
-- drop index if exists public.newsletter_subscribers_env_brevo_contact_key;
-- drop index if exists public.signup_welcome_emails_env_email_key;
-- -- R3. Triggers, function, indexes, constraints, columns (the recorded origins are lost).
-- do $$ declare t text; begin
--   foreach t in array array['download_registrations', 'sharing_is_caring_registrations', 'database_update_requests',
--                            'signup_welcome_emails', 'newsletter_subscribers'] loop
--     execute format('drop trigger if exists %I on public.%I', t || '_environment_immutable', t);
--     execute format('alter table public.%I drop constraint if exists %I', t, t || '_environment_required');
--     execute format('alter table public.%I drop constraint if exists %I', t, t || '_environment_check');
--   end loop; end $$;
-- drop function if exists public.irf_environment_immutable();
-- drop index if exists public.download_registrations_env_queue_idx, public.sharing_is_caring_registrations_env_queue_idx,
--   public.database_update_requests_env_queue_idx, public.signup_welcome_emails_env_retry_idx,
--   public.newsletter_subscribers_env_status_idx, public.newsletter_subscribers_env_airtable_idx,
--   public.download_registrations_env_email_idx, public.sharing_is_caring_registrations_env_email_idx,
--   public.database_update_requests_env_email_idx;
-- alter table public.download_registrations drop column if exists environment;
-- alter table public.sharing_is_caring_registrations drop column if exists environment;
-- alter table public.database_update_requests drop column if exists environment;
-- alter table public.signup_welcome_emails drop column if exists environment;
-- alter table public.newsletter_subscribers drop column if exists environment;
-- commit;

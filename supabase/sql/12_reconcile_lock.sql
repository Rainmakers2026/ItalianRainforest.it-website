-- 12 · Lease lock of the CRM reconciliation (additive). One row per job: a run takes the lease
-- (locked_until in the future) with a conditional update, or by inserting the row the first
-- time; a concurrent run finds the lease taken and stops before any Brevo / Airtable call.
-- The lease expires by itself (5 minutes), so a crashed run never blocks the next ones.
-- RLS on, no policy: only service_role. Idempotent: safe to run again.

begin;

create table if not exists public.integration_locks (
  name text primary key,
  locked_until timestamptz not null default now(),
  holder text,
  updated_at timestamptz not null default now(),
  constraint integration_locks_name_check check (name in ('irf-reconcile'))
);

alter table public.integration_locks enable row level security;
revoke all on table public.integration_locks from anon, authenticated;
grant select, insert, update on table public.integration_locks to service_role;

commit;

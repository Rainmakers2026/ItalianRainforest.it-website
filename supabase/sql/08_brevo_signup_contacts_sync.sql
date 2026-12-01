-- 08 · Supabase → Brevo "LISTA SIGNUP CONTACTS ITALIAN RAINFOREST" (additive, non-destructive).
-- Requires 07. Sync state of the SIGNUP list on the three sign-up / request tables
-- (src/lib/supabase/signup-contacts-sync.ts). Later EVENT rows are analytics: SKIPPED.
-- The QA test records of the earlier collaudo (test-irf-qa+…@example.com) are never sent.
-- Idempotent: safe to run again.

begin;

alter table public.download_registrations
  add column if not exists brevo_contact_id text,
  add column if not exists brevo_sync_status text not null default 'PENDING',
  add column if not exists brevo_synced_at timestamptz,
  add column if not exists brevo_sync_error text,
  add column if not exists brevo_sync_attempts integer not null default 0,
  add column if not exists brevo_next_attempt_at timestamptz;
alter table public.download_registrations drop constraint if exists download_registrations_brevo_sync_status_check;
alter table public.download_registrations
  add constraint download_registrations_brevo_sync_status_check check (brevo_sync_status in ('PENDING', 'SYNCED', 'ERROR', 'SKIPPED'));

alter table public.sharing_is_caring_registrations
  add column if not exists brevo_contact_id text,
  add column if not exists brevo_sync_status text not null default 'PENDING',
  add column if not exists brevo_synced_at timestamptz,
  add column if not exists brevo_sync_error text,
  add column if not exists brevo_sync_attempts integer not null default 0,
  add column if not exists brevo_next_attempt_at timestamptz;
alter table public.sharing_is_caring_registrations drop constraint if exists sharing_is_caring_registrations_brevo_sync_status_check;
alter table public.sharing_is_caring_registrations
  add constraint sharing_is_caring_registrations_brevo_sync_status_check check (brevo_sync_status in ('PENDING', 'SYNCED', 'ERROR', 'SKIPPED'));

alter table public.database_update_requests
  add column if not exists brevo_contact_id text,
  add column if not exists brevo_sync_status text not null default 'PENDING',
  add column if not exists brevo_synced_at timestamptz,
  add column if not exists brevo_sync_error text,
  add column if not exists brevo_sync_attempts integer not null default 0,
  add column if not exists brevo_next_attempt_at timestamptz;
alter table public.database_update_requests drop constraint if exists database_update_requests_brevo_sync_status_check;
alter table public.database_update_requests
  add constraint database_update_requests_brevo_sync_status_check check (brevo_sync_status in ('PENDING', 'SYNCED', 'ERROR', 'SKIPPED'));

-- Later EVENT rows: never a Brevo contact.
update public.download_registrations set brevo_sync_status = 'SKIPPED' where entry_type = 'EVENT' and brevo_sync_status = 'PENDING';
update public.sharing_is_caring_registrations set brevo_sync_status = 'SKIPPED' where entry_type = 'EVENT' and brevo_sync_status = 'PENDING';
-- QA test records of the earlier collaudo: never sent anywhere.
update public.download_registrations set brevo_sync_status = 'SKIPPED', brevo_sync_error = 'qa test record' where email like 'test-irf-qa+%@example.com';
update public.sharing_is_caring_registrations set brevo_sync_status = 'SKIPPED', brevo_sync_error = 'qa test record' where email like 'test-irf-qa+%@example.com';
update public.database_update_requests set brevo_sync_status = 'SKIPPED', brevo_sync_error = 'qa test record' where email like 'test-irf-qa+%@example.com';

-- Queue of the reconciliation, and the cross-table lookup by email (one contact per email).
create index if not exists download_registrations_brevo_queue_idx on public.download_registrations (brevo_sync_status, brevo_next_attempt_at);
create index if not exists sharing_is_caring_registrations_brevo_queue_idx on public.sharing_is_caring_registrations (brevo_sync_status, brevo_next_attempt_at);
create index if not exists database_update_requests_brevo_queue_idx on public.database_update_requests (brevo_sync_status, brevo_next_attempt_at);
create index if not exists download_registrations_email_idx on public.download_registrations (email);
create index if not exists sharing_is_caring_registrations_email_idx on public.sharing_is_caring_registrations (email);
create index if not exists database_update_requests_email_idx on public.database_update_requests (email);

commit;

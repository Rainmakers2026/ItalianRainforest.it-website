-- 10 · "WELCOME EMAIL - SIGNUP ITALIAN RAINFOREST": persistent register of the one welcome per
-- email (additive). Requires 08. A row is CLAIMED before Brevo is called (unique email), so a
-- retry, a second sign-up, another entry point or a later download can never send it again.
--   SENT       accepted by Brevo (brevo_message_id)
--   RETRY      refused for sure (4xx): retried by the reconciliation when due
--   AMBIGUOUS  no answer / 5xx: Brevo may have sent it — never resent automatically
--              (check Brevo's transactional logs; delete the row by hand only if not delivered)
-- RLS on, no policy: only service_role. Idempotent: safe to run again.

begin;

create table if not exists public.signup_welcome_emails (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  email text not null,
  source_table text not null check (source_table in ('download_registrations', 'sharing_is_caring_registrations', 'database_update_requests')),
  source_id text not null,
  template_id integer not null,
  status text not null default 'CLAIMED' check (status in ('CLAIMED', 'SENT', 'RETRY', 'AMBIGUOUS')),
  brevo_message_id text,
  attempts integer not null default 0,
  last_error text,
  next_attempt_at timestamptz,
  claimed_at timestamptz not null default now(),
  sent_at timestamptz,
  constraint signup_welcome_emails_email_key unique (email),
  constraint signup_welcome_emails_email_check check (email = lower(btrim(email)) and position('@' in email) > 1)
);

create index if not exists signup_welcome_emails_retry_idx on public.signup_welcome_emails (status, next_attempt_at);

alter table public.signup_welcome_emails enable row level security;
revoke all on table public.signup_welcome_emails from anon, authenticated;
grant select, insert, update, delete on table public.signup_welcome_emails to service_role;

commit;

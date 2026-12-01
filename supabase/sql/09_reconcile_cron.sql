-- 09 · Cloud schedule of the reconciliation (Supabase Cron + pg_net). Additive.
-- Vercel Cron runs on Production deployments only, so on Preview the reconciliation
-- (Airtable retries, Brevo SIGNUP list, RAINFOREST RADAR double opt-in retries) is called
-- from Supabase every 10 minutes — it keeps running with no local machine on.
--
-- Before running this file, create the bearer token in Supabase Vault ONCE (SQL editor),
-- with the value of NEWSLETTER_CRON_SECRET of the Vercel Preview environment — never in Git:
--   select vault.create_secret('<NEWSLETTER_CRON_SECRET>', 'irf_reconcile_bearer', 'IRF reconcile (Preview)');
--
-- Stop at once (kill switch):            select cron.unschedule('irf-reconcile');
-- Last runs:                             select * from cron.job_run_details order by start_time desc limit 20;
-- HTTP answers (status, body = counts):  select id, status_code, content from net._http_response order by created desc limit 20;
-- Idempotent: safe to run again (the job is replaced).

create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.unschedule(jobid) from cron.job where jobname = 'irf-reconcile';

select cron.schedule(
  'irf-reconcile',
  '*/10 * * * *',
  $job$
  select net.http_get(
    url := 'https://italian-rainforest-it-website-git-preview-it-8179d9-rainmakers3.vercel.app/api/newsletter/reconcile',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'irf_reconcile_bearer')
    ),
    timeout_milliseconds := 55000
  );
  $job$
);

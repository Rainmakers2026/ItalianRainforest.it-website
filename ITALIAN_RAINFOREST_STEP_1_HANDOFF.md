# Italian Rainforest — STEP 1 handoff (2026-12-01)

Read with `ITALIAN_RAINFOREST_CRM_INTEGRATIONS_AND_AUTOMATIONS.md`. No secret values here.

## Done and verified

- Supabase → Brevo SIGNUP list: code, migration 08, 13 tests (dedup across tables, EVENT rows
  skipped, Brevo / Airtable independence, retries, gate). Simulated (mocks) only.
- Outbound gate: kill switch, Preview allowlist (fail closed), activation date, welcome switches.
- Reconciliation: flows independent (`Promise.allSettled`), counts-only report.
- Supabase Cron (pg_cron + pg_net, every 10 min) prepared in migration 09.
- Airtable sync token verified against the API: access to "IRF push da Supabase" only
  (permission: create), not to the RAINMAKERS OS master.
- Real ids retrieved by API: base `appUNDlLcUVMhC31V`, tables in the integrations document.
- **Bug fixed**: the stored base id had a capital `I` instead of a lowercase `l`
  (`.env.local`, Vercel Preview, docs) — every Airtable call would have failed.
- Newsletter tables are named NEWSLETTER SUBSCRIBED / UNSUBSCRIBED USERS (renamed, not
  duplicated): code and discovery updated.
- Vercel Preview: `AIRTABLE_SYNC_PAT`, `AIRTABLE_SYNC_BASE_ID` (fixed) and the three table ids set.

## Real state found

- Supabase: migrations 06 and 07 are NOT applied (neither are 08, 09, 10). 14 rows, all QA test
  records (`test-irf-qa+…@example.com`). RLS on, no policy. pg_cron / pg_net available, not installed.
- No Edge Functions. Vercel Cron does not run on Preview.

## Blockers (owner action)

1. Apply migrations 06 → 10 in the Supabase SQL editor (MCP is read-only). Before 09, create the
   Vault secret `irf_reconcile_bearer` with the Preview `NEWSLETTER_CRON_SECRET`.
2. `BREVO_API_KEY` (Brevo API key, not the SMTP key) in `.env.local` → then
   `npm run integrations:discover -- --apply` retrieves lists, templates, senders.
3. Airtable field fixes in the UI (the API cannot change them): select options SOURCE (EMBED MAP,
   EMBED DATABASE), REQUEST TYPE (NEW, CORRECTION), SOURCE FORM / LANGUAGE / STATUS /
   UNSUBSCRIBE CHANNEL options; NEWSLETTER UNSUBSCRIBED USERS: SOURCE → single line text,
   SOURCE FORM → single select, UNSUBSCRIBE REASON → long text, LAST BREVO SYNC → date.
   `npm run airtable:schema-check` lists them.
4. The Airtable token was shown in a screenshot: rotate it before final activation, then update
   `.env.local` and Vercel Preview.
5. Test recipients for `INTEGRATIONS_EMAIL_ALLOWLIST` (Preview stays closed without it).
6. Read-only token for the RAINMAKERS OS master (live numbers), separate from the CRM token.

## Needed for STEP 2

Brevo list / template ids, sender `info@italianrainforest.org` authenticated (DKIM / DMARC), the
GOCCE isolation check (unsubscription behaviour), migrations applied, allowlist.

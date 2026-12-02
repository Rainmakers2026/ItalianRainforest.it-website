# Italian Rainforest — CRM implementation status (checkpoint)

Persistent checkpoint: read this first to resume. Architecture and rules:
`ITALIAN_RAINFOREST_CRM_INTEGRATIONS_AND_AUTOMATIONS.md`. Last update: 2026-12-02.

## Verified facts (by API / CLI, not assumed)

- Vercel project `prj_Hz2y1dGf8efRqmcYbLfXezWw50I6` (team rainmakers3); deploys are made with the
  Vercel CLI (pushes to GitHub do not trigger a build). Stable Preview link:
  `https://italian-rainforest-it-website-git-preview-it-8179d9-rainmakers3.vercel.app` (alias moved
  to each new Preview deployment; target preview, project italian-rainforest-it-website).
  Production untouched (old deployment `pqd533g5g`). Every variable of the team is stored as
  "sensitive": values cannot be read back (`vercel env pull` gives `[SENSITIVE]`).
- Supabase `qwdajoztlpisrzieziup`: MCP read-only (cannot decrypt Vault). Migrations 01–08, 10, 11
  applied by the owner; **09 (Cron) not scheduled** (no job in `cron.job`). pg_cron, pg_net
  installed. Vault secret `irf_reconcile_bearer` present; owner verified it matches the local
  `NEWSLETTER_CRON_SECRET` (43 chars, same fingerprint). RLS on, no policy.
- Records (2026-12-02): **17 QA records, 0 real records**. 15 in the form tables
  (download_registrations 9 = 3 REGISTRATION + 6 EVENT; sharing_is_caring_registrations 5 = 2 + 3;
  database_update_requests 1), all SKIPPED for Airtable and Brevo; 2 in newsletter_subscribers
  (PENDING, no double opt-in cycle: never picked by the reconciliation). An earlier report said
  18: arithmetic error, the queries give 17. `signup_welcome_emails` and
  `newsletter_consent_events` empty.
- Airtable CRM token (`AIRTABLE_SYNC_PAT`): whoami OK but **no base visible** (403 everywhere):
  rotated or permissions removed — the new token must be put in `.env.local` and Vercel Preview.
  Base id `appUNDlLcUVMhC31V` (lowercase l). Tables: IRF - USERS REQUESTS `tblEqAtJKrziauUJd`,
  NEWSLETTER SUBSCRIBED USERS `tblXKnrJbGj76bC91`, NEWSLETTER UNSUBSCRIBED USERS `tbliqTuOPeHqo3g87`.
- Brevo SMTP: 5 notifications accepted on 2026-12-02 (authorised test). Brevo API: **no
  `BREVO_API_KEY`**. Master RAINMAKERS OS: **no read token**.

## Preview safety configuration (2026-12-02, until explicit authorization)

Set in `.env.local` and on Vercel Preview (branch `preview/italianrainforest` only, one definition
each, no concurrent Preview definitions). **Not yet deployed**: the running Preview deployment
still has the previous configuration (notifications on) until the cumulative redeploy.

| Variable | Value | Effect |
|---|---|---|
| `INTEGRATIONS_DISABLED` | `all` | no Brevo / Airtable request at all (HTTP clients), reconciliation returns before any flow, `npm run news` refuses Brevo |
| `SIGNUP_WELCOME_ENABLED` | `false` | no SIGNUP welcome |
| `NEWSLETTER_WELCOME_ENABLED` | `false` | no RADAR welcome |
| `INTERNAL_NOTIFICATIONS_DISABLED` | `true` | no SMTP connection |
| `NEWSLETTER_CRON_SECRET` | local value (Preview updated 2026-12-02) | bearer of the reconciliation |
| `INTEGRATIONS_EMAIL_ALLOWLIST` | not set | Preview: nothing leaves (fail closed) |
| `SIGNUP_WELCOME_ACTIVE_FROM`, `NEWSLETTER_WELCOME_ACTIVE_FROM` | not set | no welcome even with the flags on |
| `INTEGRATIONS_SYNC_NOT_BEFORE` | not set | to be set before opening the gate to real addresses |

Locally the kill switch also blocks `npm run airtable:schema-check` (Airtable client): run it with
`INTEGRATIONS_DISABLED=` in the command environment when authorised.

## Done (code + tests)

| Phase | Item | Evidence |
|---|---|---|
| 4 | Website → Supabase (5 forms, REGISTRATION / EVENT, idempotent `request_id`) | unit + e2e (mock) |
| 5 | 5 internal SMTP notifications | 14 tests (fake transport); 2026-12-02 real test: all 5 accepted by Brevo SMTP (inbox delivery to be confirmed by the team) |
| 6–7 | Supabase → Airtable (user requests, newsletter) | tests (mock); real writes blocked by the token + field fixes |
| 8 | Supabase → Brevo SIGNUP list (one contact per email) | tests (mock) |
| 9, 11 | RADAR double opt-in, Brevo list, Airtable, unsubscriptions | tests (mock) |
| 10 | Welcome SIGNUP (once per email) and RADAR (once per confirmed cycle) | tests |
| 12 | Live master: type rules on the live path too; outage back-off | tests |
| 14 | Editorial workflow Google Docs → NEWS + Brevo draft (`npm run news`) | 4 tests |
| 15 | Outbound gate, reconciliation (independent flows), Supabase Cron SQL | tests |
| 16 | Official English taxonomy (4 kinds, 20 PLAYER TYPEs) | `tests/taxonomy.test.ts` |
| 17 | **Protections**: mandatory welcome activation dates (never retroactive, legitimate retries kept), QA records excluded from every flow, kill switch enforced in the Brevo / Airtable HTTP clients and in the reconciliation, `npm run news` kill switch | `tests/outbound-protections.test.ts` (10) + 4 new tests in `integrations-step1` / `newsletter` |

## Blocked (owner action)

1. Migration 09 (Cron): schedule only after the cumulative redeploy and an authorised check.
2. `BREVO_API_KEY` in `.env.local` and Vercel Preview.
3. New Airtable CRM token (`AIRTABLE_SYNC_PAT`); Airtable field fixes in the UI.
4. Read-only token for RAINMAKERS OS (`AIRTABLE_TOKEN`, `AIRTABLE_BASE_ID`, `AIRTABLE_TABLE`,
   `AIRTABLE_VIEW`, `DATA_REVALIDATE_SECONDS=21600`).
5. Test recipients (`INTEGRATIONS_EMAIL_ALLOWLIST`, never `@example.com`), welcome activation
   dates, `INTEGRATIONS_SYNC_NOT_BEFORE`, then one cumulative authorization for real sends.
6. Sender authentication in Brevo (DKIM / DMARC: needs the domain DNS).
7. Link of the RAINFOREST RADAR Google Doc.

## QA records to delete (exact ids, 2026-12-02 test) — only with the owner's approval

```sql
delete from public.download_registrations where id in ('70948062-a385-4df5-bf33-7d57a9973c10', '4a4441ec-b0f4-472b-8db5-8e2995494cc5') and email like 'test-irf-qa+%@example.com';
delete from public.sharing_is_caring_registrations where id = '5e5e0357-531e-4cbe-9d62-05c5a63a3405' and email like 'test-irf-qa+%@example.com';
```

## Next step

Cumulative redeploy of the Preview (authorization needed), then the authenticated reconciliation
check (expected: 200, `disabled: "all"`), then migration 09 when the owner decides.

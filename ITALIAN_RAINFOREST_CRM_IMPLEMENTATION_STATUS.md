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
- Airtable CRM token (`AIRTABLE_SYNC_PAT`, "ITALIAN RAINFOREST - CRM SYNC", new, in `.env.local` and
  Vercel Preview — one definition, branch preview/italianrainforest). It sees ONE base:
  `appvqTL4nbC6uzOQ6` "RAINMAKERS_OS_PUSH DA SUPABASE", permission **create** (write). **That base
  is also the master** (table RAINMAKERS OS `tblrIdWOLLeGADUuP`) and holds the Rainmakers.it
  tables: Airtable tokens cannot be limited to tables, so **this token can write the master**.
  The old CRM base `appUNDlLcUVMhC31V` is not accessible any more.
  Italian Rainforest tables in `appvqTL4nbC6uzOQ6`: IRF - USERS REQUESTS `tblFGREkyT3gpoW6p`,
  NEWSLETTER IRF SUBSCRIBED USERS `tblMRZyQpeLFVW7ee`, NEWSLETTER IRF UNSUBSCRIBED USERS
  `tblvsJE7InoUjWiBg` (also IRF - USERS OUT `tbldOJK4CX6mzpFmP`, not used by the code).
  **Trap**: the user-requests id still configured (`tblEqAtJKrziauUJd`) is, in this base,
  Rainmakers' INNOVATE YOUR COMPANY. The configuration still points to the old base
  (`AIRTABLE_SYNC_BASE_ID=appUNDlLcUVMhC31V`): every sync would get 403 (nothing written). Base and
  table ids NOT changed yet (decision on the shared base first, see "Blocked" 3).
  Read-only `npm run airtable:schema-check` (process-only overrides, 2026-12-02): **34 fields to fix**
  (missing fields, renamed template fields, select options, date formats) — table in the report.
  The code writes only the three table ids of the environment variables; no Rainmakers table
  name or id is in the code. PHONE NUMBER (phoneNumber) exists in IRF - USERS REQUESTS but the
  sync does not write the phone yet (code change to be authorised).
- Brevo SMTP: 5 notifications accepted on 2026-12-02 (authorised test). Brevo API: **no
  `BREVO_API_KEY`**. Master RAINMAKERS OS: read-only token `AIRTABLE_TOKEN` (2026-12-02), distinct from the CRM token;
  real read of the view "IRF Public" done (counts in `ITALIAN_RAINFOREST_TAXONOMY_AND_DATA_MAPPING.md`).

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
3. **Shared base decision**: CRM tables in the master base (`appvqTL4nbC6uzOQ6`) with a write token.
   Either move the 3 IRF tables to a separate base (recommended: the CRM token then has no access to
   the master), or authorise a code guard that allows writes only to the 3 IRF table ids and checks
   their names at startup (refusing RAINMAKERS OS and every Rainmakers table). Then: base / table ids
   in `.env.local` + Vercel Preview, the 34 Airtable field fixes, `AIRTABLE_BASE_ID` guard adapted
   (today it refuses a CRM base equal to the master base).
4. ~~Read-only token for RAINMAKERS OS~~ — done 2026-12-02: `AIRTABLE_TOKEN` (Sensitive),
   `AIRTABLE_BASE_ID`, `AIRTABLE_TABLE`, `AIRTABLE_VIEW`, `DATA_REVALIDATE_SECONDS=21600` on Vercel Preview
   (branch preview/italianrainforest only). Not deployed yet. Remaining: fix the view filter (see
   "Live source"), choose a scheduler.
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

## Live source "IRF Public" (2026-12-02)

- Code done (not deployed): allowlist + second filter, shared shaping, validation, fallback, monthly
  statistics, `/api/data/refresh` (disabled without `DATA_REFRESH_SECRET`). Tests: unit 257/257 (21 files),
  e2e 220/220 on the snapshot, lint, typecheck, build.
- Real read-only check (`npm run data:live-check`): 1 371 rows, 601 empty, 1 pasted header row, 1 INACTIVE,
  0 STARTUP, 768 publishable, **refused** because the view drops all 53 VENTURE BUILDER / STARTUP STUDIO
  (filter "contains STARTUP"). Until the owner fixes the filter the site serves the snapshot (820).
- API usage: ≈ 15 requests per full read (14 pages + 1 metadata); 9 after removing the empty rows.
  Every 6 h ≈ 1 800 / month (≈ 1 100 after the cleanup, plus ≈ 1 extra read per scheduled call); daily
  ≈ 270–450. Airtable Free allows 1 000 calls / month per workspace: check the workspace plan before
  enabling a 6-hour scheduler.
- Scheduler (needs authorization, none active): Vercel Hobby crons are daily and Production only;
  options: Supabase pg_cron + pg_net (new, separate job; not migration 09), or GitHub Actions schedule.
  Without a scheduler the data refreshes on the first visit after 6 h.

## Credential rotation plan (prepared, nothing revoked — needs the owner's authorization)

Order: create new → update every consumer → redeploy Preview (authorised) → verify → revoke old.
New values are typed by the owner or piped from a local file, never printed or committed.

| # | Credential | Consumers to update | Rotation | Side effects |
|---|---|---|---|---|
| 1 (urgent) | `AIRTABLE_SYNC_PAT` | `.env.local`, Vercel Preview | new PAT (scope: only the IRF CRM tables' base once separated), revoke old; delete master record `recOFcERNPXXRx9mv` (pasted credential) | it can write the master base today: limit scope with the base separation |
| 2 | `SUPABASE_SERVICE_ROLE_KEY` | `.env.local`, Vercel Preview | prefer the new `sb_secret_…` API key (create, switch, then disable legacy JWT keys); rotating the legacy JWT secret also invalidates the anon key | all server writes; no client uses it |
| 3 | `NEWSLETTER_CRON_SECRET` | `.env.local`, Vercel Preview, Supabase Vault `irf_reconcile_bearer` (`vault.update_secret`) | same value in all three, same moment | Cron not scheduled: no outage |
| 4 | `BREVO_WEBHOOK_SECRET` | `.env.local`, Vercel Preview, Brevo webhook configuration (bearer) | update Brevo and Vercel together | webhooks with the old bearer are refused (Brevo retries) |
| 5 | `NEWSLETTER_TOKEN_SECRET` | `.env.local`, Vercel Preview | new random value (≥ 32 bytes) | confirmation / unsubscribe links already sent stop working (no dual-secret support): today only 2 QA PENDING records, so rotate now |
| 6 | `BREVO_SMTP_PASSWORD` | `.env.local`, Vercel Preview | new SMTP key in Brevo, revoke old | notifications disabled on Preview: no outage |

Not exposed: `AIRTABLE_TOKEN` (new, read-only). Verify after each step with the read-only checks
(`npm run integrations:discover`, reconciliation 200 `disabled: "all"`).

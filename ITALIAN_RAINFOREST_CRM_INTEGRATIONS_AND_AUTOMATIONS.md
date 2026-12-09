# Italian Rainforest — CRM integrations and automations

Reference for the whole system (status 2026-12-01). Detailed rules: `CLAUDE.md`, `docs/PRD.md`,
`docs/newsletter.md`. Handoff of STEP 1: `ITALIAN_RAINFOREST_STEP_1_HANDOFF.md`.
No secret value appears here: variables are listed by name only.

## 1. Architecture

```
Website forms ──► Supabase (system of record, 4 tables)
   │                 ├─► Airtable base IRF, CRM tables only (one-way)
   │                 │      IRF - USERS REQUESTS · NEWSLETTER SUBSCRIBED USERS · NEWSLETTER UNSUBSCRIBED USERS
   │                 └─► Brevo (one-way)
   │                        LISTA SIGNUP CONTACTS ITALIAN RAINFOREST · LISTA NUOVI ISCRITTI A RAINFOREST RADAR (double opt-in)
   └─► Brevo SMTP ──► info@italianrainforest.org  (5 internal notifications, direct from the backend)
Supabase Cron (every 10 min) ──► /api/newsletter/reconcile (retries, late confirmations, missed webhooks)
RAINMAKERS OS (read-only master) ──► data snapshot (npm run data:import) ──► public dataset
```

Every form is first stored in Supabase; only then do the outbound flows run. Airtable and
Brevo are independent: one failing never blocks the other. Everything outbound passes the
gate `src/lib/integrations/guard.ts`, except the internal SMTP notifications (own switch).

## 2. Resources (non-secret ids)

| Service | Resource | Id |
|---|---|---|
| Supabase | project | `qwdajoztlpisrzieziup` |
| Airtable | old CRM base "IRF push da Supabase" — **obsolete** since 2026-12-04 (no token reaches it) | `appUNDlLcUVMhC31V` |
| Airtable | CRM tables, **configured** 2026-12-04 in base IRF `appvqTL4nbC6uzOQ6` (shared with the master; master table refused by the app) | IRF - USERS REQUESTS `tblFGREkyT3gpoW6p`, NEWSLETTER IRF SUBSCRIBED USERS `tblMRZyQpeLFVW7ee`, NEWSLETTER IRF UNSUBSCRIBED USERS `tblvsJE7InoUjWiBg` |
| Airtable | former wrong ids (replaced 2026-12-04, never written) | `tblEqAtJKrziauUJd` (= Rainmakers' INNOVATE YOUR COMPANY), `tblXKnrJbGj76bC91`, `tbliqTuOPeHqo3g87` |
| Airtable | RAINMAKERS OS master (read-only) | base `appvqTL4nbC6uzOQ6`, table `tblrIdWOLLeGADUuP`, view "IRF Public" `viw2ITK9e32SL2MsO` |
| Brevo | lists | RADAR "Lista nuovi iscritti a Rainforest Radar" `7`; SIGNUP "LISTA SIGNUP CONTACTS ITALIAN RAINFOREST" `14`; GOCCE `6` (never touched) |
| Brevo | templates (active, sender id 2 info@italianrainforest.org) | DOI "DOUBLE OPT-IN - RAINFOREST RADAR" `11` (tag `optin`, `{{ params.DOIurl }}`, no `{{ unsubscribe }}`); RADAR welcome `2` (site unsubscribe link `{{ params.UNSUBSCRIBE_URL }}`); SIGNUP welcome `10` (service email, no `{{ unsubscribe }}`) — categories in `docs/newsletter.md` § "Email categories and unsubscription" |
| Brevo | contact attribute | `IRF_UNSUBSCRIBE_URL` (text, 2026-12-04): list-only unsubscribe link used by the RADAR campaigns |
| Brevo | marketing webhook IRF | `2718348`, event unsubscribed, `/api/newsletter/brevo-webhook` on the Preview alias + Bearer (fixed by the owner 2026-12-04); real test: `npm run brevo:webhook-test` (pre-launch only) |
| Vercel | project | `italian-rainforest-it-website` (team rainmakers3), Preview branch `preview/italianrainforest` |

## 3. Flows

| # | Flow | Trigger | Code | Idempotency | Retry |
|---|---|---|---|---|---|
| 1 | Forms → Supabase | POST `/api/signup`, `/api/download`, `/api/suggest`, `/api/partner`, `/api/newsletter` | `src/lib/supabase/store.ts` | unique `request_id` | — (503 if not stored) |
| 2 | Supabase → Airtable IRF - USERS REQUESTS | after insert + cron | `src/lib/supabase/user-requests-sync.ts` | key `<table>:<id>` (upsert) | backoff 5 → 1440 min, 10 attempts |
| 3 | Supabase → Brevo SIGNUP list | after insert + cron | `src/lib/supabase/signup-contacts-sync.ts` | one contact per email across the 3 tables | same backoff |
| 4 | RAINFOREST RADAR double opt-in → SUBSCRIBED → Airtable / Brevo | form, signed link, webhook, cron | `src/lib/newsletter/service.ts` | per-email row, `doi_cycle_id`, event ids | see docs/newsletter.md |
| 5 | Unsubscriptions Brevo → Supabase → Airtable | Brevo webhook (bearer) + cron | `src/app/api/newsletter/brevo-webhook` | `external_event_id` | cron |
| 6 | Internal notifications → info@ | after a NEW stored submission | `src/lib/notifications/*` | inserted rows only (`request_id`) | none (see §6); BECOME A PARTNER: tracked, see §6 |
| 7 | Reconciliation | Supabase Cron every 10 min (`supabase/sql/09`) | `/api/newsletter/reconcile` (bearer) | — | flows run independently |

EVENT rows (later downloads, map files, embed copies) are analytics only: `SKIPPED` for Airtable
and Brevo, no notification.

## 4. Mappings

Supabase → Airtable: see `docs/newsletter.md` §5 / §5b (17 + 17 + 12 fields; REVIEW STATUS,
STATUS, INTERNAL NOTES never written). Supabase → Brevo SIGNUP: `email` (normalised),
`FIRSTNAME` / `LASTNAME` only when known (never blanked), list = `BREVO_SIGNUP_LIST_ID` only;
blocklist and other lists never touched; a sign-up is not a newsletter consent.

## 5. Outbound gate (`src/lib/integrations/guard.ts`)

| Variable | Effect |
|---|---|
| `INTEGRATIONS_DISABLED` | `all` or a list: `airtable, brevo_signup, brevo_radar, welcome, welcome_signup`. With `all` the Brevo / Airtable HTTP clients refuse every request (reads included) and the reconciliation returns before any flow |
| `INTEGRATIONS_EMAIL_ALLOWLIST` | test recipients (`a@b.it`, `@b.it`, `qa+*@b.it`). **Preview without it: nothing leaves.** |
| `INTEGRATIONS_SYNC_NOT_BEFORE` | ISO date: rows created before it are never processed; for RADAR the reference is the latest consent (a new consent after the cut-off is served) |
| `NEWSLETTER_WELCOME_ENABLED` / `SIGNUP_WELCOME_ENABLED` | `true` to send the welcome emails (off by default) |
| `NEWSLETTER_WELCOME_ACTIVE_FROM` / `SIGNUP_WELCOME_ACTIVE_FROM` | ISO date, **mandatory** for the welcome: only a RADAR cycle confirmed / a registration created at or after it is welcomed; missing or invalid = no welcome |

Always excluded: the QA records `test-irf-qa+…@example.com` (every flow, even if allowlisted).

Held rows stay PENDING and are processed once the gate opens. `/api/newsletter/reconcile`
returns counts and the gate state only.

## 6. Internal SMTP notifications (6 triggers)

Backend → Brevo SMTP (`smtp-relay.brevo.com:587`, STARTTLS required) → `INTERNAL_NOTIFICATION_EMAIL`.
Sender `BREVO_SMTP_FROM`, name "Italian Rainforest Website"; Reply-To = the visitor's validated
email. Italian, HTML + plain text, Europe/Rome time, environment, page / section / CTA.
Outside Production every subject starts with `[TEST PREVIEW]`.

| Trigger | Route | When | Subject |
|---|---|---|---|
| Download filtered | `/api/signup` | new REGISTRATION, reason ≠ `download_bulk`, ≠ `embed` | Nuova registrazione – Download Filtered Database |
| Download full | `/api/signup` | new REGISTRATION, reason `download_bulk` | Nuova registrazione – Download Full Database |
| Sharing is Caring | `/api/signup` | new REGISTRATION, reason `embed` | Nuova registrazione – Sharing is Caring |
| Aggiorna il database | `/api/suggest` | every new request | Nuova richiesta – Aggiornamento database |
| RAINFOREST RADAR | `/api/newsletter`, and `/api/signup` / `/api/suggest` with consent | NEW request (new address or re-subscription) | Nuova richiesta di iscrizione – Rainforest Radar (always pending: double opt-in) |
| BECOME A PARTNER | `/api/partner` (IT and EN) | every new request | ITALIAN RAINFOREST – BECOME A PARTNER (owner decision 2026-12-08) |

Not notified: invalid / automated submissions, retries and double clicks (same `request_id`),
EVENT rows, known pending / subscribed / blocked newsletter addresses. Protection: route rate
limits, honeypot + time check, cap of 30 notifications per 10 minutes per instance,
kill switch `INTERNAL_NOTIFICATIONS_DISABLED=true`, fixed sender / recipient, escaped values.
Limitation (no persistence, by design: no new table): a failed notification is logged
(`[notify:<type>] failed (<code>)`) and not retried. The sign-up form does not carry the active
filters, so the filtered notification states the selection type and format only.

**BECOME A PARTNER: tracked notification** (`src/lib/supabase/partner-notifications.ts`, columns
`notification_*` of `partner_requests`, migration 13). Content: request type, organisation, role,
website, name, surname, email, phone, message, request language (IT / EN, "answer in …"), page.

| Status | Meaning | Next |
|---|---|---|
| `PENDING` | stored, not attempted yet | claimed right away by the route (or by the reconciliation within 24 h after a crash) |
| `CLAIMED` | taken by one instance (conditional update) just before SMTP | → `SENT` / `RETRY` / `AMBIGUOUS`; a claim older than 10 min → `AMBIGUOUS` |
| `SENT` | accepted by SMTP (message id kept) | — |
| `RETRY` | certainly not delivered: auth / TLS / envelope / message refused with an SMTP reply, never connected (connection refused, DNS, connect / greeting timeout), rate cap | reconciliation, back-off 5, 20, 80 min … 24 h, at most 10 attempts |
| `AMBIGUOUS` | outcome unknown: connection lost or socket timeout after the hand-over, no answer in 15 s, claim of a stopped instance | **never resent automatically** (check the inbox / Brevo SMTP logs) |
| `SKIPPED` | blocked at submission: `INTERNAL_NOTIFICATIONS_DISABLED=true`, SMTP not configured, Preview address not allowlisted, QA record | never sent later (the request stays stored and synced) |

The reconciliation leaves a row untouched when its own environment may not send (the Preview
shares the Supabase project with Production): it never marks another environment's rows.

## 6b. Welcome emails

| Welcome | Template (Brevo) | Variable | Trigger | Mechanism | Duplicates |
|---|---|---|---|---|---|
| SIGNUP ITALIAN RAINFOREST | WELCOME EMAIL - SIGNUP ITALIAN RAINFOREST (bilingual) | `BREVO_SIGNUP_TEMPLATE_ID` | contact synced to the SIGNUP list | transactional API (no Brevo automation) | register `signup_welcome_emails` (unique email, claim before send; RETRY on 4xx, AMBIGUOUS never resent) |
| RAINFOREST RADAR | WELCOME EMAIL - RAINFOREST RADAR (bilingual) | `BREVO_RADAR_WELCOME_TEMPLATE_ID` | double opt-in confirmed | transactional API | `welcome_claimed_at` per confirmed cycle |

Both off until `SIGNUP_WELCOME_ENABLED` / `NEWSLETTER_WELCOME_ENABLED` = `true`; never retroactive.
Do NOT also create a Brevo list automation for the same welcome (it would send twice).

## 6c. Live numbers (RAINMAKERS OS → website)

`src/lib/data/provider.ts`: with `AIRTABLE_TOKEN` (read-only), `AIRTABLE_BASE_ID` = `appvqTL4nbC6uzOQ6`,
`AIRTABLE_TABLE` = `tblrIdWOLLeGADUuP`, `AIRTABLE_VIEW` = `viw2ITK9e32SL2MsO` ("IRF Public") the site reads
the master live (allowlisted fields only, second filter, pagination, one shared cache,
`DATA_REVALIDATE_SECONDS` = 21600 for 6 h, validation before publishing, last good copy kept on errors,
back-off) — no deploy needed once the variables are live. Shaping rules shared with the importer
(`src/lib/data/shape-record.mjs`, parity test). Without the token: the snapshot (`npm run data:import`).
Mapping and counts: `ITALIAN_RAINFOREST_TAXONOMY_AND_DATA_MAPPING.md`.

**Independent of the CRM.** The public read uses only `AIRTABLE_TOKEN` and the master ids; it does not
pass through the outbound gate (`INTEGRATIONS_DISABLED` does not stop it, by design: it is a read of
public data, GET only) and it never uses `AIRTABLE_SYNC_PAT` (the site refuses to read if the two tokens
are equal). Scheduled refresh: `/api/data/refresh` (bearer `DATA_REFRESH_SECRET`), separate from the
reconciliation Cron (migration 09), which stays unscheduled.

## 6d. Editorial workflow — Google Docs / Drive → NEWS (IT / EN) + Brevo (manual, from Claude Code)

One approved edition per month for the NEWS pages and the RAINFOREST RADAR campaign. File-based (no
CMS): `content/news/<id>.json` + cover files in `public/news/<id>/`; code `src/lib/news.ts`,
`src/lib/news-cover.ts`, `src/lib/news-workflow.ts`, `src/lib/shortlinks.ts` (native `/r/` links,
`docs/native-url-shortener.md`); CLI `scripts/news.mts`, `scripts/shortlink.mts`; skills `/irf-newsletter`, `/irf-shortlink`. **Full procedure:
`docs/editorial-workflow.md`.**

```
import (IT, EN) → cover (Drive / file → WebP site + JPEG Brevo, logo + Roboto) → approve → publish
→ shortlinks --write (/r/AAMM in content/shortlinks.json) → commit + deploy (authorised) → verify (live,
pages + /r/ + UTM) → links (report) → campaign (draft,
authorised) → test (allowlist) → send --confirm (authorised, re-verified, at-most-once)
```

No duplicates: one Doc / tab per language of one edition; content-hashed cover files; Brevo
campaign looked up by name before any creation; lock file per edition; send recorded before Brevo
is called and refused for SENT editions or non-draft / modified campaigns. TEST editions are
synthetic and can never be published or sent. Nothing is scheduled or deployed by the scripts.

## 6e. Site copy — Google Docs master document → dictionaries (copy sync, not activated)

Separate from every CRM flow: it never calls Supabase, Brevo, SMTP or Airtable. Its workflow runs with
`INTEGRATIONS_DISABLED=all` and `INTERNAL_NOTIFICATIONS_DISABLED=true`.

What it does:
- reads the master Google Doc read-only, with its own "Italian Rainforest Copy Sync" service account (Workload Identity Federation, fallback secret `IRF_COPY_SYNC_GOOGLE_SA_KEY`);
- writes only allowlisted keys of `src/lib/i18n/dictionaries/{it,en}.ts`, through a pull request.

What it never touches: form, consent, privacy and newsletter texts, which stay out of its allowlist.

Full procedure: `docs/google-docs-copy-sync.md`. Skill: `/irf-copy-sync`.

## 7. Environment variables (names only)

Supabase: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `PRIVACY_POLICY_VERSION`, `NEWSLETTER_CONSENT_VERSION`.
Airtable CRM: `AIRTABLE_SYNC_PAT`, `AIRTABLE_SYNC_BASE_ID`, `AIRTABLE_USER_REQUESTS_TABLE_ID`,
`AIRTABLE_NEWSLETTER_SUBSCRIBERS_TABLE_ID`, `AIRTABLE_NEWSLETTER_UNSUBSCRIBERS_TABLE_ID`.
Airtable master (read-only, separate token): `AIRTABLE_TOKEN`, `AIRTABLE_BASE_ID`, `AIRTABLE_TABLE`, `AIRTABLE_VIEW`,
`DATA_REVALIDATE_SECONDS`, `DATA_MIN_RATIO` (optional), `DATA_REFRESH_SECRET` (only with a scheduler), `EXPORT_COLUMNS=public` (definitive; the public layout is enforced in code).
Brevo API: `BREVO_API_KEY`, `BREVO_LIST_ID` (RADAR), `BREVO_SIGNUP_LIST_ID`, `BREVO_DOI_TEMPLATE_ID`,
`BREVO_RADAR_WELCOME_TEMPLATE_ID` (or legacy `BREVO_WELCOME_TEMPLATE_ID_IT` / `_EN`),
`BREVO_SIGNUP_TEMPLATE_ID`, `BREVO_CONTACT_ATTRIBUTES`, `BREVO_WEBHOOK_SECRET`.
Brevo SMTP: `BREVO_SMTP_HOST`, `BREVO_SMTP_PORT`, `BREVO_SMTP_USER`, `BREVO_SMTP_PASSWORD`,
`BREVO_SMTP_FROM`, `INTERNAL_NOTIFICATION_EMAIL`, `INTERNAL_NOTIFICATIONS_DISABLED`.
Automations: `NEWSLETTER_TOKEN_SECRET`, `NEWSLETTER_CRON_SECRET`, gate variables (§5).

## 8. Migrations (supabase/sql)

| File | Content | Applied |
|---|---|---|
| 01–05 | base tables | yes |
| 06 | RAINFOREST RADAR (history, DOI, Airtable state) | **no** |
| 07 | IRF - USERS REQUESTS sync state | **no** |
| 08 | Brevo SIGNUP sync state | **no** |
| 09 | Supabase Cron for the reconciliation (needs the Vault secret first) | **no** |
| 10 | SIGNUP welcome register (unique email) | **no** |
| 13 | `partner_requests` (BECOME A PARTNER: Airtable + notification tracking; replaces the empty preliminary table) | yes (owner, 2026-12-08) |

The MCP connection is read-only: migrations are applied by the owner in the Supabase SQL
editor, in order. Until 06 + 07 are applied, the newsletter form and the EVENT rows fail on
Preview (columns / values unknown to the database).

## 9. Operations

- Stop everything outbound: `INTEGRATIONS_DISABLED=all` (Vercel Preview env) + redeploy;
  stop the cron: `select cron.unschedule('irf-reconcile');`; stop SMTP notifications:
  `INTERNAL_NOTIFICATIONS_DISABLED=true`.
- Monitoring: Vercel logs (`[notify:…]`, `[brevo:signup]`, `[airtable:user-requests]`,
  `[reconcile:…]`), `cron.job_run_details`, `net._http_response`, Supabase `*_sync_status = 'ERROR'`.
- Checks: `npm run integrations:discover` (read-only ids, field types), `npm run airtable:schema-check`.
- Preview → Production: see `docs/production-release.md` (approval required).

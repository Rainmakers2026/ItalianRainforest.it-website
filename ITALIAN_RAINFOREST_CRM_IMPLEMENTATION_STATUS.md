# Italian Rainforest — CRM implementation status (checkpoint)

Persistent checkpoint: read this first to resume. Architecture and rules:
`ITALIAN_RAINFOREST_CRM_INTEGRATIONS_AND_AUTOMATIONS.md`. Last update: 2026-12-04.

## Google Docs copy sync — 2026-12-08 (local only)

**Done.**
- Code: `scripts/copy-sync/*`, CLI `npm run copy:sync`.
- Tests: `tests/copy-sync.test.ts`.
- Skill `/irf-copy-sync`, documentation `docs/google-docs-copy-sync.md`.
- Workflow `.github/workflows/copy-sync.yml`, inactive.

**Master document** `1JOAoSyRDMNs5PNb-fVXLRoBWyaz3GTnn`, "Italian Rainforest - Master Copy Live":
- readable by the "account tecnico di lettura";
- structured copy pasted in by the owner on 2026-12-08: 16 macro-sections, 187 rows, 374 cells;
- `verify` ok (100 % identical to the site); registered with the owner's approval;
- the previous free-form version is archived outside the repo.

**Waiting for the owner:**
- the "Italian Rainforest Copy Sync" service account and Workload Identity Federation (or the fallback secret);
- the baseline commit;
- the workflow on `main`;
- `IRF_COPY_SYNC_ENABLED`;
- the permanent Preview alias.

Nothing has been committed, pushed or activated.

## Activation 2026-12-04 afternoon (Preview; supersedes the safety configuration below)

- **Brevo**: domain italianrainforest.org authenticated (owner); sender id 2 "Italian Rainforest"
  `info@italianrainforest.org` active. Templates 2 / 10 / 11 now use sender id 2 and are active; template 11
  (double opt-in) got the tag `optin` required by Brevo DOI (`400 invalid_parameter` before). Reply-to
  empty on all three (= sender). Copy unchanged; open copy points in `docs/production-release.md` §1.4.
  Webhook 2718348 (IRF, `unsubscribed`) still points at the Preview `/it` without auth: the API key has
  no webhooks permission (403) → owner fix in the Brevo UI.
- **Preview guard**: `INTEGRATIONS_DISABLED=none`, `INTEGRATIONS_EMAIL_ALLOWLIST=info@italianrainforest.org`
  (the only authorised test recipient), welcome flags `true` with `*_ACTIVE_FROM=2026-12-04T16:45:00Z`,
  `INTERNAL_NOTIFICATIONS_DISABLED=false`, `INTEGRATIONS_SYNC_NOT_BEFORE=2026-12-04T14:30:00Z` unchanged.
  Internal notifications on Preview only for allowlisted submitters (`notificationAllowed`, commit e056231).
- **Real test run IRF-TR-20261204-1700** (only info@): downloads, map, embed, update requests → Supabase →
  Airtable USERS REQUESTS → Brevo list 14 → SIGNUP welcome once → 8 internal notifications: passed. Test
  rows, Airtable records and the list-14 membership removed afterwards. RADAR: DOI accepted by Brevo,
  confirmation click by a person pending; then unsubscription test and cleanup of row `ce8dd291` /
  Brevo contact 3 (created by the test). Evidence outside the repo
  (ItalianRainforest-data/test-run-IRF-TR-20261204-1700).
- **Cron**: job id verified = 1 (`irf-reconcile`, only job), Vault bearer = Preview secret (fingerprint),
  **activated 2026-12-04 17:02 UTC**. The quarantined 2026-12-03 record stays held (no Brevo call).

## Update 2026-12-04 (supersedes the incompatible items below)

- **Shared base decided (owner, permanent)**: the CRM tables stay in base IRF `appvqTL4nbC6uzOQ6`;
  `appUNDlLcUVMhC31V` is obsolete. Configured in `.env.local` and Vercel Preview:
  `AIRTABLE_SYNC_BASE_ID=appvqTL4nbC6uzOQ6`, USERS REQUESTS `tblFGREkyT3gpoW6p`, SUBSCRIBED
  `tblMRZyQpeLFVW7ee`, UNSUBSCRIBED `tblvsJE7InoUjWiBg` (the wrong `tblEqAtJKrziauUJd` is gone).
- **Master protection = application control** (`assertWritableTable` / `assertCrmTables`, 3-table
  allowlist, master refused before any HTTP call, `tests/airtable-master-guard.test.ts`). It is NOT
  a token restriction: the CRM token can technically write the base; narrowing it is an owner action.
- **Field alignment**: code mapped onto the existing fields; 10 fields added (schema before:
  `docs/airtable-crm-schema-2026-12-04-before.json`, list in `docs/newsletter.md` §5). Nothing
  renamed, retyped or deleted. The "34 fields to fix" list of 2026-12-02 is superseded.
- **Reconciliation lease lock**: migration `12_reconcile_lock.sql` + `src/lib/supabase/reconcile-lock.ts`.
  **Migrations 12 and 09 applied on 2026-12-04 14:46 UTC** (owner approval) with the Supabase CLI
  (`supabase db query --remote=qwdajoztlpisrzieziup -f …`, no link, no db push). Job `irf-reconcile`
  installed **disabled** (`active=false`, 09 + `cron.alter_job(active := false)` in one transaction).
  Enable after the controlled test: `select cron.alter_job(1, active := true);`. Rollback:
  `select cron.unschedule('irf-reconcile'); drop table if exists public.integration_locks;`.
  Before / after catalog snapshots: outside the repo (ItalianRainforest-data/supabase-migrations-2026-12-04).
- **Backlog**: 18 QA form rows + 2 QA newsletter rows (always excluded) and one real-looking
  sign-up of 2026-12-03 (unverifiable) → quarantined by `INTEGRATIONS_SYNC_NOT_BEFORE=2026-12-04T14:30:00Z`
  (local + Preview). Nothing will ever be synced or emailed for them.
- **Brevo (read-only check)**: only verified sender team@rainmakers.it; info@italianrainforest.org
  missing; domain italianrainforest.org not in Brevo (italianrainforest.it present, not
  authenticated); .org DNS: SPF only Seeweb, no DMARC, no Brevo DKIM. Templates 2 / 10 / 11 inactive,
  sender team@rainmakers.it. Lists 7 and 14: 0 contacts.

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

## Credential rotation plan (audit 2026-12-02 — all 8 treated as compromised; nothing revoked by Claude)

Order for each: create new → update every consumer → redeploy Preview (authorised) → verify → revoke
old. New values are typed by the owner (never in chat, never printed, never committed).

| # | Credential | Consumers to update | Notes |
|---|---|---|---|
| 1 | Airtable CRM Sync PAT (`AIRTABLE_SYNC_PAT`) | `.env.local`, Vercel Preview | today it reaches ONLY the shared base `appvqTL4nbC6uzOQ6` (= master) with write: separate the CRM base first, then a PAT scoped to the CRM base only |
| 2 | Airtable Master read-only PAT (`AIRTABLE_TOKEN`) | `.env.local`, Vercel Preview | scopes `data.records:read` + `schema.bases:read`, base `appvqTL4nbC6uzOQ6` only; read-only scope cannot be proven via API without a write attempt: confirm on the Airtable token page |
| 3 | Supabase backend secret key (`SUPABASE_SERVICE_ROLE_KEY`, `sb_secret_…`) | `.env.local`, Vercel Preview | create a new secret key, switch, delete the old one (legacy JWT keys disabled) |
| 4 | Brevo API key (`BREVO_API_KEY`) | `.env.local`, Vercel Preview **and Vercel Production** (found there 2026-12-02) | remove it from Production unless authorised |
| 5 | Brevo SMTP key (`BREVO_SMTP_PASSWORD`) | `.env.local`, Vercel Preview | notifications disabled: no outage |
| 6 | `BREVO_WEBHOOK_SECRET` | `.env.local`, Vercel Preview, Brevo webhook `2718348` (Bearer) | change all three together |
| 7 | `NEWSLETTER_TOKEN_SECRET` | `.env.local`, Vercel Preview | invalidates confirmation links already sent (only 2 QA PENDING rows) |
| 8 | `NEWSLETTER_CRON_SECRET` | `.env.local`, Vercel Preview, Supabase Vault `irf_reconcile_bearer` | same value in all three; the cron job is not scheduled |

Former exposed PAT (pasted in master record `recOFcERNPXXRx9mv`): the record is gone (the view returns
no header / credential-like row; direct read → not found). Its revocation **cannot be verified** any
more (the value is no longer available anywhere readable): confirm on the Airtable token page that it
is listed as revoked.

## Audit 2026-12-02 (pre-deploy, read-only)

Fingerprints = first 8 hex of SHA-256; Vercel "Secret" values cannot be read back, so Vercel ↔ local
equality is **not verifiable** (only names, scope and age); Vault values cannot be decrypted by the
MCP role (name + update time only).

- **Local `.env.local`**: Brevo ids 14 / 7 / 10 / 2 / 11 present and correct; safety flags
  `INTEGRATIONS_DISABLED=all`, `SIGNUP_WELCOME_ENABLED=false`, `NEWSLETTER_WELCOME_ENABLED=false`,
  `INTERNAL_NOTIFICATIONS_DISABLED=true`; `EXPORT_COLUMNS=public`. Leftovers: `REVEAL_GATED_CONTACTS`
  (dead), `AIRTABLE_LEADS_*`, `LEAD_WEBHOOK_*` (legacy lead sink), `IRF_GEO_DEMO`; no
  `PRIVACY_POLICY_VERSION` locally (Preview has it). No duplicate names.
- **Vercel Preview**: all names present; Brevo ids scoped to all Preview branches (others to the branch);
  `BREVO_API_KEY` and `BREVO_DOI_TEMPLATE_ID` **also on Production**. Ages: `BREVO_WEBHOOK_SECRET`,
  `NEWSLETTER_TOKEN_SECRET` 5 days, `SUPABASE_SERVICE_ROLE_KEY` 6 days (not rotated on Vercel). The
  online deployment predates the Brevo ids and the new Brevo key: a redeploy is needed.
- **Credential scan** (current values + credential shapes): working tree, all 42 Git commits, `.next`,
  session temp files, local Claude transcripts → **none found**.
- **Airtable**: both tokens list only base `appvqTL4nbC6uzOQ6` (permission create); the configured CRM
  base `appUNDlLcUVMhC31V` → 403 for both. Live view: 1370 rows, 0 header / credential rows, 768
  publishable, **refused** (VENTURE BUILDER / STARTUP STUDIO 0 of 53 — view filter). Schema check of
  the IRF tables in the shared base (process-only overrides): **34 fields to fix**, unchanged.
- **Supabase**: tables = migrations 01–11 column by column (compared with the enforced mock); RLS on, no
  policy, no anon / authenticated grant; `pg_cron` 1.6.4, `pg_net` 0.20.4 (advisor: in schema public),
  Vault secret `irf_reconcile_bearer` (updated 2026-12-02 12:25 UTC); **no cron job** (irf-reconcile not
  scheduled). Rows: 17 registrations, all QA (`test-irf-qa+…@example.com`, SKIPPED) + 2 QA newsletter
  rows (PENDING, no DOI cycle); consent events 0; welcome emails 0. Nothing deleted.
- **Brevo** (read-only GET): free plan; lists 6 / 7 / 14 as above (0 subscribers each); templates 2 / 10 /
  11 inactive, sender rainmakers.it; DOI template has `{{ params.DOIurl }}`; contact attributes
  FIRSTNAME, LASTNAME, SUPABASE_ID, SOURCE_FORM exist (LANGUAGE, SOURCE not); webhook `2718348` points
  to the IRF Preview with path `/it` and no auth (wrong), plus Rainmakers.it's own webhook (not ours).
- **Code change**: Brevo events without `list_id` no longer unsubscribe unless Brevo confirms the block
  (tests: GOCCE 6 / SIGNUP 14 ignored, ambiguous ignored under kill switch, unknown contact).
- Tests: lint, typecheck, unit 261/261, build (snapshot), e2e 220/220 — isolated, no external write.
- **Owner request vs P0 rules**: the audit brief lists 9 public fields including EMAIL and without
  INDUSTRY / STATUS. EMAIL is a reserved field (P0) and is not published; the site publishes COMPANY
  NAME, WEBSITE, SHORT DESCRIPTION, MAIN TYPE, ADDRESS, REGION, CITY, INDUSTRY, STATUS, GOOGLE MAPS LINK.
  Not changed: explicit decision required.

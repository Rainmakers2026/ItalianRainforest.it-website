# Production release plan — italianrainforest.it (target launch 2026-12-15)

**Not executed.** Every step below needs the owner's explicit approval. A Preview check is not a
Production authorisation. Preview first, always.

## 0. Status on 2026-12-04 (Preview, verified)

| Area | State |
|---|---|
| Public data | Airtable "IRF Public" → 1123 players, 0 startups, 0 inactive, 1016 with logo (snapshot 2026-12-04); live view refused while it lacks FAMILY OFFICES (the site keeps the last good dataset) |
| Supabase | migrations 01–12 applied (12 = reconcile lock, 09 = cron); Vault `irf_reconcile_bearer` = Preview `NEWSLETTER_CRON_SECRET` (fingerprint check) |
| Reconciliation cron | job 1 `irf-reconcile`, `*/10 * * * *`, **Preview alias only**, active since 2026-12-04 17:02 UTC |
| Brevo | domain italianrainforest.org authenticated; sender "Italian Rainforest" `info@italianrainforest.org` (id 2) verified; templates 2 (RADAR welcome), 10 (SIGNUP welcome), 11 (RADAR double opt-in, tag `optin`) active with that sender; lists 7 (RADAR) and 14 (SIGNUP) |
| Airtable | CRM tables in base IRF `appvqTL4nbC6uzOQ6` (USERS REQUESTS, SUBSCRIBED, UNSUBSCRIBED); master refused by the application before any request |
| Real test (Preview, run IRF-TR-20261204-1700, only info@italianrainforest.org) | downloads full / filtered, map, embed, update NEW / CORRECTION / OTHER → Supabase → Airtable → Brevo SIGNUP → welcome (once) → internal notifications: passed. RADAR: form → double opt-in email → click → `/it/newsletter/confirmed` → SUBSCRIBED → list 7 → welcome (once, opened) → Airtable SUBSCRIBED; welcome link → `/it/newsletter/unsubscribe` → confirm → UNSUBSCRIBED (WEBSITE) → removed from list 7 only → Airtable UNSUBSCRIBED: passed (2026-12-04 20:10). All test data removed afterwards |
| Preview guard | `INTEGRATIONS_EMAIL_ALLOWLIST=info@italianrainforest.org`, `INTEGRATIONS_SYNC_NOT_BEFORE=2026-12-04T14:30:00Z`, welcome activation 2026-12-04T16:45Z, notifications only for allowlisted submitters |

## 1. Preconditions still open for 15 December

1. **Privacy notice** legally approved; final `PRIVACY_POLICY_VERSION` and `NEWSLETTER_CONSENT_VERSION`
   (`draft-2026-11` is NOT allowed in Production). Owner / legal.
2. **RADAR end-to-end**: passed on Preview (see §0). Repeat once in Production with the authorised test
   address only (smoke test, §4).
3. **Brevo webhook 2718348** (marketing, event `unsubscribed`): fixed by the owner on 2026-12-04 — URL
   `…/api/newsletter/brevo-webhook` of the Preview alias, bearer = Preview `BREVO_WEBHOOK_SECRET` (token
   compared with the local value: identical; endpoint 200 with it, 401 without). It fires for
   unsubscriptions from Rainforest Radar **campaigns** (marketing emails); not exercised for real yet (no
   campaign sent). Production: a webhook with the same event to
   `https://italianrainforest.it/api/newsletter/brevo-webhook` and the Production bearer (the API key has
   no webhooks permission: Brevo UI).
4. **Brevo templates**: template 2 (RADAR welcome) now links "Unsubscribe" to `{{ params.UNSUBSCRIBE_URL }}`
   (signed link of the site) instead of Brevo's `{{ unsubscribe }}`, which only blocked transactional
   emails and left the contact in list 7 (real test 2026-12-04). Never put `{{ unsubscribe }}` back in a
   RADAR transactional template. Copy still open: template 10 hidden pre-header "Benvenuto su Rainforest
   Radar"; template 2 links to the Preview URL — Production links before the release (owner-approved copy).
   Backup of template 2 before the change: outside the repo (ItalianRainforest-data/test-run-IRF-TR-20261204-1700).
4b. **Copy to approve**: unsubscribe page texts (IT / EN, `newsletterUnsubscribe` in the dictionaries).
5. **Public data**: the IRF Public view must pass validation again (FAMILY OFFICES present), then
   `npm run data:sync -- --write` and review.
6. **Production configuration** (new values, never the Preview ones): every variable of §2; Production
   guard: `INTEGRATIONS_EMAIL_ALLOWLIST` empty (Production does not require it), `INTEGRATIONS_DISABLED`
   unset only at the go-live, welcome activation dates = go-live time (never retroactive),
   `INTEGRATIONS_SYNC_NOT_BEFORE` = go-live time (keeps every Preview / test row out).
7. **Domain**: attach `italianrainforest.it` to the Vercel project (DNS at the registrar) — separate,
   approved step.
8. **Scheduler in Production**: Vercel Cron `0 3 1 * *` → `/api/data/refresh` (monthly public data, first
   ordinary run 2027-01-01); CRM reconciliation: Supabase Cron job pointing at the Production URL
   (a second job, or job 1 repointed at the release) with a Production bearer in Vault.
9. **Test data**: every row / record / contact of the real run deleted on 2026-12-04 (Supabase, Airtable,
   Brevo contact created by the test; lists 7 and 14 back to 0). Still in Supabase and never synced: the QA
   rows, the unverifiable sign-up of 2026-12-03 and a gmail.com RADAR sign-up made on the public Preview on
   2026-12-04 17:32 UTC (held by the allowlist). Supabase is shared by Preview and Production: run the
   release with `INTEGRATIONS_SYNC_NOT_BEFORE` = go-live time so none of them is ever sent.
10. **Airtable token scope**: the CRM token can technically write the whole base IRF (Airtable cannot
    restrict a token to tables); the application blocks the master. Residual risk accepted or token
    narrowed by the owner.

## 2. Environment variables (Production target, set only at release time)

SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, PRIVACY_POLICY_VERSION, NEWSLETTER_CONSENT_VERSION,
NEWSLETTER_TOKEN_SECRET, NEWSLETTER_CRON_SECRET and CRON_SECRET, NEWSLETTER_PUBLIC_URL =
https://italianrainforest.it, BREVO_API_KEY, BREVO_LIST_ID (7), BREVO_SIGNUP_LIST_ID (14),
BREVO_DOI_TEMPLATE_ID (11), BREVO_RADAR_WELCOME_TEMPLATE_ID (2), BREVO_SIGNUP_TEMPLATE_ID (10),
BREVO_WEBHOOK_SECRET, BREVO_SMTP_* (sender info@italianrainforest.org), INTERNAL_NOTIFICATION_EMAIL,
AIRTABLE_TOKEN / AIRTABLE_BASE_ID / AIRTABLE_TABLE / AIRTABLE_VIEW (read-only), AIRTABLE_SYNC_PAT,
AIRTABLE_SYNC_BASE_ID, AIRTABLE_USER_REQUESTS_TABLE_ID, AIRTABLE_NEWSLETTER_SUBSCRIBERS_TABLE_ID,
AIRTABLE_NEWSLETTER_UNSUBSCRIBERS_TABLE_ID, DATA_REFRESH_SECRET, the guard variables of §1.6.
**`NEWSLETTER_PUBLIC_URL=https://italianrainforest.it`** (Production) — it builds the double opt-in redirect
and the unsubscribe links of the welcome emails.
Production secrets are NEW values (not the Preview ones). `NEWSLETTER_PUBLIC_URL` is mandatory in every
deployed environment (Preview: the stable alias, set 2026-12-04): without it the double opt-in redirect
falls back outside the site and the confirmation never reaches `/api/newsletter/confirm`.

## 3. Backup

- Supabase (Free plan: no downloadable platform backup, PITR off): CSV export of the tables
  before the release (Dashboard → Table editor → Export), plus the catalog snapshot.
- Airtable: CSV export of the three CRM tables.
- Brevo: export of lists 7 and 14.
- Git: the release commit tagged (`release-YYYY-MM-DD`).

## 4. Release

1. Merge `preview/italianrainforest` → `main` (PR, review; no force-push).
2. Production deploy from `main`; verify the deployment sha = the merge commit.
3. Smoke test with the authorised test address only: `/it`, `/en`, embeds, `/api/players`, a download
   sign-up, RADAR form → DOI email received, reconciliation 200; then remove the test rows.

## 5. Monitoring

- Vercel runtime logs: `[newsletter:*]`, `[airtable:user-requests]`, `[signup]`, `[suggest]`,
  `[download]`, `[notify:*]` (codes only, no personal data).
- Supabase: rows with `brevo_sync_status = ERROR` / `airtable_sync_status = ERROR`,
  `cron.job_run_details`, `net._http_response` (status codes), `WELCOME_FAILED` with `ambiguous: true`.
- Brevo transactional logs (delivered / bounced) for templates 2, 10, 11.

## 6. Rollback

- Vercel: promote the previous Production deployment (instant, no rebuild).
- Integrations: `INTEGRATIONS_DISABLED=all` + redeploy (nothing leaves, Supabase keeps storing).
- Cron: `select cron.alter_job(<job id>, active := false);` (verify the id first).
- Brevo: deactivate templates 2 / 10 / 11 or the webhook if needed.
- Database: migrations are additive — no schema rollback; data stays.

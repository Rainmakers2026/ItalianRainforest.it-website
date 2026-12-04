# Production release procedure — italianrainforest.it (target launch 2026-12-15)

**Not executed.** Every step needs the owner's explicit approval at the time it is run. A Preview
check is not a Production authorisation. Follow the order below; each step has a check and a way
back (§10). Never print a secret: generate, paste into the target, store in the password manager.

## 0. State on 2026-12-04 (Preview, verified)

| Area | State |
|---|---|
| Public data | live view "IRF Public" → **1084 players** (0 startups, 0 inactive, 984 with logo, 954 geolocated), served live (`source: airtable`); monthly perimeter 2026-12 frozen on the same 1084 ids. The master value "FAMILY OFFICES / HOLDINGS" is accepted as FAMILY OFFICES (21) |
| Supabase | migrations 01–12 applied; cron job 1 `irf-reconcile` → Preview alias, active since 2026-12-04 17:02 UTC, every run 200 |
| Brevo | domain italianrainforest.org authenticated; sender id 2 "Italian Rainforest" `info@italianrainforest.org`; templates 2 / 10 / 11 active with that sender; lists 7 (RADAR) and 14 (SIGNUP) empty; webhook 2718348 → Preview, bearer = Preview secret |
| Airtable | CRM tables in base IRF; master refused by the application before any request |
| Real tests (only info@italianrainforest.org) | forms → Supabase → Airtable → Brevo SIGNUP → SIGNUP welcome → notifications: passed. RADAR: form → DOI → `/newsletter/confirmed` → SUBSCRIBED → welcome → `/newsletter/unsubscribe` → UNSUBSCRIBED (WEBSITE, list 7 only) → Airtable: passed (2026-12-04 20:10). All test data removed |
| Held in Supabase, never sent | QA rows, the unverifiable sign-up of 2026-12-03, a gmail.com RADAR sign-up made on the public Preview (2026-12-04 17:32 UTC) |

## 1. Go / no-go preconditions (owner)

1. **Privacy notice** approved by legal counsel; final `PRIVACY_POLICY_VERSION` / `NEWSLETTER_CONSENT_VERSION`
   (`draft-2026-11` is refused for Production). The privacy page leaves draft mode.
2. **Copy**: Brevo template 10 still says in its footer "Ricevi questa email perché ti sei iscritto a
   Rainforest Radar" (SIGNUP welcome) — owner wording. Templates 10 and 11 use Brevo's `{{ unsubscribe }}`
   (transactional blocklist of the sender: a recipient who clicks it no longer receives ANY transactional
   email from info@, including a later RADAR double opt-in) — decide: keep, remove, or a site link as in
   template 2. Never put `{{ unsubscribe }}` back in template 2 (real test 2026-12-04: it left the contact
   in list 7).
3. **Public data**: the IRF Public view passes `npm run data:live-check` ("OK — publishable").
4. **Airtable CRM token scope**: it can technically write the whole base IRF (Airtable cannot restrict a
   token to tables; the application blocks the master) — risk accepted or token narrowed.
5. **Backups** of §4 done.

## 2. Separation Preview / Production

One Supabase project and one Brevo account serve both environments, so exactly ONE environment
may act on real contacts:

| Concern | Preview after the launch | Production |
|---|---|---|
| Outbound gate | `INTEGRATIONS_DISABLED=all` (or allowlist = test address only) | `INTEGRATIONS_DISABLED` unset, allowlist empty |
| Internal notifications | `INTERNAL_NOTIFICATIONS_DISABLED=true` | `false` |
| Reconciliation cron | none (job repointed) | Supabase job → `https://italianrainforest.it/api/newsletter/reconcile` |
| Brevo webhook | none (webhook repointed) | `https://italianrainforest.it/api/newsletter/brevo-webhook` |
| Secrets | Preview values | NEW values (§3) |
| `NEWSLETTER_PUBLIC_URL` | stable Preview alias | `https://italianrainforest.it` |

Why: two reconcilers or two webhooks on the same rows would race (the lease lock and the
idempotency keys prevent duplicates, but the gates differ per environment). One cron, one
webhook, one open gate.

## 3. Production secrets (generate, never reuse Preview values)

Generate each value locally, paste it directly into Vercel, keep it in the password manager:

```
node -e "process.stdout.write(require('crypto').randomBytes(32).toString('base64url'))" | clip
vercel env add NEWSLETTER_TOKEN_SECRET production --scope rainmakers3     # paste, Enter
```

| Secret | Notes |
|---|---|
| `NEWSLETTER_TOKEN_SECRET` | signs DOI and unsubscribe links; rotating it invalidates every link already emailed — set once, rotate only on compromise |
| `NEWSLETTER_CRON_SECRET` | bearer of `/api/newsletter/reconcile`; the SAME value goes into Supabase Vault (§6 step 9) |
| `CRON_SECRET`, `DATA_REFRESH_SECRET` | bearer of `/api/data/refresh` (Vercel Cron sends `CRON_SECRET`) |
| `BREVO_WEBHOOK_SECRET` | ≥ 24 characters; the SAME value in the Brevo webhook "Token" field (§6 step 8) |
| `BREVO_API_KEY` | preferably a new key named "IRF Production" |
| `AIRTABLE_TOKEN` (read-only data) / `AIRTABLE_SYNC_PAT` (CRM write) | must differ (the site refuses equal tokens) |
| `SUPABASE_SERVICE_ROLE_KEY` | server only, never `NEXT_PUBLIC_` |

## 4. Backup (T-1 and right before the launch)

- Supabase (Free plan: no platform backup, PITR off): CSV export of `newsletter_subscribers`,
  `newsletter_consent_events`, `download_registrations`, `sharing_is_caring_registrations`,
  `database_update_requests`, `signup_welcome_emails` (Dashboard → Table editor → Export).
- Airtable: CSV of the three CRM tables. Brevo: export of lists 7 and 14; templates 2 / 10 / 11 are
  saved automatically by `brevo:launch-links --apply`.
- Git: tag the release commit `release-2026-12-15`.

## 5. Environment variables (Vercel → Production)

`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `PRIVACY_POLICY_VERSION`, `NEWSLETTER_CONSENT_VERSION`,
**`NEWSLETTER_PUBLIC_URL=https://italianrainforest.it`** (DOI redirect + unsubscribe links — without it the
confirmation never reaches the site), `NEXT_PUBLIC_SITE_URL=https://italianrainforest.it`,
`NEWSLETTER_TOKEN_SECRET`, `NEWSLETTER_CRON_SECRET`, `CRON_SECRET`, `DATA_REFRESH_SECRET`,
`DATA_REVALIDATE_SECONDS=21600`, `BREVO_API_KEY`, `BREVO_WEBHOOK_SECRET`, `BREVO_SMTP_HOST`,
`BREVO_SMTP_PORT=587`, `BREVO_SMTP_USER`, `BREVO_SMTP_PASSWORD`, `BREVO_SMTP_FROM` (info@italianrainforest.org)
(lists 7 / 14 and templates 2 / 10 / 11 are constants in the code, not variables),
`INTERNAL_NOTIFICATION_EMAIL=info@italianrainforest.org`, `AIRTABLE_TOKEN`, `AIRTABLE_BASE_ID`,
`AIRTABLE_TABLE`, `AIRTABLE_VIEW` (read-only data), `AIRTABLE_SYNC_PAT`, `AIRTABLE_SYNC_BASE_ID`,
`AIRTABLE_USER_REQUESTS_TABLE_ID`, `AIRTABLE_NEWSLETTER_SUBSCRIBERS_TABLE_ID`,
`AIRTABLE_NEWSLETTER_UNSUBSCRIBERS_TABLE_ID`, `EXPORT_COLUMNS=public`.
Guard at first deploy: `INTEGRATIONS_DISABLED=all`, `NEWSLETTER_WELCOME_ENABLED=false`,
`SIGNUP_WELCOME_ENABLED=false`, `INTERNAL_NOTIFICATIONS_DISABLED=true` (opened in §6 step 6).
Compare names with `vercel env ls preview` (same set, Production values).

## 6. Launch day (in this order)

1. **Freeze**: no Airtable master edits during the release; `npm run data:live-check` OK.
2. **Backup** (§4).
3. **Merge** `preview/italianrainforest` → `main` (pull request, review, no force-push). Production deploy
   from `main`; check that the deployment sha = the merge commit and that it runs with the closed guard (§5).
4. **Domain**: Vercel → project → Domains → add `italianrainforest.it` (+ `www` redirect); the owner sets the
   DNS records Vercel shows at the registrar (separate approval — DNS is never changed by Claude). Wait
   for the certificate; `https://italianrainforest.it/it` answers 200.
5. **Public smoke test** (integrations still closed): `/it`, `/en`, map, database, filters, infographic,
   FAQ numbers, embeds, `/api/players` (count = live check, 0 startups, no reserved field), robots /
   sitemap with the official domain, `/it/privacy` final text.
6. **Open the gate** (Production only): `INTEGRATIONS_SYNC_NOT_BEFORE` = now (UTC, ISO), `INTEGRATIONS_DISABLED`
   removed, `NEWSLETTER_WELCOME_ENABLED=true` + `NEWSLETTER_WELCOME_ACTIVE_FROM` = now,
   `SIGNUP_WELCOME_ENABLED=true` + `SIGNUP_WELCOME_ACTIVE_FROM` = now, `INTERNAL_NOTIFICATIONS_DISABLED=false`;
   redeploy. Every row created before "now" (QA, held real rows, Preview tests) is never sent.
7. **Brevo template links**: `npm run brevo:launch-links` (dry run: template 2 has 2 Preview links), then
   `npm run brevo:launch-links -- --apply --backup-dir=C:/Users/charl/ItalianRainforest-data/brevo-launch`.
   Only templates 2 / 10 / 11, only the link origin. Not before step 4 works (no link to a site not live).
8. **Webhook**: Brevo → Settings → Webhooks → 2718348 (marketing, `unsubscribed`): URL
   `https://italianrainforest.it/api/newsletter/brevo-webhook`, authentication Token = Production
   `BREVO_WEBHOOK_SECRET`. Do not create a second IRF webhook. Never touch 2717970 (Rainmakers).
   Check: a POST with a wrong token → 401.
9. **Reconciliation cron** (Supabase SQL, verify the job id first — `select jobid, jobname from cron.job`):
   ```
   select vault.update_secret((select id from vault.secrets where name = 'irf_reconcile_bearer'),
                              '<Production NEWSLETTER_CRON_SECRET>', 'irf_reconcile_bearer', 'IRF reconcile (Production)');
   select cron.alter_job(job_id := <id>, command := $job$
     select net.http_get(url := 'https://italianrainforest.it/api/newsletter/reconcile',
       headers := jsonb_build_object('Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'irf_reconcile_bearer')),
       timeout_milliseconds := 55000);
   $job$);
   ```
   Check the next two runs: `cron.job_run_details` succeeded, `net._http_response` 200.
10. **Close the Preview**: `INTEGRATIONS_DISABLED=all`, `INTERNAL_NOTIFICATIONS_DISABLED=true` on Preview,
    redeploy the Preview (it keeps working for visual review, nothing leaves).
11. **Monthly database sync** (already configured, unchanged): Vercel Cron `0 3 1 * *` → `/api/data/refresh`
    (Production only, `CRON_SECRET`); GitHub Actions `monthly-data-sync.yml` opens the data pull request;
    first ordinary run 2027-01-01.
12. **Final real test** with the authorised address only (info@italianrainforest.org): RADAR form → DOI →
    `https://italianrainforest.it/it/newsletter/confirmed` → welcome (once) → "Unsubscribe" →
    `/it/newsletter/unsubscribe` → confirm; one download sign-up; one update request. Check Supabase,
    Airtable (USERS REQUESTS / SUBSCRIBED / UNSUBSCRIBED), Brevo lists 7 / 14, one internal notification
    per submission (none from the Preview). Then delete only these test rows / records / the test contact
    if it did not exist before, and restore list memberships.

## 7. No double notifications, no double webhooks

- One webhook (2718348) and one cron job, both on Production (steps 8–9); the Preview gate closed (step 10).
- Every submission carries a browser `request_id` (unique): retries never create rows or emails twice.
- Welcome emails: atomic claim, at most one per consent cycle; Brevo POSTs are never retried blindly.
- Webhook events deduplicated by `external_event_id`; stale events ignored.
- Internal notifications only for a NEW stored submission; on Preview only for allowlisted submitters.

## 8. Real contacts and backlog

- `INTEGRATIONS_SYNC_NOT_BEFORE` = go-live time: nothing created before it is synced or emailed.
- Welcome `*_ACTIVE_FROM` = go-live time: never retroactive.
- QA addresses `test-irf-qa+…@example.com` never leave. UNSUBSCRIBED / BLOCKED contacts are never reactivated.
- Never import historical contacts; never touch GOCCE or Rainmakers lists, templates, automations.

## 9. Monitoring (first week)

- Vercel runtime logs: `[newsletter:*]`, `[airtable:user-requests]`, `[signup]`, `[suggest]`, `[download]`,
  `[notify:*]` (codes only).
- Supabase: `brevo_sync_status = 'ERROR'` / `airtable_sync_status = 'ERROR'`, `WELCOME_FAILED` with
  `ambiguous: true`, `cron.job_run_details`, `net._http_response`.
- Brevo transactional logs for templates 2 / 10 / 11 (delivered / bounced / blocked).

## 10. Rollback

- Site: Vercel → promote the previous Production deployment (instant).
- Integrations: `INTEGRATIONS_DISABLED=all` + redeploy (nothing leaves; Supabase keeps storing).
- Cron: `select cron.alter_job(job_id := <id>, active := false);`
- Webhook: point 2718348 back to the Preview or disable it in the Brevo UI.
- Templates: restore from the `--backup-dir` JSON (`htmlContent`) with a PUT, or edit in the Brevo UI.
- Domain: remove it from the project (the owner restores the previous DNS).
- Database: migrations are additive — no schema rollback; data stays.

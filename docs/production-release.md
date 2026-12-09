# Production release procedure — italianrainforest.org (target launch 2026-12-15)

**Not executed.** Every step needs the owner's explicit approval at the time it is run. A Preview
check is not a Production authorisation. Follow the order below; each step has a check and a way
back (§10). Never print a secret: generate, paste into the target, store in the password manager.
The short version is the checklist in §15.

## 0. State on 2026-12-04 (Preview, frozen)

| Area                                         | State                                                                                                                                                                                                                                                                                                                                                                       |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Public data                                  | live view "IRF Public" → **1084 players** (0 startups, 0 inactive, 984 with logo, 954 geolocated), served live; monthly perimeter 2026-12 = the same 1084 ids. Public label **FAMILY OFFICES / HOLDINGS** (21), as in the master; older values FAMILY OFFICES / FAMILY OFFICE map to it, filter key `family-office` unchanged (old links keep working)                      |
| Supabase                                     | migrations 01–12 applied; cron job 1 `irf-reconcile` → Preview alias, every run 200                                                                                                                                                                                                                                                                                         |
| Brevo                                        | domain italianrainforest.org authenticated; sender id 2 "Italian Rainforest" `info@italianrainforest.org`; templates 2 / 10 / 11 active with that sender; lists 7 (RADAR) and 14 (SIGNUP) empty; webhook 2718348 → Preview, bearer = Preview secret; contact attribute `IRF_UNSUBSCRIBE_URL`                                                                                |
| Templates (2026-12-04)                       | 10: preheader + heading "Benvenuto nella community di Italian Rainforest", service footer (no Rainforest Radar wording), no `{{ unsubscribe }}`. 11: preheader, footer "without your confirmation you will not be subscribed", no `{{ unsubscribe }}`, tag `optin`. 2: site unsubscribe link. Backups: `C:/Users/charl/ItalianRainforest-data/brevo-templates-2026-12-04*/` |
| Airtable                                     | CRM tables in base IRF; master refused by the application before any request (§13)                                                                                                                                                                                                                                                                                          |
| Real tests (only info@italianrainforest.org) | forms → Supabase → Airtable → Brevo SIGNUP → SIGNUP welcome → notifications: passed. RADAR T06 (DOI → `/newsletter/confirmed` → SUBSCRIBED → welcome → Airtable) and T07 (welcome link → `/newsletter/unsubscribe` → UNSUBSCRIBED WEBSITE, list 7 only → Airtable): passed 2026-12-04 20:10. Test data removed                                                              |
| Webhook (real test 2026-12-04, §11)          | Brevo campaign unsubscribe → blocklist → webhook 2718348 delivered and authenticated, recorded once, Airtable reconciled; status change by the webhook alone: simulated only                                                                                                                                                                                                |
| Held, never sent                             | QA rows, the unverifiable sign-up of 2026-12-03, a real gmail.com sign-up from the public Preview (§12)                                                                                                                                                                                                                                                                     |

**Google Docs copy sync (2026-12-08):** implemented and tested locally (`docs/google-docs-copy-sync.md`), **not
activated**. There is no secret, no scheduler and no workflow on `main`.

- It is not a launch prerequisite. Activating it is a separate owner approval (§11 of that document).
- A merge into the Preview branch never triggers Production.
- Permanent Preview URL: `https://italianrainforest-preview.vercel.app` (active, `docs/preview-url.md`).
- Its PRs target `preview/italianrainforest`; Production still follows this procedure.

### 0.1 Verification status (single reference)

| Status                                                                     | Item                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **REAL TEST PASSED** (info@ only, Preview)                                 | form registrations → Supabase → Airtable USERS REQUESTS → Brevo SIGNUP list → SIGNUP welcome → internal notification · RADAR double opt-in → `/newsletter/confirmed` → SUBSCRIBED (Supabase, Airtable, Brevo list 7) → one welcome · welcome-email site link → `/newsletter/unsubscribe` → UNSUBSCRIBED WEBSITE, list 7 only, no blocklist, Airtable UNSUBSCRIBED (T07 + 3 times on 2026-12-04) · re-subscription opens a new double opt-in · `IRF_UNSUBSCRIBE_URL` stored on the Brevo contact · test campaign to the test contact only (list re-checked) · Brevo standard campaign link → account-wide marketing blocklist, out of list 7, transactional blocklist untouched · Brevo → webhook 2718348 delivery + bearer authentication, event recorded once · Rainmakers lists / templates / webhook unchanged · cleanup back to baseline |
| **SIMULATED TEST ONLY** (mocks, every test run)                            | webhook alone turning SUBSCRIBED into UNSUBSCRIBED (channel BREVO) · click on the campaign's list-only link (`IRF_UNSUBSCRIBE_URL`; same page as the real T07 path) · webhook batched / duplicate / stale / other-list / no-list events · Brevo / Airtable failures and retries · reconciliation lease · consent-based cut-off (`latestConsentAt`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| **LOCAL TEST ONLY** (unit + e2e on a local production build, not deployed) | native short links `/r/<slug>` (`docs/native-url-shortener.md`): `/r/map`, `/r/db`, `/r/news`, `/r/radar` → 307 in the visitor language, destination 200 with its section, unknown slug 404, no cookie; channel variants with UTM verified on a local server (TEST slugs, removed)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| **STILL TO VERIFY**                                                        | (on request) last webhook cycle (§11; check first why campaign 16 was suspended) · everything on Production: domain + certificate, template links after `brevo:launch-links`, webhook and cron on the official URL, final real test (§6) · Airtable table permissions with a technical user (`docs/airtable-technical-user.md`, not executed) · privacy notice and consents approved by counsel (`docs/privacy-legal-dossier.md`, not approved)                                                                                                                                                                                                                                                                                                                                                                                              |

**Preview frozen on 2026-12-04** (owner instruction): no code, configuration or infrastructure change, no Brevo test
campaign, no merge to `main`, no Production activation and no external operation without explicit authorisation.
The Preview protections stay as they are (outbound gate open only for the allowlisted test address; QA addresses
never leave); real Preview sign-ups stay quarantined (§12). Resumed only on the owner's request: last webhook test,
Airtable technical user, coordinated rotation of the Rainmakers webhook secret, approved privacy texts, Production
secrets, official launch procedure.

## 1. Go / no-go preconditions (owner)

1. **Privacy notice** approved by legal counsel; final `PRIVACY_POLICY_VERSION` / `NEWSLETTER_CONSENT_VERSION`
   (`draft-2026-11` is refused for Production). The privacy page leaves draft mode. The SIGNUP welcome
   footer names `info@italianrainforest.org` for data requests / objections: the notice must say the same.
   Material for counsel: `docs/privacy-legal-dossier.md` (texts, flows, retention, cookies, open questions).
   **BLOCKING (2026-12-08): the notice must also cover the "Diventa partner / Become a partner" requests**
   (purpose, data: name, surname, email, organisation, optional role / website / phone, message, language;
   recipients: Supabase `partner_requests`, Airtable IRF - USERS REQUESTS, internal notification to
   info@italianrainforest.org; retention). Without it the partner form does not go to Production.
2. **Copy review** of the template 10 / 11 footers and of the campaign footer (§14) — wording by Claude.
3. **Webhook**: real delivery + authentication passed (§11); optional last cycle for the webhook-only status change.
4. **Public data**: `npm run data:live-check` → "OK — publishable".
5. **Airtable CRM token risk** (§13): accepted, or reduced with a technical user (`docs/airtable-technical-user.md`).
6. **Backups** of §4 done.

## 2. Separation Preview / Production

One Supabase project and one Brevo account serve both environments, so exactly ONE environment
may act on real contacts:

| Concern                 | Preview after the launch               | Production                                                                  |
| ----------------------- | -------------------------------------- | --------------------------------------------------------------------------- |
| Outbound gate           | `INTEGRATIONS_DISABLED=all`            | `INTEGRATIONS_DISABLED` unset, allowlist empty                              |
| Internal notifications  | `INTERNAL_NOTIFICATIONS_DISABLED=true` | `false`                                                                     |
| Reconciliation cron     | none (job repointed)                   | Supabase job → `https://www.italianrainforest.org/api/newsletter/reconcile` |
| Brevo webhook           | none (webhook repointed)               | `https://www.italianrainforest.org/api/newsletter/brevo-webhook`            |
| Secrets                 | Preview values                         | NEW values (§3)                                                             |
| `NEWSLETTER_PUBLIC_URL` | stable Preview alias                   | `https://www.italianrainforest.org`                                         |

Two reconcilers or two webhooks on the same rows would race (lease lock and idempotency keys
prevent duplicates, but the gates differ per environment): one cron, one webhook, one open gate.

## 3. Production secrets (generate, never reuse Preview values)

```
node -e "process.stdout.write(require('crypto').randomBytes(32).toString('base64url'))" | clip
vercel env add NEWSLETTER_TOKEN_SECRET production --scope rainmakers3     # paste, Enter
```

| Secret                                                              | Notes                                                                                                                                                                             |
| ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NEWSLETTER_TOKEN_SECRET`                                           | signs DOI and unsubscribe links (also the `IRF_UNSUBSCRIBE_URL` stored in Brevo); rotating it invalidates every link already sent or stored — set once, rotate only on compromise |
| `NEWSLETTER_CRON_SECRET`                                            | bearer of `/api/newsletter/reconcile`; the SAME value goes into Supabase Vault (§6 step 9)                                                                                        |
| `CRON_SECRET`, `DATA_REFRESH_SECRET`                                | bearer of `/api/data/refresh` (Vercel Cron sends `CRON_SECRET`)                                                                                                                   |
| `BREVO_WEBHOOK_SECRET`                                              | ≥ 24 characters; the SAME value in the Brevo webhook "Token" field (§6 step 8)                                                                                                    |
| `BREVO_API_KEY`                                                     | preferably a new key named "IRF Production"                                                                                                                                       |
| `AIRTABLE_TOKEN` (read-only data) / `AIRTABLE_SYNC_PAT` (CRM write) | must differ (the site refuses equal tokens)                                                                                                                                       |
| `SUPABASE_SERVICE_ROLE_KEY`, `BREVO_SMTP_PASSWORD`                  | server only, never `NEXT_PUBLIC_`                                                                                                                                                 |

## 4. Backup (T-1 and right before the launch)

- Supabase (Free plan: no platform backup, PITR off): CSV export of `newsletter_subscribers`,
  `newsletter_consent_events`, `download_registrations`, `sharing_is_caring_registrations`,
  `database_update_requests`, `signup_welcome_emails` (Dashboard → Table editor → Export).
- Airtable: CSV of the three CRM tables. Brevo: export of lists 7 and 14; templates 2 / 10 / 11 are
  saved by `brevo:launch-links --apply`.
- Git: tag the release commit `release-2026-12-15`.

## 5. Environment variables (Vercel → Production)

Start from the Preview set (`vercel env ls preview --scope rainmakers3`, names only) and give
each its Production value:

- Data: `AIRTABLE_TOKEN`, `AIRTABLE_BASE_ID`, `AIRTABLE_TABLE`, `AIRTABLE_VIEW`, `DATA_REVALIDATE_SECONDS=21600`,
  `DATA_REFRESH_SECRET`, `CRON_SECRET`, `EXPORT_COLUMNS=public`, `NEXT_PUBLIC_SITE_URL=https://www.italianrainforest.org`.
- Supabase / consent: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `PRIVACY_POLICY_VERSION`, `NEWSLETTER_CONSENT_VERSION`.
- Newsletter: **`NEWSLETTER_PUBLIC_URL=https://www.italianrainforest.org`** (DOI redirect, unsubscribe links,
  `IRF_UNSUBSCRIBE_URL` — without it the confirmation never reaches the site), `NEWSLETTER_TOKEN_SECRET`,
  `NEWSLETTER_CRON_SECRET`.
- Brevo: `BREVO_API_KEY`, `BREVO_LIST_ID=7`, `BREVO_SIGNUP_LIST_ID=14`, `BREVO_DOI_TEMPLATE_ID=11`,
  `BREVO_RADAR_WELCOME_TEMPLATE_ID=2` (or `_IT` / `_EN`), `BREVO_SIGNUP_TEMPLATE_ID=10`, `BREVO_WEBHOOK_SECRET`,
  `BREVO_CONTACT_ATTRIBUTES` (as Preview; `IRF_UNSUBSCRIBE_URL` is always added by the code),
  `BREVO_SMTP_HOST`, `BREVO_SMTP_PORT=587`, `BREVO_SMTP_USER`, `BREVO_SMTP_PASSWORD`, `BREVO_SMTP_FROM`,
  `INTERNAL_NOTIFICATION_EMAIL=info@italianrainforest.org`.
- Airtable CRM: `AIRTABLE_SYNC_PAT`, `AIRTABLE_SYNC_BASE_ID`, `AIRTABLE_USER_REQUESTS_TABLE_ID`,
  `AIRTABLE_NEWSLETTER_SUBSCRIBERS_TABLE_ID`, `AIRTABLE_NEWSLETTER_UNSUBSCRIBERS_TABLE_ID`.
- Guard at first deploy: `INTEGRATIONS_DISABLED=all`, `NEWSLETTER_WELCOME_ENABLED=false`,
  `SIGNUP_WELCOME_ENABLED=false`, `INTERNAL_NOTIFICATIONS_DISABLED=true` (opened in §6 step 10, after approval).

## 6. Launch day (in this order)

Principle: everything real contacts could touch (domain, links, webhook, cron) is switched to
Production and verified **while the Production gate is still closed**; the Preview is closed
before Production opens; the gate opens only after the owner's explicit approval (step 10).

1. **Freeze**: no Airtable master edits during the release; `npm run data:live-check` OK.
2. **Backup** (§4) + tag.
3. **Merge** `preview/italianrainforest` → `main` (pull request, review, no force-push). Production deploy
   from `main`; deployment sha = the merge commit; guard closed (§5: `INTEGRATIONS_DISABLED=all`,
   welcomes off, notifications off).
   **Vercel (2026-12-08):** the Ignored Build Step is "Only build pre-production" (`exit 0` = skip when `VERCEL_ENV` is
   not `preview`), and Git deployments are disabled. A Production build therefore needs a deliberate step: the owner
   changes the Ignored Build Step for the launch, or confirms that the CLI `vercel deploy --prod` is not filtered by it.
   Either way: READY, deployment sha = merge commit; never a Production build by accident.
4. **Domain**: Vercel → project → Domains → add `www.italianrainforest.org` (canonical) and `italianrainforest.org` (308 → `www`); the owner sets the
   DNS records Vercel shows at the registrar (separate approval — DNS is never changed by Claude). Wait
   for the certificate. Check: `https://www.italianrainforest.org/it` 200, `/api/newsletter/confirm` and
   `/it/newsletter/unsubscribe` reachable (invalid-link pages), HTTPS valid.
5. **Public smoke test** (integrations closed): `/it`, `/en`, map, database, filters (FAMILY OFFICES /
   HOLDINGS = 21), infographic, FAQ numbers, embeds, `/api/players` (count = live check, 0 startups, no
   reserved field), robots / sitemap with the official domain, `/it/privacy` final text; short links
   `npm run shortlink -- verify --all --origin https://www.italianrainforest.org` (307 → page 200, UTM kept,
   unknown slug 404; links become usable / distributed only with this Production check).
6. **Close the Preview** (no overlap): Preview env `INTEGRATIONS_DISABLED=all`,
   `INTERNAL_NOTIFICATIONS_DISABLED=true`, welcome flags `false`; redeploy the Preview alias. From here
   no environment sends anything.
7. **Brevo template links** (before any real contact can receive an email):
   `npm run brevo:launch-links` (dry run: template 2 has 2 Preview links), then
   `npm run brevo:launch-links -- --apply --backup-dir=C:/Users/charl/ItalianRainforest-data/brevo-launch`.
   Only templates 2 / 10 / 11, only the link origin. Check: dry run again → 0 Preview links.
8. **Webhook**: Brevo → Settings → Webhooks → 2718348 (marketing, `unsubscribed`): URL
   `https://www.italianrainforest.org/api/newsletter/brevo-webhook`, authentication Token = Production
   `BREVO_WEBHOOK_SECRET`. No second IRF webhook. Never touch 2717970 (Rainmakers).
   Check: POST without / with a wrong token → 401; `GET /v3/webhooks?type=marketing` shows the new URL.
9. **Reconciliation cron** (Supabase SQL, verify the job id first — `select jobid, jobname from cron.job`):
   ```
   select vault.update_secret((select id from vault.secrets where name = 'irf_reconcile_bearer'),
                              '<Production NEWSLETTER_CRON_SECRET>', 'irf_reconcile_bearer', 'IRF reconcile (Production)');
   select cron.alter_job(job_id := <id>, command := $job$
     select net.http_get(url := 'https://www.italianrainforest.org/api/newsletter/reconcile',
       headers := jsonb_build_object('Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'irf_reconcile_bearer')),
       timeout_milliseconds := 55000);
   $job$);
   ```
   Check the next two runs: `cron.job_run_details` succeeded, `net._http_response` 200 (with the gate
   closed the reconciliation answers 200 and does nothing).
10. **⛔ Owner approval, then open the gate** (Production only): `INTEGRATIONS_SYNC_NOT_BEFORE` = now (UTC,
    ISO), `INTEGRATIONS_DISABLED` removed, `NEWSLETTER_WELCOME_ENABLED=true` + `NEWSLETTER_WELCOME_ACTIVE_FROM`
    = now, `SIGNUP_WELCOME_ENABLED=true` + `SIGNUP_WELCOME_ACTIVE_FROM` = now, `INTERNAL_NOTIFICATIONS_DISABLED=false`;
    redeploy. Every consent / registration given before "now" (QA, held real rows, Preview tests) is never sent.
11. **Monthly database sync** (unchanged): Vercel Cron `0 3 1 * *` → `/api/data/refresh` (Production only,
    `CRON_SECRET`); GitHub Actions `monthly-data-sync.yml` opens the data pull request; first run 2027-01-01.
12. **Final real test** with the authorised address only (info@italianrainforest.org): RADAR form → DOI →
    `https://www.italianrainforest.org/it/newsletter/confirmed` → welcome (once) → "Unsubscribe" →
    `/it/newsletter/unsubscribe` → confirm; one download sign-up; one update request. Check Supabase,
    Airtable (USERS REQUESTS / SUBSCRIBED / UNSUBSCRIBED), Brevo lists 7 / 14, one internal notification
    per submission (none from the Preview). Then delete only these test rows / records / contact.
    If anything fails: rollback §10 (gate closed first).

## 7. No double notifications, no double webhooks

- One webhook (2718348) and one cron job, both on Production (steps 8–9); the Preview gate closed before (step 6).
- Every submission carries a browser `request_id` (unique): retries never create rows or emails twice.
- Welcome emails: atomic claim, at most one per consent cycle; Brevo POSTs are never retried blindly.
- Webhook events deduplicated by `external_event_id`; stale events ignored.
- Internal notifications only for a NEW stored submission; on Preview only for allowlisted submitters.

## 8. Real contacts and backlog

- `INTEGRATIONS_SYNC_NOT_BEFORE` = go-live time. For RADAR the gate compares it with the contact's
  **latest consent** (not the row creation): an old consent never leaves; a new consent given on the
  live site is served even if the row is older (same person, new double opt-in).
- Welcome `*_ACTIVE_FROM` = go-live time: never retroactive.
- QA addresses `test-irf-qa+…@example.com` never leave. UNSUBSCRIBED / BLOCKED never reactivated.
- Never import historical contacts; never touch GOCCE or Rainmakers lists, templates, automations.

## 9. Monitoring (first week)

- Vercel runtime logs: `[newsletter:*]`, `[airtable:user-requests]`, `[signup]`, `[suggest]`, `[download]`,
  `[notify:*]` (codes only).
- Supabase: `brevo_sync_status = 'ERROR'` / `airtable_sync_status = 'ERROR'`, `WELCOME_FAILED` with
  `ambiguous: true`, `cron.job_run_details`, `net._http_response`.
- Brevo transactional logs for templates 2 / 10 / 11 (delivered / bounced / blocked); transactional
  blocklist (`/v3/smtp/blockedContacts`) — a one-click `List-Unsubscribe` from a mail client lands there.

## 10. Rollback

- Site: Vercel → promote the previous Production deployment (instant).
- Integrations: `INTEGRATIONS_DISABLED=all` + redeploy (nothing leaves; Supabase keeps storing).
- Cron: `select cron.alter_job(job_id := <id>, active := false);`
- Webhook: point 2718348 back to the Preview or disable it in the Brevo UI.
- Templates: restore `htmlContent` from the backup JSON with a PUT, or edit in the Brevo UI.
- Domain: remove it from the project (the owner restores the previous DNS).
- Database: migrations are additive — no schema rollback; data stays.

## 11. Webhook test (real, before the launch, test contact only)

Brevo fires webhook 2718348 only for a **campaign** unsubscription, so the real test needs a
campaign. `npm run brevo:webhook-test` sends it to the RADAR list and refuses unless that list
contains exactly the authorised test contact (checked at creation and again immediately before
the send). Run it before the launch, while list 7 has no real subscriber. Locally the kill
switch of `.env.local` blocks it: prefix the commands with `INTEGRATIONS_DISABLED=none`.

1. Subscribe info@italianrainforest.org on the Preview (double opt-in, confirm). `npm run brevo:webhook-test` → "ready".
   **Do not touch the welcome email** (template 2) that arrives right after the confirmation: its unsubscribe
   link is the site link and unsubscribes before the campaign (this happened twice on 2026-12-04).
2. `npm run brevo:webhook-test -- create --brevo-only` → draft `[IRF TEST] webhook unsubscribe …` with a single
   link, Brevo's `{{ unsubscribe }}` (without `--brevo-only`: the real two-link campaign footer).
3. `npm run brevo:webhook-test -- send <id>`; wait for the campaign (not the welcome) and click its button.
4. Checks: Brevo contact `emailBlacklisted = true`, out of list 7, transactional blocklist unchanged; Supabase
   row UNSUBSCRIBED, channel BREVO, one event `brevo:unsubscribe:2718348:…`; Airtable record in UNSUBSCRIBED
   USERS, removed from SUBSCRIBED USERS.
5. Cleanup: delete the Brevo contact if it did not exist before (else `-- unblock`), the Supabase subscriber +
   events and the Airtable records. Sent / scheduled campaigns cannot be deleted in Brevo (403): they stay as
   `[IRF TEST]` records. The free plan refuses the campaign `tag` option (405): neither script sends it.

**Result of the real test (2026-12-04 20:38–21:00 UTC, info@ only, three cycles):**

- REAL TEST PASSED: double opt-in → SUBSCRIBED in Supabase, Airtable, Brevo list 7 (3 times); `IRF_UNSUBSCRIBE_URL`
  stored on the Brevo contact; campaign sent to the test contact only, with the list re-checked before each send;
  Brevo standard link (campaign 14, Brevo: 1 unsubscription) → account-wide **marketing** blocklist, contact removed
  from list 7, transactional blocklist untouched → Brevo delivered the event to webhook 2718348 (POST 20:51:46 UTC),
  bearer accepted, event recorded once (`brevo:unsubscribe:2718348:…`, outcome `already_inactive`); Airtable
  reconciled to UNSUBSCRIBED; Rainmakers lists / templates / webhook 2717970 identical before and after;
  re-subscription after an unsubscription opens a new double opt-in (status unchanged until the click).
- The contact had already been unsubscribed 3 s earlier through the welcome-email site link (T07 path, real
  again), so the webhook found it inactive. The transition SUBSCRIBED → UNSUBSCRIBED (channel BREVO) **by the
  webhook alone** is covered by the simulated tests only. Campaign 16 (single link) was suspended by Brevo with
  0 recipients (the contact had left list 7 ten seconds after scheduling) and never delivered. To complete it
  later: one more cycle following steps 1–5 (do not open the welcome email).
- The click on the campaign's list-only link (`IRF_UNSUBSCRIBE_URL`) was not exercised for real: the attribute is
  stored for real and points to the same site page tested in T07.

Simulated (mocks, every test run): webhook auth, batched / duplicate / stale / other-list / no-list events,
SUBSCRIBED → UNSUBSCRIBED (BREVO), list-only site unsubscription, Brevo failure + retry.

## 12. Real sign-up captured on the Preview (quarantined)

- Row `b6673f93…` (gmail.com), 2026-12-04 17:32 UTC, PENDING, two CONSENT_GIVEN events (the visitor
  retried: the Preview answered "unavailable" because the gate held the double opt-in), privacy
  version `draft-2026-11`, no double opt-in ever sent, not in Brevo, not in Airtable.
- It stays as it is: not deleted, not emailed, not moved. After the launch the cut-off (§8) keeps it held
  for ever, because its consent predates the go-live and was given under a draft privacy notice.
- If the same person subscribes on the live site, the new consent opens a normal double opt-in on the same
  row (final privacy version, original consent history kept). Nobody contacts them otherwise.
- Retention: delete it (subscriber + events) when the final privacy notice's retention period for
  unconfirmed sign-ups expires, or on request; owner decision, manual SQL, logged.

## 13. Airtable security — residual risk

- Personal access tokens are scoped per base, never per table (all plans). `AIRTABLE_SYNC_PAT` can therefore
  technically write every table of base IRF, including the master.
- In place: application allowlist of the three CRM tables (`assertWritableTable()`, master refused before any
  HTTP call); a separate read-only token for the data (`AIRTABLE_TOKEN`, refused if equal to the write
  token); secrets only in server env.
- Finer control available on Team / Business / Enterprise plans: **table editing permissions** (honoured by
  the API). Restrict editing of the master table to named collaborators, and create the CRM token from a
  dedicated collaborator who is not among them: the token then cannot modify the master even if the code
  were wrong. Cost: one extra seat. Owner decision; nothing moved, no base or table changed.
- Residual risk without it: a code defect or a leaked `AIRTABLE_SYNC_PAT` could alter the master. Mitigation:
  revoke and regenerate the token; Airtable record history / snapshots to restore.

## 14. Brevo copy changed on 2026-12-04 (for review)

- Template 10 footer: "Email di servizio inviata in seguito alla registrazione sul sito ItalianRainforest.it:
  non comporta l'iscrizione a Rainforest Radar né ad altre newsletter." (+ EN), then "Domande sui tuoi dati o
  richieste di non essere più contattato: info@italianrainforest.org". Preheader "Benvenuto nella community di
  Italian Rainforest".
- Template 11 footer: "Ricevi questa email perché con questo indirizzo è stata richiesta l'iscrizione a
  Rainforest Radar. Senza la tua conferma non verrai iscritto e non riceverai altre email." (+ EN), then
  "Assistenza: info@italianrainforest.org". Preheader "Conferma la tua iscrizione a Rainforest Radar".
- RADAR campaign footer (`campaignFooter()` in `src/lib/news.ts`): "Disiscriviti da Rainforest Radar (le altre
  comunicazioni non cambiano) · Disiscriviti da tutte le email marketing".

## 15. Final checklist — 15 December 2026

Before (owner):

- [ ] Privacy notice approved; final privacy / consent versions chosen
- [ ] Privacy notice covers the BECOME A PARTNER requests (blocking for the partner form, §1.1)
- [ ] Migration 14 (`partner_requests.environment`) run, then the code using it deployed (`docs/environment-separation.md` §1)
- [ ] Migration 15 (environment of every other module) run right after 14, then the code deployed (`docs/environment-separation.md` §8)
- [ ] Preview test lists / tables configured (`docs/environment-separation.md` §8.6); 4 undetermined legacy rows decided or left in quarantine
- [ ] Production cron `irf-reconcile-production` with its own Vault bearer (`docs/environment-separation.md` §7)
- [x] Vercel (owner, 2026-12-08, checked read-only): repository reconnected, Production branch `main`, Ignored Build Step "Only build pre-production", Production domains unchanged, `italianrainforest-preview.vercel.app` bound to `preview/italianrainforest` (`docs/preview-url.md`)
- [ ] Decide whether Git deployments stay disabled (today: every deploy is a CLI deploy) and how the Production build passes the Ignored Build Step (§6 step 3)
- [ ] Noindex: Preview deployments `noindex, nofollow` (meta + header), Production canonical host indexable (`tests/indexing.test.ts`)
- [ ] Template 10 / 11 footers and campaign footer approved (§14)
- [x] Webhook real delivery / authentication test passed and cleaned up (§11); optional extra cycle for the webhook-only status change
- [ ] Airtable token risk accepted or table editing permissions set (§13)
- [ ] Production secrets generated and stored (§3); Production variables set with the closed guard (§5)
- [ ] `npm run data:live-check` OK; lint, typecheck, unit, build, e2e green on the release commit

Launch day (in order, each with approval):

- [ ] Freeze + backups (§4) + tag
- [ ] Merge to `main`, Production deploy (guard closed)
- [ ] Domain + DNS (owner) + certificate; confirm / unsubscribe pages reachable
- [ ] Public smoke test (incl. `npm run shortlink -- verify --all` on `https://www.italianrainforest.org`; commit the recorded result)
- [ ] Preview closed (`INTEGRATIONS_DISABLED=all`, notifications and welcomes off)
- [ ] `brevo:launch-links -- --apply` (dry run afterwards: 0 Preview links)
- [ ] Webhook 2718348 → Production URL + Production token (401 check)
- [ ] Cron job → Production URL + Vault secret (two runs 200)
- [ ] ⛔ Explicit owner approval → gate opened with cut-off / activation dates = now, redeploy
- [ ] Final real test with info@ + cleanup
- [ ] Monitoring for one week (§9); rollback ready (§10)

# Preview / Production separation (shared Supabase, Brevo and Airtable)

Status 2026-12-08: **implemented locally, not deployed, migrations 14 and 15 NOT executed.**

Preview and Production share:
- **one** Supabase project (`qwdajoztlpisrzieziup`);
- **one** Brevo account (contacts are global per email address);
- **one** Airtable base (IRF `appvqTL4nbC6uzOQ6`).

The rule: a row or an external effect produced by one environment is never read, claimed, synced, retried, emailed,
notified or changed by the other. Rows of uncertain origin are never processed by anyone.

## 1. Model

- **`environment`** (`production` | `preview` | `development`) on every request table. It is set **only by the site
  server** from `VERCEL_ENV` (`src/lib/supabase/environment.ts`), in `insertOnce()` (`src/lib/supabase/store.ts`), the
  newsletter insert and the SIGNUP welcome claim.
  - A value sent by the browser is refused (`/api/partner`, strict schema) or dropped (`/api/signup`, `/api/suggest`,
    `/api/download`, `/api/newsletter`: unknown keys are stripped). The server value always wins.
  - Tested: `tests/environment-separation.test.ts`.
- Required for every new or updated row: `CHECK … NOT VALID`.
- Immutable once set: trigger.
- No default, no backfill.
- **`NULL` = quarantine.** No query of any environment matches it, and any UPDATE that does not classify the row fails
  on the check. Only the owner classifies a row, by hand.
- **Every** claim, sync, retry, reconciliation, notification and status write filters `environment = <current>`. Each
  module also re-checks the row's environment before any outbound call (`held`).

## 2. Migration 14 — `partner_requests` (prepared, NOT executed)

`supabase/sql/14_partner_requests_environment.sql`:
- one transaction;
- preconditions (13 applied, definitive structure);
- `SHARE ROW EXCLUSIVE` lock;
- column, checks, immutability trigger (function not executable by API roles), 2 queue indexes;
- final checks (RLS on, no policy, grants exactly `service_role` INSERT / SELECT / UPDATE): any failure rolls
  everything back;
- re-runnable (no-op);
- commented VERIFICATION 1–6 and ROLLBACK.

Live state re-checked read-only on 2026-12-08: no `environment` column anywhere, `partner_requests` 0 rows.

Local result (simulated, PGlite in-memory Postgres on a structure replica): **26/26**.

## 3. Migration 15 — every other module (prepared, NOT executed)

`supabase/sql/15_environment_separation.sql`, same model as 14, on these tables:

| Table | Module |
| --- | --- |
| `download_registrations` | complete / filtered database download, map PNG / PDF (REGISTRATION + EVENT) |
| `sharing_is_caring_registrations` | embed codes (REGISTRATION + EVENT) |
| `database_update_requests` | "Aggiorna il database" |
| `signup_welcome_emails` | SIGNUP welcome register |
| `newsletter_subscribers` | RAINFOREST RADAR, double opt-in, unsubscriptions |

`newsletter_consent_events` follows its subscriber (`subscriber_id`).

**Uniqueness per environment.** Each successor is created first; the old object is dropped after it.

| Before (live) | After |
| --- | --- |
| index `newsletter_subscribers_email_idx` on `lower(btrim(email))` | `newsletter_subscribers_env_email_key` on `(coalesce(environment,'legacy'), lower(btrim(email)))` |
| constraint `newsletter_subscribers_brevo_contact_id_key` | `newsletter_subscribers_env_brevo_contact_key` on `(coalesce(environment,'legacy'), brevo_contact_id)` |
| constraint `signup_welcome_emails_email_key` | `signup_welcome_emails_env_email_key` on `(coalesce(environment,'legacy'), lower(btrim(email)))` |

The same address can therefore hold one Preview row and one Production row. A Preview subscription, double opt-in or
unsubscription never touches the Production consent, and the reverse. Legacy rows stay unique among themselves.

This replaces the earlier "`doi_environment` per cycle" idea: with a single row, a Preview consent would have
overwritten the Production consent state.

**Locks.** `integration_locks_name_check` accepts `irf-reconcile` (kept: the deployed code uses it) plus
`irf-reconcile-production`, `-preview` and `-development`.

**Safety.**
- Non-destructive: no row changed or deleted, no column dropped.
- One transaction.
- Final checks compare RLS, policies and grants of every table with a snapshot taken at the start.
- Re-runnable.
- Live preconditions re-checked read-only on 2026-12-08: the object names above exist, `integration_locks_name_check`
  = `name = 'irf-reconcile'`.

**Rollback** R1–R3 (commented in the file). Prerequisite: first deploy a site version that does not use
`environment`. R2 deliberately **fails** if both environments already hold the same address: the owner decides by
hand which row to keep.

Local result (simulated, PGlite): **52/52**. Covered:
- 15 stops without 13 / 14, and changes nothing;
- runs on the replica; privileges unchanged; legacy rows NULL;
- re-run no-op;
- unknown or missing environment refused;
- same address and same Brevo contact in both environments accepted; a duplicate within one environment refused
  (case and spaces);
- welcome register per environment;
- immutability; legacy rows frozen; manual classification possible;
- lock names;
- atomicity (a failing final check rolls everything back);
- rollback refused with cross-environment duplicates, then succeeds without them; 15 re-applied after the rollback.

## 4. Code (local)

| Module | Scoped to the current environment |
| --- | --- |
| Stores (`store.ts`) | every insert (downloads, embeds, update requests, partner) |
| Airtable USERS REQUESTS (`user-requests-sync.ts`) | the 4 tables: after-submission sync, reconciliation, every status write, row re-check |
| Brevo SIGNUP (`signup-contacts-sync.ts`) | sync, reconciliation, writes, contact de-duplication (`knownContact`: only rows of the same environment), row re-check |
| SIGNUP welcome (`signup-welcome.ts`) | claim (insert with environment), SENT / RETRY / AMBIGUOUS writes, RETRY reconciliation and re-claim |
| RADAR (`newsletter/service.ts`) | `findByEmail`, `load` (signed links of another environment resolve to nothing → `invalid`), insert, every `patch`, every reconciliation queue, the webhook |
| Partner (`partner-notifications.ts`, `user-requests-sync.ts`) | as in migration 14 |
| Lock (`reconcile-lock.ts`) | `irf-reconcile-<environment>` |

**Lock fix.** A released lease is now set 1 s in the past. Before, a run starting in the same millisecond as the
release (`locked_until < now` false) was taken for a concurrent run and skipped.

This was the intermittent test: `tests/user-requests-sync.test.ts` › "Airtable down … ERROR + retry later" reconciles
twice in a row.

## 5. External targets (`src/lib/integrations/targets.ts`)

Separating Supabase is not enough. A Brevo contact is global per address, and Airtable tables are shared.

| Rule | Where |
| --- | --- |
| Brevo list **6 (GOCCE, Rainmakers) never**, in any environment | gate + Brevo client (`forbidden_list`) |
| Outside Production: never the production lists **7** (RADAR) and **14** (SIGNUP) | gate (row stays PENDING) + Brevo client |
| Outside Production: never the production CRM tables `tblFGREkyT3gpoW6p`, `tblMRZyQpeLFVW7ee`, `tblvsJE7InoUjWiBg` | gate + Airtable client (`forbidden_production_table`, before any request) |
| Outside Production: no shared contact attributes (FIRSTNAME, LASTNAME, LANGUAGE, SUPABASE_ID, SOURCE, SOURCE_FORM, IRF_UNSUBSCRIBE_URL) | Brevo client (double opt-in, SIGNUP upsert) |
| Exception: local development towards a **local mock** (tests / e2e) | `productionTargetsAllowed()` |

- `.env.local` holds the real production ids. Local development against the real hosts is therefore refused too.
- Fail closed: the Preview **as configured today** (production list / table ids) sends nothing to Brevo / Airtable even
  with the kill switch off. It needs its own test ids (§ 8).
- The welcome flows require their list to be allowed, so a Preview welcome needs a test list too.
- **Webhook.** Each deployment ignores events of lists that are not its own. A global blocklist / "unsubscribe from
  all" in Brevo affects the address in both environments: this is correct, because it is the person's choice. Each
  environment applies it to its own row (webhook or reconciliation step 4).
- **Internal notifications** stay as they are: `[TEST PREVIEW]` prefix, Preview only for allowlisted addresses, kill
  switch. The partner notification is tracked per environment.

## 6. Inventory of the 21 existing rows (read-only, 2026-12-08 — nothing classified, nothing changed)

All the rows below:
- were stored before the Production launch;
- have privacy version `draft-2026-11` and no UTM.

Production cannot have written them: the Production deployment has no Supabase variables, and its build is from
27/11, after the first rows. Preview vs local development **cannot be proved** (no host or deployment is recorded on
the rows), so **every row stays in quarantine (NULL)**.

QA = the fictitious `test-irf-qa+…@example.com` addresses, which never leave. Real addresses are masked.

| Table | ID (prefix) | Date (UTC) | Type | Address | Airtable / Brevo | Provable environment | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- |
| database_update_requests | 1 | 26/11 19:51 | request | QA | SKIPPED / SKIPPED | not Production; Preview or local | QA test run |
| download_registrations | b387aaac | 26/11 19:48 | REGISTRATION | QA | SKIPPED | not Production | QA test run |
| download_registrations | 92c88ea9, 173db599, c82f6617, 54a62714, 49ad728e, cd74c19d | 26/11 19:48–19:56 | EVENT ×6 | QA | SKIPPED | not Production | QA test run |
| download_registrations | 70948062, 4a4441ec | 02/12 09:47 | REGISTRATION ×2 | QA | SKIPPED | not Production | QA test run |
| download_registrations | 407e7dee | 03/12 15:17 | REGISTRATION | real (libero.it) | PENDING / PENDING | **undetermined** | Preview tested by a person, or local |
| download_registrations | 739f29ae | 03/12 15:17 | EVENT | same address | SKIPPED | **undetermined** | same as above |
| newsletter_subscribers | faafaad6 | 26/11 19:48 | DOWNLOAD_REGISTRATION, PENDING | QA | PENDING / PENDING | not Production | QA test run |
| newsletter_subscribers | e0afb4f7 | 26/11 19:51 | DATABASE_UPDATE_REQUEST, PENDING | QA | PENDING / PENDING | not Production | QA test run |
| newsletter_subscribers | 1f2647eb | 03/12 15:17 | DOWNLOAD_REGISTRATION, PENDING | real (libero.it) | PENDING / PENDING | **undetermined** | same person as 407e7dee |
| newsletter_subscribers | b6673f93 | 04/12 18:32 | NEWSLETTER_SIGNUP, PENDING | real (gmail.com) | PENDING / PENDING | **undetermined** | — |
| sharing_is_caring_registrations | a2f7d2bd (REG), c58f5ad9, 1910945b, 514615f9 (EVENT) | 26/11 | — | QA | SKIPPED | not Production | QA test run |
| sharing_is_caring_registrations | 5e5e0357 | 02/12 | REGISTRATION | QA | SKIPPED | not Production | QA test run |

Totals: 11 + 5 + 1 + 4 = 21. Also `newsletter_consent_events` 3 (they follow their subscriber), `signup_welcome_emails`
0, `partner_requests` 0, `integration_locks` 1 (`irf-reconcile`).

**Owner decision per row**, by hand, after 15. For example:

```sql
update public.download_registrations set environment = 'preview' where id = '<id>' and environment is null;
```

A row left NULL is never processed. The 3 real addresses never confirmed: their double opt-in was never requested.

## 7. Cron and lock per environment — transition without crossed or double processing

Today:
- one job, `cron.job` 1 `irf-reconcile`, `*/10`, towards the Preview branch alias; **left unchanged**;
- the Preview runs with `INTEGRATIONS_DISABLED=all`, so the reconciliation returns before any flow.

After the new code is deployed:
- the same job takes the lease `irf-reconcile-preview` and processes only `preview` rows;
- nothing to change in the cron.

At the Production launch (owner authorisation, not prepared as a migration file on purpose), a separate job with its
own bearer (Vault secret = Production `NEWSLETTER_CRON_SECRET`, different from the Preview one):

```sql
-- select vault.create_secret('<Production NEWSLETTER_CRON_SECRET>', 'irf_reconcile_bearer_production', 'IRF reconcile (Production)');
select cron.schedule('irf-reconcile-production', '*/10 * * * *', $job$
  select net.http_get(
    url := 'https://www.italianrainforest.org/api/newsletter/reconcile',
    headers := jsonb_build_object('Authorization', 'Bearer ' ||
      (select decrypted_secret from vault.decrypted_secrets where name = 'irf_reconcile_bearer_production')),
    timeout_milliseconds := 55000);
$job$);
```

Why nothing crosses:
- each job reaches its own deployment;
- each deployment uses its own lease;
- each deployment filters its own rows;
- a run never waits for the other environment's lease;
- the old shared name `irf-reconcile` is no longer taken by the new code.

## 8. Exact order of manual operations (each step needs the owner's authorisation)

0. **Backup** (prerequisite):
   - Supabase → Database → Backups: check the latest daily backup, or take a manual one / PITR point;
   - also export the 8 tables as CSV (`download_registrations`, `sharing_is_caring_registrations`,
     `database_update_requests`, `newsletter_subscribers`, `newsletter_consent_events`, `signup_welcome_emails`,
     `partner_requests`, `integration_locks`), kept outside the repository;
   - check that no real test is in progress.
1. Check that the Preview kill switch is still on (`INTEGRATIONS_DISABLED=all`, `INTERNAL_NOTIFICATIONS_DISABLED=true`).
2. SQL Editor: run **14** (whole file). Expected NOTICE: `partner_requests: 0 rows` and success. Then VERIFICATION
   1–6 of 14.
3. SQL Editor: run **15** (whole file). Expected NOTICEs with the row counts (11 / 5 / 1 / 4 / 0 …) and success. Then
   VERIFICATION 1–5 of 15:
   - 5 `environment` columns;
   - 21 rows NULL;
   - the 3 `*_env_*` indexes;
   - test 4 rolled back.
4. **Immediately after**, deploy the local code to the Preview (`preview/italianrainforest`).
   - Between 2 and 4, the deployed `93d8b63` cannot store any form on the Preview: it writes no `environment`, so
     every form answers 503 and nothing is half-stored.
   - Production has no Supabase, so it is not affected.
   - Keep this window short.
5. Verify the Preview:
   - READY, alias, 200 on `/it` and `/en`;
   - `X-Robots-Tag: noindex`;
   - one QA test per form: each row gets `environment = 'preview'`.
6. Vercel **Preview** configuration (names only; values never in Git). Before opening the kill switch, create by hand:
   - Brevo test lists `IRF TEST RADAR` and `IRF TEST SIGNUP`;
   - 3 Airtable test tables with the same fields as the production CRM tables. Allowed by the owner only: the code
     never creates tables.

   Then set:

   | Variable (Preview) | Value |
   | --- | --- |
   | `BREVO_LIST_ID` | id of the test RADAR list (≠ 7, ≠ 6) |
   | `BREVO_SIGNUP_LIST_ID` | id of the test SIGNUP list (≠ 14, ≠ 6) |
   | `AIRTABLE_USER_REQUESTS_TABLE_ID`, `AIRTABLE_NEWSLETTER_SUBSCRIBERS_TABLE_ID`, `AIRTABLE_NEWSLETTER_UNSUBSCRIBERS_TABLE_ID` | the 3 test tables |
   | `NEWSLETTER_TOKEN_SECRET`, `NEWSLETTER_CRON_SECRET` | different from Production |
   | `INTEGRATIONS_EMAIL_ALLOWLIST` | the test addresses only |

   Production keeps 7 / 14 / the 3 CRM tables, and gets the Supabase variables only at the launch.
7. Only then, if the owner wants real Preview tests: open the kill switch on the Preview (plan in the final report).
8. The legacy rows (§ 6) stay NULL unless the owner classifies them.

## 9. Tests

All simulated, no remote call.

| Area | File |
| --- | --- |
| Separation: same email in both environments, DOI, foreign links, unsubscriptions, webhook, reconciliation, legacy quarantine, targets, backstops, SIGNUP welcome per environment, per-environment lock | `tests/environment-separation.test.ts` (15) |
| Partner (14) | `tests/partner-requests.test.ts` |
| Mock enforcing 14 / 15 (required, immutable, per-environment unique keys, lock names) | `tests/support/supabase-mock.ts` |
| SQL 13 / 14 / 15 on a real Postgres engine (PGlite, in memory, structure replica of the live database) | scratchpad harness (not in the repository) |

## 10. Residual risks / blockers for Production

- 14 and 15 must be run, then the code deployed (§ 8).
- The Preview test lists and tables must exist before any real Preview test; until then the Preview sends nothing.
- The Production Supabase / Brevo / Airtable variables and the Production cron (§ 7) are needed at the launch.
- The 4 undetermined rows (3 real addresses) need an owner decision, or stay in quarantine for good.
- The privacy notice (partner requests) is still a legal blocker, as before.

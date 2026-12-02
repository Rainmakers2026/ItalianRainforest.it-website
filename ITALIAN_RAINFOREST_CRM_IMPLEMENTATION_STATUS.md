# Italian Rainforest — CRM implementation status (checkpoint)

Persistent checkpoint: read this first to resume. Architecture and rules:
`ITALIAN_RAINFOREST_CRM_INTEGRATIONS_AND_AUTOMATIONS.md`. Last update: 2026-12-02.

## Verified facts (by API / CLI, not assumed)

- Vercel project `prj_Hz2y1dGf8efRqmcYbLfXezWw50I6` (team rainmakers3); deploys are made with the
  Vercel CLI (pushes to GitHub do not trigger a build). Stable Preview link:
  `https://italian-rainforest-it-website-git-preview-it-8179d9-rainmakers3.vercel.app` (alias moved
  to each new Preview deployment). Production untouched (old deployment `pqd533g5g`).
- Supabase `qwdajoztlpisrzieziup`: MCP read-only. Migrations 01–05 applied; **06–11 not applied** (11 = referent of the update form: until it is applied the "Aggiorna il database" form answers 503).
  14 rows, all QA test records (`test-irf-qa+…@example.com`). RLS on, no policy. pg_cron / pg_net
  available, not installed. No Edge Functions.
- Airtable CRM token: valid, access to "IRF push da Supabase" only (permission create). Base id
  `appUNDlLcUVMhC31V` (lowercase l — docs and prompts with a capital I are wrong). Tables:
  IRF - USERS REQUESTS `tblEqAtJKrziauUJd`, NEWSLETTER SUBSCRIBED USERS `tblXKnrJbGj76bC91`,
  NEWSLETTER UNSUBSCRIBED USERS `tbliqTuOPeHqo3g87`. Field fixes needed (schema-check).
  The token was shown in a screenshot: to be rotated. **2026-12-02: the token in `.env.local` /
  Vercel Preview now sees no base at all (whoami OK, 0 bases, 403 on every table)**: rotated or
  permissions removed — the new token must be put in `AIRTABLE_SYNC_PAT` (both places).
- Brevo SMTP: login and STARTTLS verified (`verify()`, nothing sent). Sender / delivery not verified.
- Brevo API: **no `BREVO_API_KEY`** → lists, templates, senders, automations, GOCCE behaviour unknown.
- Master RAINMAKERS OS: **no read token** (the CRM token has no access to `appvqTL4nbC6uzOQ6`).

## Done (code + tests)

| Phase | Item | Evidence |
|---|---|---|
| 4 | Website → Supabase (5 forms, REGISTRATION / EVENT, idempotent `request_id`) | unit + e2e (mock) |
| 5 | 5 internal SMTP notifications | 14 tests (fake transport); **2026-12-02 real test (authorised): all 5 accepted by Brevo SMTP** (filtered, full, sharing end-to-end from the Preview; update and RADAR through the same module, their forms wait for migrations 06 / 11). **Active on Preview** (`INTERNAL_NOTIFICATIONS_DISABLED` removed). Inbox delivery to be confirmed by the team |
| 6–7 | Supabase → Airtable (user requests, newsletter) | tests (mock); real writes blocked by migrations + field fixes |
| 8 | Supabase → Brevo SIGNUP list (one contact per email) | tests (mock) |
| 9, 11 | RADAR double opt-in, Brevo list, Airtable, unsubscriptions (existing) | tests (mock) |
| 10 | Welcome SIGNUP (transactional, register `signup_welcome_emails`, once per email, RETRY / AMBIGUOUS) and welcome RADAR (single bilingual template supported) — both off by default | 5 + existing tests |
| 12 | Live master: type rules applied on the live path too (parity test: same types, same numbers, Eventi = 15); outage back-off | 3 tests |
| 14 | Editorial workflow Google Docs → NEWS + Brevo draft (`npm run news`), news list and article pages | 4 tests, CLI smoke test; real import needs a RADAR Doc link |
| 15 | Outbound gate, reconciliation (independent flows), Supabase Cron SQL | tests |

| 16 | Official English taxonomy (4 kinds, 20 PLAYER TYPEs, IT = EN names), applied to dataset, map, database, filters, infographic, ring chart, KPIs, FAQ; reconciliation `docs/taxonomy-reconciliation.md` | `tests/taxonomy.test.ts` (5) + full suite |

## Blocked (owner action)

1. Apply migrations 06 → 11 (SQL editor); Vault secret before 09. 11 is needed by the update form (referent fields).
2. `BREVO_API_KEY` in `.env.local`.
3. Rotate the Airtable CRM token; Airtable field fixes in the UI.
4. Read-only token for RAINMAKERS OS (+ `AIRTABLE_BASE_ID`, `AIRTABLE_TABLE`, `AIRTABLE_VIEW`,
   `DATA_REVALIDATE_SECONDS=21600` for the 6-hour refresh).
5. Test recipients (`INTEGRATIONS_EMAIL_ALLOWLIST`) and one cumulative authorization for real sends.
6. Sender `info@italianrainforest.org` authenticated in Brevo (DKIM / DMARC: needs the domain DNS).
7. Link of the RAINFOREST RADAR Google Doc (the reader opens documents by link, not folders).

## QA records to delete (exact ids, 2026-12-02 test)

```sql
delete from public.download_registrations where id in ('70948062-a385-4df5-bf33-7d57a9973c10', '4a4441ec-b0f4-472b-8db5-8e2995494cc5') and email like 'test-irf-qa+%@example.com';
delete from public.sharing_is_caring_registrations where id = '5e5e0357-531e-4cbe-9d62-05c5a63a3405' and email like 'test-irf-qa+%@example.com';
```

## Next step

Real tests once blockers 1–5 are done (one cumulative authorization), then the first RADAR
issue through `npm run news` with the Doc link.

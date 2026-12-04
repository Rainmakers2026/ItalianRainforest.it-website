# RAINFOREST RADAR — newsletter integration

Website → Supabase → Brevo → Airtable. Supabase is the single source of truth (identity,
consents, provenance, status, history, sync state). Brevo runs the double opt-in, the
welcome email, the campaigns and the unsubscriptions. Airtable gets a one-way copy for
consultation. Nothing is ever read back from Airtable into Supabase.

> Status (2026-11-26): code, migration and tests are ready; the integration is **not
> active**. Missing: migration 06 applied, Brevo and Airtable credentials / ids, the Brevo
> list-level unsubscription check (see "Blocking check: GOCCE isolation").

## 1. Entry points

| Entry point | Form | `source_form` | Newsletter consent |
|---|---|---|---|
| `#newsletter` section (IT / EN home) | `NewsletterForm` → `POST /api/newsletter` | `NEWSLETTER_SIGNUP` | **mandatory** (+ mandatory privacy acknowledgment) |
| Download database / map (sign-up gate) | `LeadGate` → `POST /api/signup` | `DOWNLOAD_REGISTRATION` | optional box |
| Sharing is caring — map / database embed | `LeadGate` → `POST /api/signup` | `EMBED_REQUEST` | optional box |
| Database update request | `UpdateForm` → `POST /api/suggest` | `DATABASE_UPDATE_REQUEST` | optional box |

The optional box never blocks the download, the embed code or the request. Later
downloads / embed copies (EVENT rows) never create or change a subscription.

## 2. Lifecycle

```
form ──► Supabase newsletter_subscribers: PENDING (+ CONSENT_GIVEN in the history)
     ──► Brevo POST /v3/contacts/doubleOptinConfirmation (RADAR list only) ── DOI_REQUESTED
          redirectionUrl = /api/newsletter/confirm?l=<it|en>&t=<HMAC(subscriber, cycle, expiry)>
click ──► Brevo adds the contact to the list and redirects to the signed link ── DOI_CLICKED
     ──► server checks GET /v3/contacts/{email}: in the RADAR list, not blocklisted
     ──► SUBSCRIBED, double_opt_in_confirmed ── DOI_CONFIRMED
     ──► 303 → /<locale>/newsletter/confirmed?t=<token>: the page reads the state from Supabase
          (success only for the verified confirmation of this cycle; "pending" re-runs the
          confirm route every 5 s, 6 times; invalid link → sign-up again). noindex, no-referrer.
     ──► welcome email (POST /v3/smtp/email, IT / EN template) once per cycle ── WELCOME_SENT
     ──► Airtable ISCRITTI ALLA NEWSLETTER (upsert on SUPABASE ID)
welcome link {{ params.UNSUBSCRIBE_URL }} ──► /<locale>/newsletter/unsubscribe (opening changes nothing)
     ──► "Confirm" (POST /api/newsletter/unsubscribe) ──► UNSUBSCRIBED (channel WEBSITE)
     ──► Airtable DISISCRITTI ──► removed from the RADAR list only (never the blocklist; retried by the cron)
Brevo "unsubscribe" webhook (bearer token) ──► UNSUBSCRIBED (channel BREVO) ── UNSUBSCRIBED
     ──► Airtable DISISCRITTI DALLA NEWSLETTER (upsert, verified) ──► removed from ISCRITTI
```

Why a signed link: the Brevo docs do not state that a double opt-in confirmation fires the
`listAddition` webhook, nor when the contact joins the list. The signed `redirectionUrl`
(documented, per request) plus the documented contact API give a verifiable confirmation.
If the contact is not visible in the list at click time, the subscription stays PENDING and
the reconciliation confirms it later (it never confirms without a click on that cycle).

### Rules (deduplication, re-subscription)

- One row per normalised email (unique `lower(trim(email))`); Airtable key = `SUPABASE ID`.
- New contact → PENDING. Only a verified confirmation → SUBSCRIBED.
- A known PENDING address: same answer, no second email within 2 minutes.
- A SUBSCRIBED address submitting again: same answer, no email, no welcome; the new consent
  is recorded in the history, the original one is never overwritten.
- UNSUBSCRIBED + a new explicit consent (dedicated form or optional box) = voluntary
  re-subscription REQUEST: a new double opt-in cycle, the status stays UNSUBSCRIBED until
  the new confirmation; old links stop working. After the confirmation: ISCRITTI upsert,
  then removal from DISISCRITTI, new welcome (new cycle).
- BLOCKED: never reactivated; same answer, no email (BLOCKED_ATTEMPT in the history).
- The answer never reveals whether an address is known. Trade-off to confirm: for an
  already subscribed or blocked address "check your inbox" is shown although no email is
  sent (alternative: a neutral message for everyone, which reveals nothing either).
- A manual edit in Airtable can never reactivate a contact (one-way sync).

### Idempotency, retries, ordering

- Form submissions: browser `requestId` → `newsletter_consent_events.request_id` (unique).
- Webhook events: `external_event_id` (unique) — duplicates are ignored.
- Out of order: an event older than `status_changed_at` is recorded as `EVENT_IGNORED`.
- Welcome: atomic claim on `welcome_claimed_at` (reset only when a new cycle starts).
- Brevo / Airtable failures: `*_sync_status = ERROR`, error code, attempts, next attempt
  (5, 20, 80 min … 24 h). Short in-request retries on 429 / 5xx.
- Logs: service + table + HTTP / error code only — never an email, a name or a key.

## 3. Supabase

Migration `supabase/sql/06_rainforest_radar.sql` (additive, not applied automatically).

`newsletter_subscribers` — existing columns kept; added: `privacy_acknowledged`,
`privacy_acknowledged_at`, `page_path`, `page_section`, `cta`, `utm` (first-touch
provenance), `doi_cycle_id`, `doi_requested_at`, `doi_clicked_at`, `welcome_claimed_at`,
`welcome_sent_at`, `welcome_message_id`, `status_changed_at`, `unsubscribe_channel`
(BREVO / WEBSITE / MANUAL), `unsubscribe_reason`, `brevo_next_attempt_at`,
`airtable_subscriber_record_id`, `airtable_unsubscriber_record_id`, `airtable_sync_status`,
`airtable_synced_at`, `airtable_sync_error`, `airtable_sync_attempts`,
`airtable_next_attempt_at`. `newsletter_name` → `RAINFOREST RADAR` (one newsletter).

`newsletter_consent_events` (new, append-only): every consent (text shown, versions,
privacy acknowledgment, provenance, UTM), every double opt-in step, welcome, revocation
(channel, reason), ignored / stale events. RLS on, no policy, `service_role` SELECT + INSERT
only. Erasure of a person: deleting the subscriber row cascades to its history.

New form values: `source = ITALIAN RAINFOREST WEBSITE`, `source_form = NEWSLETTER_SIGNUP`,
`locale` it / en, `newsletter_consent = true`, `newsletter_consent_at` server time,
`subscription_status = PENDING`, `double_opt_in_confirmed = false`, `brevo_sync_status =
PENDING`.

## 4. Brevo

Variables: `BREVO_API_KEY`, `BREVO_LIST_ID`, `BREVO_DOI_TEMPLATE_ID`,
`BREVO_WELCOME_TEMPLATE_ID_IT`, `BREVO_WELCOME_TEMPLATE_ID_EN`, `BREVO_WEBHOOK_SECRET`,
`BREVO_CONTACT_ATTRIBUTES` (attributes that exist in the account: FIRSTNAME and LASTNAME are
standard; LANGUAGE, SUPABASE_ID, SOURCE, SOURCE_FORM must be created in Brevo first).

Setup (Brevo UI, by the owner):
1. Use the existing Italian Rainforest list if it is the right one; otherwise create one
   RADAR list. Never reuse a GOCCE list, template, sender or automation.
2. Double opt-in template: a "double opt-in" template whose confirmation button links to
   `{{ params.DOIurl }}`. It must carry the tag `optin` (Brevo answers `400 invalid_parameter`
   to `/contacts/doubleOptinConfirmation` otherwise — template 11, fixed 2026-12-04).
3. Welcome templates IT / EN: adapt the existing Italian welcome (do not replace it
   without approval) with the PRD copy; `{{ contact.FIRSTNAME | default : "…" }}` as the
   first-name fallback; unsubscribe link, privacy reference and sender details required.
4. Marketing webhook: event `unsubscribed`, URL `https://<site>/api/newsletter/brevo-webhook`,
   `auth: { type: "bearer", token: <BREVO_WEBHOOK_SECRET> }`.

### Email categories and unsubscription (verified 2026-12-04)

One Brevo account serves Italian Rainforest, Rainmakers and GOCCE, so an unsubscription must
never reach further than the person asked. Verified behaviour of Brevo:
- `{{ unsubscribe }}` in a **transactional** template adds the address to the transactional
  blocklist of the sender (real test T07, 2026-12-04): no further transactional email (double
  opt-in, welcome) reaches it, and it is NOT removed from the RADAR list.
- `{{ unsubscribe }}` in a **campaign** blocklists the contact for every marketing campaign of
  the account (Brevo docs and community; no list-only mode). Brevo also adds a
  `List-Unsubscribe` header (Gmail / Outlook one-click) with the same effect.

| Email | Category | Unsubscribe mechanism |
|---|---|---|
| Double opt-in (template 11) | service (confirmation of a request) | none needed: without the click nothing happens; footer says so. No `{{ unsubscribe }}` (it would block the confirmation of a later request) |
| SIGNUP welcome (template 10) | service, once per registration | none (not marketing; does not subscribe to anything); footer: why it was received + `info@italianrainforest.org` for data requests / objection |
| RADAR welcome (template 2) | first newsletter email after the double opt-in | site link `{{ params.UNSUBSCRIBE_URL }}` → `/newsletter/unsubscribe` → RADAR list only |
| RADAR campaigns (`npm run news`) | newsletter (marketing) | 1) `{{ contact.IRF_UNSUBSCRIBE_URL }}` → same signed site link → RADAR list only; 2) Brevo `{{ unsubscribe }}` labelled "all marketing emails" (mandatory, account-wide; caught by the webhook) |
| Internal notifications | internal SMTP to the team | not applicable |

`IRF_UNSUBSCRIBE_URL` is a Brevo text attribute (created 2026-12-04) written at every double
opt-in request (`startDoubleOptIn`), so it is on the contact when it joins the RADAR list. A
contact without it still sees the mandatory Brevo link (`{% if %}` in `campaignFooter()`).
Blocklists, objections and Brevo preferences are never lifted by the code; the only unblock is
`npm run brevo:webhook-test -- unblock`, for the authorised test contact after a test.
Both paths end as UNSUBSCRIBED for RADAR in Supabase (site: channel WEBSITE; Brevo: webhook,
channel BREVO); a removal from another list is ignored.

**Ambiguous events (no `list_id`, 2026-12-02).** An event without a list never unsubscribes on
its own: the webhook asks Brevo (`GET /v3/contacts/{email}`) and applies UNSUBSCRIBED only if
the contact is blocklisted or has unsubscribed from the RADAR list. If the check is impossible
(kill switch `INTEGRATIONS_DISABLED`, Brevo unreachable) the event is recorded as
`EVENT_IGNORED` (`ambiguous_no_list_unverified`) and nothing changes; a real account-level block
is caught by the reconciliation. Lists: RADAR 7, SIGNUP 14, GOCCE 6 (never written, always
ignored).

## 5. Airtable

**Base IRF `appvqTL4nbC6uzOQ6`** (owner decision 2026-12-04, permanent): the three CRM tables live
in the same base as the read-only RAINMAKERS OS master (`AIRTABLE_TABLE` = `tblrIdWOLLeGADUuP`).
The former base `appUNDlLcUVMhC31V` ("IRF push da Supabase") is obsolete (no token reaches it).
Variables: `AIRTABLE_SYNC_PAT` (CRM write token, refused when equal to the read-only
`AIRTABLE_TOKEN`), `AIRTABLE_SYNC_BASE_ID` = `appvqTL4nbC6uzOQ6`,
`AIRTABLE_USER_REQUESTS_TABLE_ID` = `tblFGREkyT3gpoW6p` (IRF - USERS REQUESTS, §5b),
`AIRTABLE_NEWSLETTER_SUBSCRIBERS_TABLE_ID` = `tblMRZyQpeLFVW7ee` (NEWSLETTER IRF SUBSCRIBED USERS),
`AIRTABLE_NEWSLETTER_UNSUBSCRIBERS_TABLE_ID` = `tblvsJE7InoUjWiBg` (NEWSLETTER IRF UNSUBSCRIBED USERS).

**Master protection.** An Airtable token cannot be restricted to some tables of a base, so the
protection of the master is an *application* control, not a token permission: every CRM request
goes through `assertWritableTable()` (`src/lib/newsletter/airtable.ts`), which refuses — before any
HTTP call — the master table (`forbidden_master_table`), any table not in the three-id allowlist,
table names and any other base; `assertCrmTables()` (`config.ts`) refuses a configuration where a
CRM id equals the master table, ids are not distinct, or the CRM token is the data token. Guarded
by `tests/airtable-master-guard.test.ts` and `scripts/check-airtable-readonly.mjs`. Restricting the
CRM token itself (scopes / bases) is done by the owner in the Airtable builder hub.

Schema before the 2026-12-04 alignment: `docs/airtable-crm-schema-2026-12-04-before.json`. Fields
added that day (rollback = delete them by hand; nothing was renamed, retyped or deleted):
USERS REQUESTS → SUPABASE ID, REQUEST DATE, REQUEST SOURCE (single select: DATABASE DOWNLOAD - FULL,
DATABASE DOWNLOAD - FILTERED, MAP DOWNLOAD, EMBED MAP, EMBED DATABASE, DATABASE UPDATE REQUEST);
SUBSCRIBED → SUPABASE ID, EMAIL, REGISTRATION DATE, SOURCE; UNSUBSCRIBED → SUPABASE ID, EMAIL,
REGISTRATION DATE.

Sync rules: SUBSCRIBED only when SUBSCRIBED + double opt-in + consent; upsert on
`SUPABASE ID`, `typecast: false` (a wrong type fails, never converted); booleans as booleans,
dates as ISO 8601 UTC, `BREVO CONTACT ID` as a string, null → empty (never invented).
UNSUBSCRIBED: upsert, verify the returned record, then delete from SUBSCRIBED. A sync never
reverses an unsubscription (the Supabase status decides).

| NEWSLETTER IRF SUBSCRIBED USERS | Supabase |
|---|---|
| Name (primary) | first + last name, else the email |
| SUPABASE ID / EMAIL / REGISTRATION DATE / SOURCE | id / email / created_at / source_form |
| SOURCE FORM | `RAINFOREST RADAR` |
| LANGUAGE | locale → IT / EN |
| NEWSLETTER CONSENT / CONSENT DATE / CONSENT VERSION / PRIVACY VERSION | consent fields |
| DOUBLE OPT-IN / DOUBLE OPT-IN CONFIRMATION DATE | double_opt_in_confirmed(_at) |
| BREVO CONTACT ID / LAST BREVO SYNC | brevo_contact_id (string) / brevo_synced_at |

STATUS 2 of SUBSCRIBED has no option yet and is not written (Airtable's API cannot add select
options to an existing field without typecast).

NEWSLETTER IRF UNSUBSCRIBED USERS: Name, SUPABASE ID, EMAIL, REGISTRATION DATE, SOURCE FORM
(text), LANGUAGE, ORIGINAL CONSENT DATE (first CONSENT_GIVEN), CONSENT VERSION, PRIVACY VERSION,
UNSUBSCRIBE DATE, UNSUBSCRIBE CHANNEL (`INTERNAL EMAIL LINK` for Brevo, else empty), STATUS 2
(`UNSUBSCRIBED`), BREVO CONTACT ID, LAST BREVO SYNC (text field: ISO string). The reason is not
written (the select has no matching options).

### Field types

`npm run airtable:schema-check` (PAT with `schema.bases:read`) prints, per field: id,
current type, expected type, action. The Web API **cannot change a field type** (Update
field changes name / description only), so type fixes are manual, in the Airtable UI, for
each field: column header → Edit field → field type → (Date: "Include time", European
D/M/YYYY, 24 hour, time zone Europe/Rome; Single select: add the exact options) → Save.
Converting text to a date / checkbox / select converts the existing cell values; check
them afterwards. Never delete and recreate fields, never rename, never add duplicates.

## 5b. Airtable — IRF - USERS REQUESTS (operational requests)

Migration `supabase/sql/07_airtable_user_requests_sync.sql` (additive). Module
`src/lib/supabase/user-requests-sync.ts`. Same base and PAT (`AIRTABLE_SYNC_*`), table
`AIRTABLE_USER_REQUESTS_TABLE_ID`. Separate from the newsletter: a RADAR-only sign-up never
creates a user request.

| Supabase source | Synced rows | SOURCE |
|---|---|---|
| `download_registrations` | REGISTRATION only (the sign-up) | `MAP DOWNLOAD` (started in the map section) / `DATABASE DOWNLOAD` |
| `sharing_is_caring_registrations` | REGISTRATION only | `EMBED MAP` / `EMBED DATABASE` |
| `database_update_requests` | every request | `DATABASE UPDATE REQUEST` |

Later EVENT rows (each download, map file, embed copy) are analytics: `airtable_sync_status =
SKIPPED` at insert, never synced. The QA test records are marked SKIPPED by migration 07.

Fields written: Name (full name, else the email), SUPABASE ID (`<table>:<id>`, unique across the
three tables), REQUEST DATE, REQUEST SOURCE (data files CSV / XLSX, from the database dialog or the map menu:
DATABASE DOWNLOAD - FULL / - FILTERED from the CTA; map images PNG / PDF → MAP DOWNLOAD; embeds → EMBED MAP / EMBED DATABASE; update requests → DATABASE UPDATE REQUEST),
Assignee (the team's coarse category: DATABASE DOWNLOAD, MAP DOWNLOAD, EMBED CODE, DATABASE UPDATE
REQUEST), TYPE OF REQUEST (update requests only: NEW → NEW PLAYER, CORRECTION → DATA CORRECTION,
OTHER → OTHER; never on downloads / embeds), REFERENCE NAME, REFERENCE SURNAME, EMAIL,
ORGANIZATION CONCERNED, WEBSITE, UPDATE DETAILS (update requests only), PRIVACY ACKNOWLEDGMENT,
NEWSLETTER CONSENT. **Never written**: REVIEW STATUS, Status, STATUS 2, INTERNAL NOTES (operative,
edited by the team: the PATCH upsert leaves them untouched; they are not initialised either).
Missing data stays empty.

Mechanism: right after the record is stored in Supabase the route syncs it (best effort,
never blocking the visitor); a row is SYNCED only when Airtable returned the record
(`airtable_record_id`). Failures → ERROR, `airtable_sync_attempts`, `airtable_next_attempt_at`
(5, 20, 80 min … 24 h, max 10 attempts); the reconciliation retries due rows. Supabase stays the
source when Airtable is down. Airtable allows 5 requests / second per base: one request per
submission, the reconciliation processes at most 25 rows per table per run.

## 5c. Brevo responses lost (at most once)

POSTs to Brevo (double opt-in, welcome) are retried in-request only after a 429 (refused for
sure). No answer / 5xx = possibly processed: the welcome stays claimed and is NOT resent
automatically (WELCOME_FAILED with `ambiguous: true` — check in Brevo's transactional logs and
release `welcome_claimed_at` by hand only if it was not delivered). A refused welcome (4xx) is
retried by the reconciliation. A lost double opt-in answer → retried by the reconciliation: at
worst the visitor receives a second confirmation email for the same cycle (same valid link).

## 5d. Setup commands

- `npm run integrations:discover` — read-only: Brevo lists, senders (checks
  info@italianrainforest.org), templates (sender, reply-to, `{{ params.DOIurl }}`),
  attributes, webhooks; Airtable tables, their ids by exact name, field-type check of the three
  tables. `-- --apply` writes the MISSING Airtable table ids to `.env.local` (never overwrites).
- `npm run airtable:schema-check` — the field table of the three tables (exit 1 if fixes needed).
- CRM base: **`appvqTL4nbC6uzOQ6`** (base IRF, CRM tables only), in `.env.local` and Vercel
  Preview as `AIRTABLE_SYNC_BASE_ID`.
- Backlog quarantine: `INTEGRATIONS_SYNC_NOT_BEFORE=2026-12-04T14:30:00Z` (local and Preview):
  consents given before it (QA rows, one unverifiable sign-up of 2026-12-03, a real gmail.com
  sign-up made on the public Preview on 2026-12-04) are never synced or emailed. The gate compares
  the cut-off with the contact's LATEST consent (`latestConsentAt`, events CONSENT_GIVEN /
  RESUBSCRIBE_REQUESTED), not with the row creation: the same person subscribing again after the
  go-live gets a new double opt-in under the final privacy notice.

## 6. Reconciliation and error handling

`GET|POST /api/newsletter/reconcile` with `Authorization: Bearer <NEWSLETTER_CRON_SECRET>`.
After the kill-switch check the run takes a 5-minute lease (`integration_locks`, migration
`12_reconcile_lock.sql`): an overlapping run answers `skipped: another run in progress` before
any Brevo / Airtable call; a lock error → 503. Then:
1. double opt-in not requested / failed and due → request it;
2. clicked links whose Brevo membership appeared later → confirm;
3. confirmed without welcome → send it (once);
4. SUBSCRIBED contacts no longer active in the Brevo list (missed webhook) → UNSUBSCRIBED;
5. Airtable PENDING / ERROR and due → sync (newsletter tables);
6. IRF - USERS REQUESTS: PENDING / ERROR registrations and update requests, due → sync.
Returns counts only. Manual run on Preview (no Vercel Cron there):
`curl -H "Authorization: Bearer $NEWSLETTER_CRON_SECRET" https://<preview>/api/newsletter/reconcile`. Vercel Cron runs on Production deployments only (Hobby: once a day):
schedule it at Production time; on Preview call it manually.

## 7. Before Production (checklist)

- [ ] Migration 06 applied and verified (MCP read-only).
- [ ] GOCCE isolation verified in Brevo (section 4).
- [ ] RADAR list, DOI template, IT / EN welcome templates, contact attributes, marketing
      webhook created in Brevo; ids in the env (Preview first).
- [ ] Airtable PAT (records read/write + schema read on the sync base only), base and table
      ids; `npm run airtable:schema-check` returns 0 fields to fix.
- [ ] Privacy notice legally validated; `PRIVACY_POLICY_VERSION` / `NEWSLETTER_CONSENT_VERSION`
      set to the approved versions (`draft-2026-11` is not approved for Production).
- [ ] Authorised real test on Preview: sign-up, DOI email, confirmation, welcome, Airtable,
      unsubscription, re-subscription.
- [ ] Vercel Cron for the reconciliation; deploy from Git restored (Production branch
      protected).
- [ ] Legal review of retention, access and erasure procedures (not claimed by this code).

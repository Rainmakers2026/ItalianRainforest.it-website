@AGENTS.md

# Italian Rainforest — permanent project rules

The six P0 updates on public data and downloads (1/6–6/6) are consolidated below and in
`docs/PRD.md`; they supersede every earlier, incompatible requirement (per-user column
choice, JSON / PDF database files, contact details returned after a request, SECONDARY
TYPE in public aggregations). **Any exposure of a startup or of reserved information is a
blocking error for deploy.**

**Owner decisions of 2026-12-04** (prevail over the incompatible text below and in `docs/PRD.md`):
- **SECONDARY TYPE is shown in the player profile only** (map popup / database profile), as plain
  tags of the public taxonomy (`PublicPlayer.secondaryCategories`): never a filter, button,
  dropdown, search term, count, ring / KPI / infographic input, legend or column of the
  CSV / XLSX files; never STARTUP(S), free text, TO VERIFY / ABROAD or the player's own type
  (allowlist in `shape-record.mjs` / `normalize.ts`). It is in `LIVE_PUBLIC_FIELDS`; the other
  reserved fields (REFERENCE, REFERENCE SURNAME / NAME, INFORMATION SOURCE, PHONE, EMAIL) stay
  never read.
- **Taxonomy = the master's** (`src/lib/data/taxonomy.ts`): personal (UNIVERSITY COURSES,
  INFORMAL EDUCATION, MENTORS GROUPS, FOUNDERS GROUPS, EVENTS / PRIZES AND AWARDS), business
  (PUBLIC / PRIVATE INCUBATORS / ACCELERATORS, VENTURE BUILDERS / STARTUP STUDIOS, VENTURE
  CLIENTS), financial (VC FUNDS, BUSINESS ANGEL NETWORKS, RDFIS, CORPORATE VENTURE CAPITAL,
  EQUITY CROWDFUNDING PLATFORMS, FAMILY OFFICES / HOLDINGS, STARTUP BANKS), environmental (INSTITUTIONS,
  MEDIA, CATEGORY ASSOCIATIONS, SCIENCE & TECHNOLOGY PARKS, COWORKING SPACES), plus TO VERIFY
  and ABROAD outside the families. STARTUPS belongs to the owner's taxonomy but is never public.
- **ABROAD and TO VERIFY are not public** (owner request 2026-12-09): players whose MAIN TYPE maps to
  ABROAD or TO VERIFY (also an unmapped value) are dropped in `normalizeRecord()` (`NOT_PUBLIC_CATEGORIES`):
  never on map, database, ring charts, KPIs, infographic or files. Abroad players carry their country in REGION
  (shaper → `COUNTRY`); the region filter offers ABROAD as its last option (`playerRegion`).
- **Startup exclusion: MAIN TYPE exactly `STARTUP` or `STARTUPS`** (normalised). **STATUS** of the
  master is Italian: `INATTIVO` (like INACTIVE / NON ATTIVO) is never public, `ATTIVO` = active.

## Consolidated rules (P0 — update 5/6, prevail over every earlier incompatible instruction)

Full text: `docs/PRD.md` § "Consolidated public data rules".

| Surface | Startups | Reserved fields (REFERENCE, INFORMATION SOURCE, PHONE, EMAIL; SECONDARY TYPE: profile tags only, see above) |
|---|---|---|
| Rainmakers OS master | preserved | every field, value and record preserved (never modified or deleted) |
| Public dataset | excluded | fields and values absent |
| Public interface | excluded | fields hidden, values absent |
| Public APIs | excluded | fields and values absent |
| CSV and XLSX files | excluded | columns removed (no header, no cell) — `EXPORT_COLUMNS=public`, definitive |

- **No exception.** Since the owner's final decision (`EXPORT_COLUMNS=public`, definitive) the
  CSV / XLSX files no longer carry reserved headers either. Nothing — files, API, JSON (also
  the map PDF list), payload, metadata (no flags such as "has an email"), static assets — can
  expose a reserved field, its name or its values. `/api/contact-request`
  records the request and never returns contact details.
- **Every Rainmakers OS update flows through automatically** (`npm run data:import`, or the
  live Airtable source): public dataset, counts and files follow it.
- **New master columns: private by default.** The export schema follows the master
  automatically (import → `data/snapshot/export-schema.json`; Airtable → Metadata API,
  names only); new columns are left out of the files automatically. A field is
  published only after explicit approval, by adding it to the allowlist in
  `src/lib/export.ts` (`PUBLIC_VALUES`, frozen by `tests/public-rules.test.ts`) — never
  automatically. Live sources are read through the allowlist only (`readFields()` →
  `LIVE_PUBLIC_FIELDS` in `src/lib/data/public-fields.ts`, exact Airtable names, plus a second
  filter `keepAllowlisted`); `AIRTABLE_FIELD_MAP` does not apply to the live read.
- **CSV / formula injection.** CSV cells starting with = + - @ (also full-width, also after
  spaces) or tab / CR / LF get a leading apostrophe; XLSX cells are inline text with text
  format and quotePrefix, never formulas.

## Public data rules (P0)

Full text: `docs/PRD.md` § "Public data visibility & player type classification".

1. **Startups are never public.** Every record whose MAIN TYPE (called PLAYER TYPE in older
   exports) is exactly `STARTUP` (or `STARTUPS`), after normalising spaces and case, is left out of every
   public output: database, map, markers, popups, search, filters, ring chart, KPIs and
   counters, infographic (page, PNG, PDF), scrolling banner, legends, directory, APIs,
   downloads. Startups stay untouched in the master database (Rainmakers OS).
2. **Exact match only.** `VENTURE BUILDERS/STARTUP STUDIOS`, `STARTUP BANKS`, and every
   other type containing the word are enablers. SECONDARY TYPE and the description never
   cause an exclusion.
3. **MAIN TYPE is the only public classification.** One type per player, one tag, one
   colour, counted once. Never combine MAIN and SECONDARY TYPE, never hybrid categories
   (SECONDARY TYPE = profile tags only, owner decision 2026-12-04).
   `data/source/player-type-overrides.json` only maps/refines MAIN TYPE into the site
   taxonomy (one value, never for startups).
4. **Reserved fields never reach the browser** (API, JSON, page payload, metadata, static
   assets): REFERENCE (SURNAME / NAME), INFORMATION SOURCE, PHONE, EMAIL — never read at
   all, not even server-side. SECONDARY TYPE: profile tags only (owner decision 2026-12-04). Use allowlists, never blocklists. No exception: the CSV / XLSX
   files do not carry their names either (`EXPORT_COLUMNS=public`, definitive).
5. **One pipeline, one public dataset.** See "Export pipeline" below. The rules live only in
   `scripts/import-irf-csv.mjs` (snapshot) and `src/lib/data/normalize.ts`
   (`buildPublicDataset()`, snapshot and Airtable); every consumer — site, APIs, downloads,
   infographic build — uses that one public dataset. Components never filter on their own
   and never hide data with CSS.
6. **No hardcoded numbers.** KPIs come from `computeStats()` on the public dataset; the
   per-type counts always add up to the total.
7. **Tests guard it** (see "Validation" below). After every database update run
   `npm run data:sync -- --write` (live view: snapshot, coordinates, logos, infographic, monthly
   perimeter, report) and `npm test`; never ship with a failing test. `npm run data:import`
   (CSV export) refuses to replace a live snapshot without `--replace-live-snapshot`. The tests
   compare master → public dataset on the CSV fixture (`tests/support/csv-master.ts`) and guard
   the published snapshot separately (parity with the live rules, no startup, no reserved or
   contact value — descriptions carrying an email / phone are dropped by `shape-record.mjs`).

## Downloads (P0 — updates 1–4/6, full text: `docs/PRD.md` § "Public database download")

1. **Two modes.** "Scarica database completo" = every publishable player; "Scarica database
   filtrato" = only the players matching the active filters and search.
2. **All filters at once.** The filtered file honours MAIN TYPE (PLAYER TYPE in the UI),
   region, city and other geographic filters, text search and every public filter, present
   or future, through the one shared `Filters` / `applyFilters` (never a separate filter
   logic for downloads).
3. **No pagination, exact count.** Every matching result, regardless of the table page;
   exported rows = filtered results on screen; with no filters the two modes coincide; zero
   results never fall back to the full database.
4. **Public data layer only.** Files come from `getDataset()` via `buildExport()` in
   `src/lib/export.ts` (the only data-file endpoint is `/api/download`; PDF is rendered in the
   browser from the rows that endpoint returns). The Rainmakers OS master (`data/source/`) is
   never served, copied to `public/` or downloadable.
5. **Public columns only (definitive, owner decision — `EXPORT_COLUMNS=public`).** Every
   downloadable data file (CSV, XLSX), complete or filtered, contains only the approved public
   columns of the master, with their original names, in the master's relative order: COMPANY
   NAME, WEBSITE, SHORT DESCRIPTION, MAIN TYPE, ADDRESS, REGION, CITY, INDUSTRY, STATUS,
   GOOGLE MAPS LINK (10). The file says `MAIN TYPE` (master name) even though the interface
   says PLAYER TYPE. The order is read from the import / Airtable
   (`data/snapshot/export-schema.json`, column names only). No per-user column picking. The
   layout is enforced in code (`buildExport()`): no environment value can restore the old
   master layout; `EXPORT_COLUMNS=public` is set in `.env.local` and Vercel Preview as a record
   of the decision.
6. **Private columns removed.** REFERENCE, INFORMATION SOURCE, SECONDARY TYPE, PHONE, EMAIL,
   LOGO, Pasted field 1 and any master column not in the public allowlist (also future ones)
   are not in the files at all — no header, no empty or hidden column, no placeholder,
   comment, extra sheet or metadata. A new column is published only with the owner's
   explicit authorisation (allowlist change in `src/lib/export.ts` + `tests/support/public-columns.ts`).
7. **Formats: CSV UTF-8 and XLSX only**, both for Excel and Google Sheets, with the same
   publishability, structure, privacy and filtering rules. CSV: UTF-8 with BOM, CRLF,
   formula-injection guard. XLSX: `src/lib/xlsx.ts` (no dependency), text cells only — no
   formulas, numbers or dates — and no cell at all for empty values. JSON and the database
   PDF table are no longer offered; the map keeps its PNG and map + list PDF.
8. **File names**, date = generation date (Europe/Rome), not the database date:
   `Italian_Rainforest_Database_YYYY-MM-DD.{csv,xlsx}` (complete) and
   `Italian_Rainforest_Database_Filtered_YYYY-MM-DD.{csv,xlsx}` (filtered) — `exportFilename()`.
9. **Database section UI.** One "Scarica database" button ("Download database" in the
   English explorer, which the home pages show on both locales) opens a dialog: complete database
   or filtered results, each with its number of exportable players; CSV or Excel. With
   active filters the filtered download is preselected; with zero results it is disabled
   and a message explains why. Same design system (`Dialog`, `btn`), no change to other
   components beyond the download menus of the map (CSV / Excel instead of JSON / PDF).
Guarded by `tests/download-scope.test.ts`, `tests/download-formats.test.ts`,
`tests/export-pipeline.test.ts` and `tests/public-rules.test.ts`.

## Export pipeline (P0 — update 3/6, full text: `docs/PRD.md` § "Export pipeline")

1. import/update Rainmakers OS (read-only: the master is never modified or deleted) →
2. validate, normalise, deduplicate → 3. exclude MAIN TYPE exactly `STARTUP` (spaces and
   case normalised; `VENTURE BUILDER/STARTUP STUDIO` and every other type containing the word
   stay) → 4. other publishability rules → 5. public field allowlist → 6. public dataset
   (`buildPublicDataset()`) → 7. user filters (`applyFilters`) → 8. master column order
   → 9. approved public columns only → 10. public values → 11. validate and generate the file
   (`buildExport()`: schema check, row count, width, no private column).
- File generation never fetches reserved values: its only inputs are the public dataset and
  the authorised schema metadata (column names).
- MAIN TYPE is the only public classification; SECONDARY TYPE affects no classification,
  filter or export. The master never reaches the browser.

## Validation (P0 — update 6/6, full text: `docs/PRD.md` § "Validation")

Before every push, all of these pass (fix the cause, never weaken a test):
`npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, `npm run test:e2e`.
- Unit: `public-data`, `download-scope`, `download-formats`, `export-pipeline`,
  `public-rules` (real master export and snapshot), `leads`, `forms-supabase` (form → table
  mapping on a simulated Supabase).
- Integration: `tests/api-integration.test.ts` — the real route handlers (`/api/players`,
  `/api/download` GET / POST / table, `/api/contact-request`) on the snapshot, and on a
  simulated Airtable update (new startups, new columns, reserved values, duplicates,
  INACTIVE, formula payloads); `tests/single-dataset.test.ts` — one public dataset for every
  surface, no filtering in components.
- End-to-end: `scripts/e2e.mts` — production server, every public page, RSC payload and JS
  chunk scanned for startups and reserved names / values; CSV and XLSX downloads (complete,
  filtered, combined filters, zero results) compared with the filtered results; the
  dialog in headless Chrome with real downloads; master byte-identical. Test leads are never
  sent anywhere.

## Form submissions → Supabase (P0, full text: `docs/PRD.md` § "Form submissions → Supabase")

- **Mapping.** `/api/signup` reason `embed` → `sharing_is_caring_registrations`; `/api/signup`
  download reasons and `/api/download` (POST) → `download_registrations`; `/api/suggest` →
  `database_update_requests`; `/api/partner` ("Diventa partner / Become a partner", IT and EN) →
  `partner_requests` (migration 13: no newsletter, no Brevo, never the master); explicit newsletter
  checkbox → `newsletter_subscribers`. `/api/contact-request` is not connected.
- **REGISTRATION vs EVENT.** The one-time sign-up is a REGISTRATION; every later download /
  embed copy is an EVENT with `registration_id`. Each row has a browser `request_id`
  (unique): retries never duplicate.
- **Provenance** on every row: `page_path`, `page_section`, `cta`, real page `locale` (not the
  explorer's), `utm`, request type, change type.
- **No success without the record**: mandatory writes happen before the answer, failure or
  missing config in production → 503. Only the optional newsletter write may fail silently.
- **Map files are recorded only once they exist** (map PNG / PDF are generated in the
  browser): the EVENT is sent after the file is produced and before it is handed over; the
  PDF list (`/api/download` format `table`) records nothing by itself.
- **Bot signals**: forms = honeypot + time-to-submit; clicks of a signed-up visitor (events,
  later downloads) = honeypot only (a fast click is legitimate). Rate limits always apply.
- **Lengths in characters, as PostgreSQL counts them** (`charLength` in `src/lib/leads.ts`):
  never zod `.min()` / `.max()` on stored text (UTF-16 units ≠ characters); U+0000 refused.
- **UI**: download status (preparing / done / error) also in the compact mobile toolbar; a
  newer action cancels the "done" timer. Embed code language defaults to the page language.
- **Newsletter**: separate, optional; UNSUBSCRIBED / BLOCKED contacts are never reactivated.
- **Secrets**: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `PRIVACY_POLICY_VERSION` in server
  env only (never `NEXT_PUBLIC_`, never committed); `src/lib/supabase/*` is `server-only`;
  logs carry table + error code only. RLS on, no policy, only `service_role` writes.
- **Schema changes** go in `supabase/sql/` and in `tests/support/supabase-mock.ts` (the mock
  enforces the schema). Tests and e2e use the mock only — never the real project.
- `draft-2026-11` is the privacy version for tests / preview only, until legal validation.

## Google Tag Manager, GA4 and cookie banner (full text: `docs/gtm/README.md`)

- Container `GTM-W99CBPLX` (GA4 `G-ZS4QVSFVG6`, stream `16519175452`) through `NEXT_PUBLIC_GTM_ID` (read at build; empty = no GTM, no banner), loaded with
  `@next/third-parties` in the root layout. Never on embeds nor on the newsletter token pages; no `<noscript>` iframe.
  `build:snapshot` / e2e blank it: tests never contact Google.
- Consent Mode v2: `irf_environment`, then everything `denied` (except security_storage) before `gtm.js`; only the banner
  (`src/components/consent/*`, Reject / Accept with equal weight, reopened from the footer) grants analytics. Advertising
  always denied: no ads tag, pixel or conversion without explicit approval. Banner copy = draft pending legal validation.
- Events: `ANALYTICS_EVENTS` / `ANALYTICS_PARAMS` in `src/lib/analytics.ts`, never PII. The container is generated from
  them (`npm run gtm:container`, `docs/gtm/`); a new event means regenerating and re-importing (guarded by `tests/gtm.test.ts`).

## Working rules

- No production deploy without explicit approval: publish only on the preview branch
  (`preview/italianrainforest`), never on `main`, never force-push.
- Privacy page: draft awaiting legal validation. Do not present it as approved, do not
  invent company name, VAT number, processors or retention periods.
- **BECOME A PARTNER — blocking for Production:** the privacy notice must cover the partnership
  requests (`/api/partner` → `partner_requests`, Airtable IRF - USERS REQUESTS, internal notification)
  before the form goes to Production. Legal text by counsel only: never written or published by Claude.
- Fix only unambiguous typos in the source data; no editorial markers on the site.

## Permanent Preview URL and end-of-task report (owner instruction 2026-12-08, full text: `docs/preview-url.md`)

- **Permanent URL** (public, shared with the team, active since 2026-12-08):
  `https://italianrainforest-preview.vercel.app/it` (and `/en`).
  - It is a Vercel project domain tied to the Git branch `preview/italianrainforest`, so it follows every Preview deployment of that branch
    (verified automatically on `503ba24` and `93d8b63`; binding unchanged after the repository reconnection of 2026-12-08).
- **Vercel configuration** (owner, 2026-12-08; read-only check in `docs/preview-url.md`): GitHub repository reconnected,
  Production branch `main`, Ignored Build Step "Only build pre-production" (Production builds skipped), Production domains
  unchanged, no Deployment Protection. Git deployments are still **disabled** (`createDeployments = disabled`): a push
  deploys nothing; every Preview is a CLI deploy from `preview/italianrainforest`, with authorisation.
- **The branch alias stays and is never removed:**
  `https://italian-rainforest-it-website-git-preview-it-8179d9-rainmakers3.vercel.app`.
  - It is used by the Supabase cron (`09_reconcile_cron.sql`), the Brevo templates and the Preview links (`VERCEL_BRANCH_URL`).
- **The permanent URL always shows the latest authorised Preview deployment of `preview/italianrainforest`.**
  - Never Production; no purchase, no paid plan.
  - The Preview is never indexed (`src/lib/indexing.ts`, implemented locally 2026-12-08, not yet deployed):
    - every Vercel deployment that is not Production gets `noindex, nofollow` (meta + `X-Robots-Tag`);
    - any host other than `www.italianrainforest.org` gets `X-Robots-Tag: noindex, nofollow`, Production's
      `*.vercel.app` URLs included;
    - `robots.txt` keeps `Allow: /` (crawlers must read the noindex), with no sitemap outside Production;
    - Production on the canonical host is unchanged. Guarded by `tests/indexing.test.ts`.
  - Vercel protections are never switched off wholesale.
- **Never declare a deployment done** until all of these are true:
  - Vercel returns `READY`;
  - the permanent URL points to the new deployment (`/v4/aliases/<url>` → its `dpl_…`);
  - the URL answers 200 on `/it` and `/en`.
- **If the alias did not move**, run `vercel alias set <deployment> italianrainforest-preview.vercel.app`.
- **Every task report ends with:**
  1. summary of the changes;
  2. test results;
  3. state: local only, or deployed;
  4. commit actually deployed;
  5. Vercel deployment state;
  6. the permanent Preview URL, clickable and verified.
- If the changes are local only, say clearly that the URL shows the last deployed version, not the new changes.
- **The last line of every report is always:** `**PREVIEW ITALIAN RAINFOREST: <verified permanent URL>**`

## RAINFOREST RADAR newsletter (P0, full text: `docs/newsletter.md`)

- Supabase `newsletter_subscribers` (+ append-only `newsletter_consent_events`) is the single
  source of truth; Brevo = double opt-in, welcome, campaigns, unsubscriptions; Airtable =
  one-way copy (`AIRTABLE_SYNC_*`, own write token — never the read-only data token) into the three
  CRM tables of base IRF, next to the master: every CRM request goes through `assertWritableTable()`
  (3-table allowlist, master table refused before any HTTP call — an application control, not a token
  permission). Never a second newsletter table or list; never touch GOCCE.
- PENDING → SUBSCRIBED only through the verified double opt-in; UNSUBSCRIBED / BLOCKED never
  reactivated without a new explicit consent and a new double opt-in; the original consent is
  never overwritten; answers never reveal whether an email is known.
- "Check your inbox" only when Brevo accepted the request; welcome once per confirmed cycle.
- Webhooks: bearer-authenticated, deduplicated (`external_event_id`), stale events ignored. Brevo
  lists: RADAR `7`, SIGNUP `14`, GOCCE `6` (never touched). Events of other lists are ignored;
  events without `list_id` unsubscribe only when Brevo confirms the block (else ignored).
- Schema changes: `supabase/sql/` + `tests/support/supabase-mock.ts`; Brevo / Airtable
  contracts: `tests/support/integrations-mock.ts`. Tests and e2e use the mocks only; real
  writes or emails need explicit authorization each time.
- Airtable field types cannot be changed through the API: `npm run airtable:schema-check`
  reports them; fixes are manual (never delete / rename / duplicate fields).
- **IRF - USERS REQUESTS** (`src/lib/supabase/user-requests-sync.ts`, migration 07): only the
  initial REGISTRATIONS (download / embed), every update request and every partner request
  (BECOME A PARTNER: TYPE OF REQUEST + REQUEST SOURCE, LANGUAGE IT / EN, PHONE NUMBER only if given,
  Assignee never sent); EVENT rows are SKIPPED; key `<table>:<id>`; REVIEW STATUS / STATUS /
  INTERNAL NOTES are never written. Shared Supabase: a partner request submitted on the Preview that
  may not leave at submission is SKIPPED for good (never picked up later by any environment).
  **Environment separation** (`docs/environment-separation.md`):
  - `environment` on partner_requests (migration 14) and on download / embed / update / signup welcome / newsletter
    (migration 15), set by the server only; both prepared, NOT yet run: run 14 then 15, then deploy the code at once;
  - every claim / sync / retry / reconciliation / notification / newsletter query is scoped to the current environment;
    newsletter and SIGNUP welcome unique per (environment, email); one lease per environment (`irf-reconcile-<env>`);
  - NULL rows (uncertain origin, the 21 pre-launch rows) are never processed; classified only by hand by the owner;
  - external targets (`src/lib/integrations/targets.ts`): never Brevo list 6 (GOCCE); outside Production never the
    production lists 7 / 14 nor the 3 production CRM tables, and no shared Brevo contact attributes (Preview test
    lists / tables needed).
- **Brevo POSTs are at-most-once**: retried in-request only on 429; no answer / 5xx on the
  welcome = possibly sent → never resent automatically.
- CRM base = base IRF `appvqTL4nbC6uzOQ6` (owner decision 2026-12-04; `appUNDlLcUVMhC31V` is obsolete);
  setup with `npm run integrations:discover` (read-only). Schema before the alignment:
  `docs/airtable-crm-schema-2026-12-04-before.json`. Reconciliation lease lock: migration 12.
  Backlog quarantine: `INTEGRATIONS_SYNC_NOT_BEFORE=2026-12-04T14:30:00Z`.
  Production release: `docs/production-release.md` (approval required).

## RAINFOREST RADAR editorial module (full text: `docs/editorial-workflow.md`)

- Edition = `content/news/<id>.json` (IT and / or EN text from Google Docs, read-only) + approved cover
  in `public/news/<id>/` (WebP 1600 / 800 for the site, JPEG 1200 for Brevo; official logo file composited,
  never redrawn; Roboto). CLI `npm run news`, skills `/irf-newsletter` and `/irf-shortlink`.
- Explicit authorisation each time for deploy, Brevo writes (campaign / test / send) and changes of a
  distributed short link. `verify` (live pages + exact cover bytes + short links) before the campaign and
  again right before the send; campaigns de-duplicated by name; send at-most-once.
- Never invent editorial content or covers: TEST editions (`test-fixture`) are synthetic, never
  publishable / sendable, and must be removed (`clean-test`) before committing — `npm test` fails otherwise.

## Native short links /r/<slug> (full text: `docs/native-url-shortener.md`)

- No external shortener (no Short.io / Bitly), no database, no key, no DNS: registry `content/shortlinks.json`
  (versioned, bundled at build) served by `src/app/r/[slug]/route.ts`; the locale proxy skips `/r/`.
- Destinations: internal public pages only (allowlist in `src/lib/shortlinks.ts`), relative 307, utm_* only;
  never `/api`, `/r/`, newsletter confirmation / unsubscribe, embeds; unknown slug → 404. Nothing recorded on a
  click (no cookie, IP, analytics; `onShortLinkHit` is an empty extension point — counting needs authorisation).
- Editions: `/r/<AAMM>` (+ `-it` / `-en`, `-<channel>` with UTM). A link is usable only after `verify` on
  `https://www.italianrainforest.org`; then it is distributed and locked (change: explicit authorisation, `history`).

## Google Docs live copy sync (full text: `docs/google-docs-copy-sync.md`, skill `/irf-copy-sync`)

- Master document (read-only, never edited by the sync): `1JOAoSyRDMNs5PNb-fVXLRoBWyaz3GTnn`, "Italian Rainforest - Master
  Copy Live" (`MASTER_DOC_ID`, registered 2026-12-08 after `verify` ok: 16 macro-sections, 187 rows, 374 cells, 100 % =
  site). The previous free-form version is archived outside the repo (`C:/Users/charl/ItalianRainforest-data/copy-sync/`).
  Restricted sharing, never public; no email addresses of accounts in public files. Replacing the document needs the
  owner's explicit written authorisation.
- Keyed tables `ID | Italiano | English` (ID = dictionary key path); accepted text only (no suggestions, comments,
  notes); writes only allowlisted keys of `src/lib/i18n/dictionaries/{it,en}.ts` at their key path + its state in
  `content/copy-sync/`. Never forms, consents, privacy, newsletter flows, explorer labels, counters, figures, taxonomy,
  data, CRM. Held: single-language changes (no invented translation), new digits / changed `{placeholders}`,
  conflicts, empty / shrunk / removed rows, markup, notes. Public repo: audit / template outputs outside the repo;
  snapshot, history, PR and issue texts never carry unpublished document text.
- Cloud workflow `.github/workflows/copy-sync.yml` (`*/15`, one PR on `copy-sync/pending`, never merge / Production)
  stays INACTIVE until the owner approves (`IRF_COPY_SYNC_ENABLED`). Auth: the "Italian Rainforest Copy Sync" service
  account, Viewer of the master only, through Workload Identity Federation (preferred, no key; vars
  `IRF_GCP_WORKLOAD_IDENTITY_PROVIDER`, `IRF_COPY_SYNC_SERVICE_ACCOUNT`) or the fallback secret
  `IRF_COPY_SYNC_GOOGLE_SA_KEY`. Never the local OAuth token, never Rainmakers' service account. CI logs carry IDs
  only. The PR diff shows accepted copy before approval: owner's choice A (accepted).
- Permanent Preview: see "Permanent Preview URL and end-of-task report" above. Flow: PR → merge into `preview/italianrainforest` →
  Preview deploy → Production separately, with approval. A Preview merge never triggers Production.
- Tests: `tests/copy-sync.test.ts`. On Windows run vitest from PowerShell (a Git Bash cwd with an upper-case `C:`
  loads vitest twice: "Cannot read properties of undefined (reading 'config')").

## CRM integrations, outbound gate and internal notifications (P0, full text: `ITALIAN_RAINFOREST_CRM_INTEGRATIONS_AND_AUTOMATIONS.md`)

- **Outbound gate** (`src/lib/integrations/guard.ts`) in front of Airtable, Brevo SIGNUP, Brevo
  RADAR and the welcome emails: `INTEGRATIONS_DISABLED` (kill switch), `INTEGRATIONS_EMAIL_ALLOWLIST`
  (**Preview without it: nothing leaves**), `INTEGRATIONS_SYNC_NOT_BEFORE`; welcome emails only with
  `NEWSLETTER_WELCOME_ENABLED` / `SIGNUP_WELCOME_ENABLED` = `true` **and** a valid
  `NEWSLETTER_WELCOME_ACTIVE_FROM` / `SIGNUP_WELCOME_ACTIVE_FROM` (event — registration, RADAR
  confirmation — at or after it; missing date = no welcome; never retroactive). Held rows stay PENDING.
- **Kill switch** `INTEGRATIONS_DISABLED=all`: the Brevo and Airtable HTTP clients refuse every
  request (reads included, `assertOutboundOpen`), the reconciliation returns before any flow,
  `npm run news` refuses Brevo. **QA records** `test-irf-qa+…@example.com` never leave (any flow).
  Preview safety configuration (until explicit authorization): `INTEGRATIONS_DISABLED=all`,
  welcome flags `false`, `INTERNAL_NOTIFICATIONS_DISABLED=true`, allowlist empty, no activation dates.
- **Brevo SIGNUP list** (`src/lib/supabase/signup-contacts-sync.ts`, migration 08): REGISTRATIONs and
  update requests, one contact per email across the three tables, never the RADAR list, never the
  blocklist. Airtable and Brevo independent; reconciliation every 10 min by Supabase Cron (09).
- **Internal SMTP notifications** (`src/lib/notifications/*`): 6 triggers → `INTERNAL_NOTIFICATION_EMAIL`
  via Brevo SMTP 587 STARTTLS, only after a NEW stored submission (inserted `request_id`), never for
  EVENT rows / retries / known newsletter addresses; RADAR always announced as pending (double
  opt-in). `[TEST PREVIEW]` subject prefix outside Production; kill switch
  `INTERNAL_NOTIFICATIONS_DISABLED`. Tests use a fake transport; e2e disables SMTP — never a real send
  from tests. Real test sends need explicit authorization each time. BECOME A PARTNER (subject
  `ITALIAN RAINFOREST – BECOME A PARTNER`) is the only tracked one (`partner_requests.notification_*`,
  `src/lib/supabase/partner-notifications.ts`): claimed before SMTP (at most once), RETRY only when
  certainly not delivered, AMBIGUOUS never resent, SKIPPED when blocked at submission; the
  reconciliation never marks rows of another environment.
- Airtable CRM tables (base `appvqTL4nbC6uzOQ6`): IRF - USERS REQUESTS `tblFGREkyT3gpoW6p`, NEWSLETTER IRF
  SUBSCRIBED USERS `tblMRZyQpeLFVW7ee`, NEWSLETTER IRF UNSUBSCRIBED USERS `tblvsJE7InoUjWiBg`. Never the
  master `tblrIdWOLLeGADUuP`, never INNOVATE YOUR COMPANY or other Rainmakers tables.

## Live source: Airtable RAINMAKERS OS, view "IRF Public" (P0, full text: `docs/PRD.md` § "Live source")

- Base `appvqTL4nbC6uzOQ6`, table `tblrIdWOLLeGADUuP`, view `viw2ITK9e32SL2MsO` ("IRF Public"), read-only
  token `AIRTABLE_TOKEN` (never equal to `AIRTABLE_SYNC_PAT`: the site refuses). Never the duplicate table
  "ITALIAN RAINFOREST DB/MAP". GET only (`scripts/check-airtable-readonly.mjs`), no browser call.
- Fields: request allowlist `LIVE_PUBLIC_FIELDS` + second filter; EMAIL, PHONE, LOGO, REFERENCE,
  INFORMATION SOURCE, SECONDARY TYPE, Pasted field 1 and every new column are private. Hiding a field in
  the view is not a protection. Mapping: `ITALIAN_RAINFOREST_TAXONOMY_AND_DATA_MAPPING.md`.
- One shaping module for live and snapshot: `src/lib/data/shape-record.mjs` (empty / header /
  credential-like rows dropped, exact STARTUP, INACTIVE, dedupe, CRM notes). Parity tested.
- Refresh every 6 h (`DATA_REVALIDATE_SECONDS=21600`, `unstable_cache` tag `irf-dataset`, ISR 21600);
  without visits only through `/api/data/refresh` (bearer `DATA_REFRESH_SECRET` / `CRON_SECRET`), called by
  the Vercel Cron `0 3 1 * *` (`vercel.json`, Production only). One sync pipeline for the one-off pre-launch
  sync (2026-12-04) and the monthly one (first 2027-01-01): `npm run data:sync` — `docs/data-sync.md`.
- Validation before publishing (`assessLive`): ≥ 50 players, ≥ 85 % of the reference snapshot, no type
  with ≥ 10 players dropping to 0. Refused or failed read → last good dataset, else the snapshot; never
  an empty or partial dataset. Back-off after a failure.
- Statistics on the site (KPIs, counter, families, types, regions, ring charts, "Per chi" figure, infographic,
  FAQ numbers, share image): the same current public dataset as map, database and filters, so every number
  matches (owner request 2026-12-12). The frozen monthly perimeter (`src/lib/data/monthly.ts`,
  `npm run stats:monthly`) no longer feeds the page or the share image; `/api/data/refresh` still reports it.
- Checks: `npm run data:live-check` (real read, counts only). Local build / e2e on the snapshot:
  `npm run build:snapshot && npm run test:e2e` (the e2e blanks AIRTABLE_*).

# Data schema

## Flow

```
data/source/irf-database.csv ──▶ scripts/import-irf-csv.mjs ──▶ data/snapshot/irf-records.json ─▶ SnapshotProvider ─┐
  + logo folder (LOGHI PLAYER) ──▶ public/logos/players/<hash>.webp + data/snapshot/logos.json                      │
  + scripts/geocode-irf.mjs    ──▶ data/snapshot/geocode-cache.json (OpenStreetMap Nominatim)                       │
Airtable "Rainmakers OS" (READ-ONLY) ──GET──▶ AirtableReadOnlyProvider ────────────────────────────────────────────┤
                                                                                                                    ▼
                        normalizeRecord(record, {logos, geo}) → dedupe()          (server only)
                                                                                                                    ▼
                        PublicPlayer[] ──▶ /api/players ──▶ map, database, embeds, hero numbers, categories, FAQ, infographic
                        (no contact detail is ever returned: /api/contact-request only records the request)
```

The provider is chosen automatically: Airtable when `AIRTABLE_TOKEN`, `AIRTABLE_BASE_ID` and `AIRTABLE_TABLE` are set, otherwise the snapshot. If Airtable fails, the last good copy (or the snapshot) is served. The browser never receives the raw record or the Airtable record id.

Logos and geocoded positions are keyed by **company name** (`nameKey()`), so they are reused when the site switches to Airtable and a record has no LOGO attachment or coordinates.

## Columns (CSV export = Airtable "Rainmakers OS")

Public data rules (P0, also in `CLAUDE.md` and `docs/PRD.md`): the importer and the normaliser read an **explicit allowlist** of columns; everything else is never read, so it cannot reach the snapshot, the API, the page payload or the downloads.

| Column | Public | Maps to |
|---|---|---|
| COMPANY NAME (`Map` in old CSVs) | ✔ | `name`, `slug` |
| WEBSITE | ✔ | `website`, `websiteHost` (normalised, tracking params removed) |
| SHORT DESCRIPTION | ✔ | `description` (cookie/404 boilerplate and CRM notes dropped by the importer) |
| MAIN TYPE (`PLAYER TYPE` in older exports) | ✔ | `categories` — **exactly one** per player. `STARTUP` (exact match, spaces/case normalised) is excluded. `mainType` keeps the master value, used only as the MAIN TYPE cell of the downloads |
| ADDRESS | ✔ | `location.address` — hidden when it contradicts REGION |
| REGION | ✔ | `location.region` (slug) |
| CITY | ✔ | `location.city` (normalised: Turin → Torino, …) |
| INDUSTRY | ✔ | `industries` (CRM notes after "\|" dropped) |
| STATUS | ✔ | `status`: ACTIVE… → `active`, DA VERIFICARE/empty → `unverified`. **INACTIVE → not public** |
| LOGO | ✘ private (never read; not in the files) | `logo` comes from the curated local files (`public/logos/players`), keyed by company name |
| OPEN STREET MAP | ✔ | `location.lat/lng` when the link carries coordinates |
| EMAIL | ✖ reserved | never read (not even requested from Airtable); not in CSV / XLSX |
| SECONDARY TYPE | ✖ reserved | never read, never used for classification or counts |
| REFERENCE, INFORMATION SOURCE, PHONE | ✖ reserved | never read; not in CSV / XLSX |
| any new master column | ✖ private by default | left out of CSV / XLSX automatically until the owner authorises it (allowlist in `src/lib/export.ts`) |
| GOOGLE MAPS LINK | ✖ | not used |

The export is upper-case: names, websites, descriptions and industries take the mixed-case spelling of `data/source/display-text.json` when it is equal ignoring case, otherwise a conservative case conversion (listed in `docs/data-quality.md`).

Other names can be mapped for the CSV import with `AIRTABLE_FIELD_MAP='{"name":"Company"}'` (keys in `src/lib/data/normalize.ts`). The live Airtable read uses the exact names of `LIVE_PUBLIC_FIELDS` (`src/lib/data/public-fields.ts`) and ignores `AIRTABLE_FIELD_MAP`.

"DA VERIFICARE", "Not Answered" and empty cells are treated as missing values.

## MAIN TYPE → PLAYER TYPE → kind of enabler (official taxonomy)

One type per player, from MAIN TYPE only (never SECONDARY TYPE). 4 kinds of enablers and 20 PLAYER
TYPEs; the public name of a type is its **official English name on both the IT and the EN site**
(never abbreviated). `rename` in `data/source/player-type-overrides.json` maps every MAIN TYPE value
(official Italian values, legacy export values, English values) to the official name; `byName`
keeps the single-organisation refinements approved earlier. Never for startups, never more than
one type. Guarded by `tests/taxonomy.test.ts`. Reconciliation with the master values:
`docs/taxonomy-reconciliation.md`.

| Kind | PLAYER TYPE (official) | key | MAIN TYPE values (IT official · legacy) |
|---|---|---|---|
| personal | UNIVERSITY COURSES | `university` | CORSI UNIVERSITARI · CORSI UNIVERSITARI PUBBLICI |
| personal | INFORMAL EDUCATION | `training` | FORMAZIONE INFORMALE · PERCORSI FORMATIVI PRIVATI, CORSI DI FORMAZIONE |
| personal | MENTORS GROUPS | `mentors` | GRUPPI DI MENTOR · EMPOWERMENT PROGRAM |
| personal | FOUNDERS GROUPS | `founders` | GRUPPI DI FOUNDERS |
| business | INCUBATORS / ACCELERATORS | `incubator` | INCUBATORI / ACCELERATORI PUBBLICI · INCUBATOR / ACCELERATOR (provisional, see reconciliation) |
| business | PRIVATE INCUBATORS / ACCELERATORS | `private-incubator` | INCUBATORI / ACCELERATORI PRIVATI |
| business | VENTURE BUILDER / STARTUP STUDIO | `venture-builder` | VENTURE BUILDER / STARTUP STUDIO · VENTURE BUILDER, STARTUP STUDIO |
| business | EVENTS / PRIZES AND AWARDS | `events` | EVENTI / PREMI · EVENTI, PREMI |
| financial | VC | `vc` | VC · INVESTOR |
| financial | BUSINESS ANGEL NETWORK | `angels` | BUSINESS ANGEL NETWORK · BAN/CLUB DEAL, BAN |
| financial | RDFIS (REGIONAL DEVELOPMENT FINANCIAL INSTITUTIONS) | `regional-finance` | FINANZIARIE REGIONALI |
| financial | CORPORATE VENTURE CAPITAL | `cvc` | CORPORATE VENTURE CAPITAL · CVC |
| financial | EQUITY CROWDFUNDING PLATFORMS | `crowdfunding` | PIATTAFORME EQUITY CROWDFUNDING · CROWDFUNDING PLATFORM, CROWDFUNDING |
| financial | FAMILY OFFICES / HOLDINGS | `family-office` | FAMILY OFFICES / HOLDINGS (master since 2026-12-04) · FAMILY OFFICES, FAMILY OFFICE |
| financial | STARTUP BANKS | `banks` | BANCHE PER STARTUP |
| environmental | INSTITUTIONS | `institution` | ISTITUZIONI · INSTITUTIONS |
| environmental | MEDIA | `media` | MEDIA |
| environmental | CATEGORY ASSOCIATIONS | `associations` | ASSOCIAZIONI DI CATEGORIA · ASSOCIATIONS |
| environmental | SCIENCE & TECHNOLOGY PARKS | `science-parks` | PARCHI SCIENTIFICI TECNOLOGICI · PST |
| environmental | COWORKING | `coworking` | COWORKING |
| — | **excluded** (kept in the master) | — | STARTUP (exact match only) |

Labels, definitions and colours live in `src/lib/data/taxonomy.ts` (kinds: personal yellow,
business cyan, financial green, environmental orange; one hue per kind, varied in lightness).

## Positions

`scripts/geocode-irf.mjs` asks Nominatim (1 request/second, generic user agent, results cached) in this order:
1. the street address, only when its province belongs to the REGION of the row → `precision: address`;
2. CITY + REGION → `precision: city`;
3. REGION → `precision: region`.

Rows without a region are not placed. Players sharing a point are fanned out on the map so each stays clickable. The profile states when a position is approximate.

## Public schema (`PublicPlayer`)

`id, slug, name, categories[], status, website, websiteHost, description, logo, industries[], location {country, region, province, city, address, lat, lng, precision, source}, mainType` — see `src/lib/data/schema.ts` (zod).

## Leads (approval queue)

The one-time sign-up (name, surname, email, consent) asked before downloads and embed codes is appended, create-only, to an Airtable table on a **separate staging base** (`AIRTABLE_LEADS_*`, `src/lib/leads-airtable.ts`). Columns: Nome, Cognome, Email, Referente, Organizzazione, Motivo, Dettaglio, Lingua, Consenso marketing, UTM, Ricevuto il, Stato (= "Da approvare"). The team approves contacts there before moving them into Rainmakers OS. The build fails if this module uses the data-base credentials, any verb other than POST, or lacks the guard against the data base id.

## Updating the data

```
npm run data:import -- data/source/irf-database.csv "<path>/LOGHI PLAYER"   # CSV + logos
npm run data:geocode                                                      # new addresses only
npm run infographic:build                                                 # downloadable PNGs
```

Every import rewrites `docs/data-quality.md` with what needs fixing in the source.

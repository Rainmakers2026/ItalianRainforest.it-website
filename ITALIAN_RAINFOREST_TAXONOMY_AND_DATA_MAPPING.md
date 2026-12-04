# Italian Rainforest — taxonomy and data mapping

Status: 2026-12-02, branch `preview/italianrainforest`. Rules: `docs/PRD.md` (P0, prevail),
`CLAUDE.md`. Taxonomy code: `src/lib/data/taxonomy.ts`; type mapping:
`data/source/player-type-overrides.json`; shaping rules: `src/lib/data/shape-record.mjs`.

## 1. Source

| | |
|---|---|
| Master | Airtable base `appvqTL4nbC6uzOQ6`, table RAINMAKERS OS `tblrIdWOLLeGADUuP` — read-only, never modified |
| Public view | "IRF Public" `viw2ITK9e32SL2MsO` — the only source of the site |
| Never used | the duplicate table "ITALIAN RAINFOREST DB/MAP" |
| Token | `AIRTABLE_TOKEN` (read-only PAT, distinct from the CRM `AIRTABLE_SYNC_PAT`; the site refuses to read if they are equal) |
| Offline copy | `data/source/irf-database.csv` (master export) + `data/source/irf-public-view.csv` (view export) → `npm run data:import` → `data/snapshot/irf-records.json` |

The live path and the importer use **one** shaping module (`shape-record.mjs`), so the snapshot is the
same dataset the live view produces (parity test in `tests/live-source.test.ts`).

## 2. Fields

Hiding a field in an Airtable view is **not** an API protection: the API returns hidden fields when
asked. Protection is server-side, two layers (`src/lib/data/public-fields.ts`):

1. **Request allowlist**: only `LIVE_PUBLIC_FIELDS` are requested (`fields[]`), so private values are
   never downloaded from Airtable.
2. **Second filter** (`keepAllowlisted`) on every record before shaping: any other key is dropped.

| Field (Airtable name) | Public value | Notes |
|---|---|---|
| COMPANY NAME | ✔ | re-cased, credential-like values refused |
| WEBSITE | ✔ | |
| SHORT DESCRIPTION | ✔ | CRM notes ("CHELONIA …") and junk removed |
| MAIN TYPE | ✔ | the only classification (see § 3) |
| ADDRESS | ✔ | checked against REGION / CITY |
| REGION | ✔ | |
| CITY | ✔ | |
| INDUSTRY | ✔ | |
| STATUS | ✔ | `ACTIVE`; INACTIVE excluded |
| GOOGLE MAPS LINK | — | not read; the files carry a link built from the public position |
| EMAIL | ✘ private | visible in the view, kept private (P0 rule 4) |
| PHONE | ✘ private | visible in the view, kept private (P0 rule 4) |
| REFERENCE | ✘ private | |
| INFORMATION SOURCE | ✘ private | |
| SECONDARY TYPE | ✘ private | no classification, filter or count |
| LOGO | ✘ private | logos come from the curated local files (`public/logos/players`), never from Airtable |
| Pasted field 1 | ✘ private | |
| any new column | ✘ private by default | published only by an explicit, reviewed change to the allowlist |

Files (CSV / XLSX), complete and filtered: `EXPORT_COLUMNS=public`, definitive (owner decision
2026-12-02) — only the 10 public columns above (✔, plus GOOGLE MAPS LINK built from the position), original
names, master relative order. Private and new columns are not in the files at all (no header, no cell).

## 3. Taxonomy (4 families, 20 PLAYER TYPEs; English names in both languages)

| Family | PLAYER TYPEs (key) |
|---|---|
| Personal enablers | UNIVERSITY COURSES (university), INFORMAL EDUCATION (training), MENTORS GROUPS (mentors), FOUNDERS GROUPS (founders) |
| Business enablers | INCUBATORS / ACCELERATORS (incubator), PRIVATE INCUBATORS / ACCELERATORS (private-incubator), VENTURE BUILDER / STARTUP STUDIO (venture-builder), EVENTS / PRIZES AND AWARDS (events) |
| Financial enablers | VC (vc), BUSINESS ANGEL NETWORK (angels), RDFIS (regional-finance), CORPORATE VENTURE CAPITAL (cvc), EQUITY CROWDFUNDING PLATFORMS (crowdfunding), FAMILY OFFICES / HOLDINGS (family-office; older values FAMILY OFFICES, FAMILY OFFICE), STARTUP BANKS (banks) |
| Environmental enablers | INSTITUTIONS (institution), MEDIA (media), CATEGORY ASSOCIATIONS (associations), SCIENCE & TECHNOLOGY PARKS (science-parks), COWORKING (coworking) |

Colours: one hue per family (`taxonomy.ts`), always paired with the label.

- MAIN TYPE only; one type, one tag, one colour per player; SECONDARY TYPE never used.
- **Exact STARTUP exclusion**: MAIN TYPE equal to `STARTUP` after normalising spaces and case.
  `VENTURE BUILDER / STARTUP STUDIO` (with or without spaces around the slash), `STARTUP BANKS` and every
  other type containing the word are enablers.
- `player-type-overrides.json` maps master values to the official types (one value, never startups);
  an official master value always wins over a per-name override.
- No invented categories: an unknown MAIN TYPE is reported by `npm run data:live-check` / the importer.

## 4. Counts (2026-12-02)

| | Snapshot (published) | Live view, real read-only check |
|---|---|---|
| Records read | public view export (CSV) over the master export | 1 370 rows (601 empty; pasted header row removed by the owner — re-checked 2026-12-02) |
| STARTUP excluded | 0 in the view (filtered upstream) | 0 |
| INACTIVE excluded | 1 | 1 |
| Publishable players | **820** | 768 → **refused** (VENTURE BUILDER / STARTUP STUDIO 0 instead of 53) |
| Families | personal 35 · business 216 · financial 271 · environmental 298 | personal 35 · business 163 · financial 271 · environmental 299 |
| Geolocated | 494 | 511 |

Per type (snapshot): university 1, training 32, mentors 1, founders 1, incubator 2, private-incubator
147, venture-builder 53, events 14, vc 156, angels 44, regional-finance 11, cvc 28, crowdfunding 18,
family-office 8, banks 6, institution 34, media 74, associations 85, science-parks 56, coworking 49
(sum 820).

## 5. View fixes needed in Airtable (owner, manual)

1. The view filter excludes every MAIN TYPE *containing* "STARTUP" → VENTURE BUILDER / STARTUP STUDIO
   disappears. Use **MAIN TYPE is not STARTUP** (exact). Until fixed, validation refuses the live data
   and the site keeps the last good dataset (snapshot).
2. 601 empty rows: add **COMPANY NAME is not empty** (≈ 40 % fewer API calls per read).
3. ~~Record `recOFcERNPXXRx9mv` with a pasted credential~~ — deleted (verified 2026-12-02). Confirm the
   revocation of that credential on the Airtable token page (not verifiable by API any more).

Public fields (P0): the audit brief of 2026-12-02 listed EMAIL among the published fields; EMAIL is a
reserved field and stays private until an explicit change of the P0 rules (see the status file).

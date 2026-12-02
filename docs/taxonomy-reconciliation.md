# Taxonomy reconciliation — MAIN TYPE → official PLAYER TYPE

Source: the latest RAINMAKERS OS export in the repository (`data/source/irf-database.csv`, 24 Nov
2026, 1,592 rows). **The live master could not be read** (no read token for base
`appvqTL4nbC6uzOQ6`): as soon as `AIRTABLE_TOKEN` is set, the same rules
(`src/lib/data/type-overrides.ts` + `src/lib/data/taxonomy.ts`) apply to the live values,
including the official Italian values (CORSI UNIVERSITARI, INCUBATORI / ACCELERATORI PUBBLICI /
PRIVATI, EVENTI / PREMI, PARCHI SCIENTIFICI TECNOLOGICI, GRUPPI DI FOUNDERS, …), and this table
must be regenerated from them.

## Export rows

| | Rows |
|---|---|
| Rows in the export | 1,592 |
| MAIN TYPE exactly `STARTUP` — excluded (kept in the master) | 772 |
| STATUS = INACTIVE — excluded | 1 |
| Repeated rows (same organisation name; 40, all without MAIN TYPE) + 2 blank rows | 42 |
| **Public players** | **777** |
| of which with a valid map position | 494 (283 without coordinates: listed in the database, not on the map; nothing invented) |

## MAIN TYPE value → PLAYER TYPE (public players)

| MAIN TYPE (export) | Players | PLAYER TYPE | Kind | Rule |
|---|---|---|---|---|
| VC | 158 | VC | financial | equal |
| INCUBATOR / ACCELERATOR | 142 | INCUBATORS / ACCELERATORS | business | **provisional**: the export does not say public / private (see "To review") |
| ASSOCIATIONS | 84 | CATEGORY ASSOCIATIONS | environmental | English legacy value |
| MEDIA | 67 | MEDIA | environmental | equal |
| PST | 56 | SCIENCE & TECHNOLOGY PARKS | environmental | PST = parco scientifico tecnologico |
| VENTURE BUILDER/STARTUP STUDIO | 52 | VENTURE BUILDER / STARTUP STUDIO | business | equal (slash spacing) |
| BAN/CLUB DEAL | 35 | BUSINESS ANGEL NETWORK | financial | legacy value |
| INSTITUTIONS | 32 | INSTITUTIONS | environmental | equal |
| COWORKING | 31 | COWORKING | environmental | equal (was merged into incubators before) |
| CVC | 26 | CORPORATE VENTURE CAPITAL | financial | abbreviation |
| CORSI DI FORMAZIONE | 22 | INFORMAL EDUCATION | personal | non-university training (was «Percorsi formativi privati») |
| CROWDFUNDING PLATFORM | 19 | EQUITY CROWDFUNDING PLATFORMS | financial | legacy value |
| PERCORSI FORMATIVI PRIVATI | 9 | INFORMAL EDUCATION | personal | as above |
| FAMILY OFFICE | 8 | FAMILY OFFICE | financial | equal |
| BANCHE PER STARTUP | 5 | STARTUP BANKS | financial | equal (IT) |
| *single organisations (byName, approved earlier)* | 31 | see below | | refinement of the export value |

### Single-organisation refinements (byName) — 31

Kept from the earlier approved rules (the Startup Weekend as events, regional financial
institutions, banks, …). They are the only places where the public type differs from the
export's MAIN TYPE: **to be confirmed or moved into MAIN TYPE in the master**, so that MAIN TYPE
alone drives the classification.

- EVENTS / PRIZES AND AWARDS (15): the 15 Startup Weekend (MAIN TYPE MEDIA ×7, INCUBATOR / ACCELERATOR ×5, CORSI DI FORMAZIONE ×2, ASSOCIATIONS ×1)
- RDFIS (6): Finlombarda Gestioni, Gepafin, SFIRS, Trentino Sviluppo (INSTITUTIONS), Friulia Finanziaria FVG (VC), Sviluppo Basilicata - T3 (INCUBATOR / ACCELERATOR)
- STARTUP BANKS (4): Emil Banca / MUG, SellaLab (COWORKING), Intesa Sanpaolo Innovation Center, Le Village by CA (INCUBATOR / ACCELERATOR)
- VC (2): Key capital (INCUBATOR / ACCELERATOR), FeatVentures (VENTURE BUILDER/STARTUP STUDIO)
- VENTURE BUILDER / STARTUP STUDIO (2): Nana Bianca (INCUBATOR / ACCELERATOR), Techbricks (VC)
- MENTORS GROUPS (1): Endeavor Italia (ASSOCIATIONS)
- UNIVERSITY COURSES (1): Contamination Lab - Università di Cagliari (CORSI DI FORMAZIONE)

## Totals by PLAYER TYPE (public dataset, 777)

| Kind | PLAYER TYPE | Players |
|---|---|---|
| personal (33) | UNIVERSITY COURSES | 1 |
| | INFORMAL EDUCATION | 31 |
| | MENTORS GROUPS | 1 |
| | FOUNDERS GROUPS | 0 |
| business (211) | INCUBATORS / ACCELERATORS | 142 |
| | PRIVATE INCUBATORS / ACCELERATORS | 0 |
| | VENTURE BUILDER / STARTUP STUDIO | 54 |
| | EVENTS / PRIZES AND AWARDS | 15 |
| financial (263) | VC | 160 |
| | BUSINESS ANGEL NETWORK | 35 |
| | RDFIS (REGIONAL DEVELOPMENT FINANCIAL INSTITUTIONS) | 6 |
| | CORPORATE VENTURE CAPITAL | 26 |
| | EQUITY CROWDFUNDING PLATFORMS | 19 |
| | FAMILY OFFICE | 8 |
| | STARTUP BANKS | 9 |
| environmental (270) | INSTITUTIONS | 32 |
| | MEDIA | 67 |
| | CATEGORY ASSOCIATIONS | 84 |
| | SCIENCE & TECHNOLOGY PARKS | 56 |
| | COWORKING | 31 |

The sum of the types and the sum of the kinds both equal 777 (`tests/taxonomy.test.ts`).

## Classified / excluded / unclassifiable / duplicates / to review

- **Classified**: 777 (all public players have one of the 20 types).
- **Excluded by the PRD**: 772 STARTUP + 1 INACTIVE (kept in the master).
- **Unclassifiable**: 0 among the named organisations (the rows without MAIN TYPE are the repeated block of the export).
- **Duplicates**: 40 repeated rows skipped (same normalised name).
- **To review**: the 142 «INCUBATOR / ACCELERATOR» (public or private? provisional INCUBATORS / ACCELERATORS until the master says INCUBATORI / ACCELERATORI PUBBLICI or PRIVATI) and the 31 byName refinements above.

# Data synchronisation (Airtable "IRF Public" → site)

One pipeline, two triggers. Source: Airtable base **RAINMAKERS_OS_PUSH DA SUPABASE**
(`appvqTL4nbC6uzOQ6`), table RAINMAKERS OS (`tblrIdWOLLeGADUuP`), view **IRF Public**
(`viw2ITK9e32SL2MsO`), read-only token `AIRTABLE_TOKEN`, allowlisted fields only.

## What updates what

| Part of the site | Updated by | When |
|---|---|---|
| Map, database, player profiles, filters, search, result counts, full / filtered downloads, embeds, page infographic | live read (`/api/players`, ISR) — `src/lib/data/provider.ts` | every 6 h, and by the monthly Vercel Cron |
| KPIs ("Cosa trovi oggi"), family / type counts ("Le categorie"), FAQ numbers, OG image | monthly perimeter (`src/lib/data/monthly.ts`) | frozen on the 1st (Europe/Rome); `data/stats/monthly-snapshot.json` takes precedence |
| Snapshot / reference, coordinates of new players, logos of new players, infographic PNG / PDF, validation report | `npm run data:sync -- --write` | extraordinary sync 2026-12-04; then monthly (GitHub Actions → pull request) |

## Commands

```
npm run data:sync                  # dry run: validation + report on screen, writes nothing
npm run data:sync -- --write       # full sync (Nominatim geocoding + logo scraping included)
npm run data:sync -- --write --no-geocode --no-logos   # Airtable only
```

A refused live read (< 50 players, < 85 % of the reference, a type with ≥ 10 players dropping to 0)
stops the sync before writing anything. The report goes to `docs/data-sync-report.md`.

## Schedule

- **Extraordinary pre-launch sync**: 2026-12-04, on the Preview (one-off; the schedule is unchanged).
- **Monthly**: 1st of every month at **03:00 UTC**, first run **2027-01-01**:
  - Vercel Cron (`vercel.json`) → `GET /api/data/refresh` (bearer `CRON_SECRET`, ≥ 32 characters, set in
    Production): validated live read, dataset cache refreshed, pages re-rendered, month frozen.
    Vercel runs crons on Production deployments only.
  - GitHub Actions (`.github/workflows/monthly-data-sync.yml`): `data:sync --write`, lint, typecheck,
    tests, then a pull request with the refreshed assets and the report as description. Runs from the
    default branch; needs the repository secrets `AIRTABLE_TOKEN`, `AIRTABLE_BASE_ID`, `AIRTABLE_TABLE`,
    `AIRTABLE_VIEW` (read-only token). Nothing is merged or deployed without a review.

## Activation checklist (production release, needs approval)

1. Production env: `CRON_SECRET` (new random value, ≥ 32 characters), the `AIRTABLE_*` read-only values.
2. GitHub repository secrets above.
3. Merge to main; after the deploy, Vercel → Settings → Cron Jobs shows `/api/data/refresh` `0 3 1 * *`.

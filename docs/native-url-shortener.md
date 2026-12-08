# Native URL shortener — `https://www.italianrainforest.org/r/<slug>`

Italian Rainforest's own short links, inside the site (Next.js on Vercel). No external service
(no Short.io / Bitly), no subscription, no API key, no database, no DNS change. Skill: `/irf-shortlink`
(any link) and `/irf-newsletter` (monthly editions). Code: `src/lib/shortlinks.ts`,
`src/app/r/[slug]/route.ts`, `scripts/shortlink.mts`, `scripts/shortlink-store.mts`; tests
`tests/shortlinks.test.ts` and the `/r/` checks of `scripts/e2e.mts`.

## 1. Architecture

| Piece | Role |
|---|---|
| `content/shortlinks.json` | **Registry**, versioned in Git: one entry per slug (destination, kind, channel, edition, creation, verification, distribution, history). One entry per line → readable diffs. |
| `src/app/r/[slug]/route.ts` | Route handler (GET / HEAD). Imports the registry **at build time** → a new or changed link is online only after an authorised deploy, together with the article it points to. |
| `src/proxy.ts` | The locale proxy skips `/r/` (no `/it/r/…` detour); the route negotiates the language itself with the same rule (`src/lib/i18n/negotiate.ts`). |
| `scripts/shortlink.mts` | CLI: `plan`, `add`, `list`, `lint`, `verify`, `report`. |
| `scripts/news.mts` | Edition links: `shortlinks`, `verify`, `links`; the campaign uses `/r/<AAMM>-email`. |

Why no database: links change rarely, must survive for years and must be reviewed before they go
online. A Git-versioned file gives history, review and rollback for free, works the same on Preview and
Production, and costs nothing. Supabase is not touched.

## 2. Redirect rules (security)

- **Internal destinations only.** A destination is a path (`/#map`, `/news`, `/it/news/radar-2026-12`),
  never a URL with a host. Allowlist (locale prefix optional): `/`, `/news`, `/news/<id>`, `/privacy`.
  Optional `#section` (lowercase) and `utm_*` parameters (lowercase tokens) only.
- **Never shortened**: `/api/*` (webhooks, endpoints), `/r/*` (loops), `/newsletter/*` (double opt-in
  confirmation, unsubscribe — signed links), `/embed/*`. Refused at planning, at every registry write,
  by the tests on the committed registry, and again by the route at request time (a corrupted entry is
  never served).
- **No open redirect, no localhost / Preview target**: the `Location` header is a relative path, so
  the browser stays on the domain it asked (`italianrainforest.org` in Production). Encoded tricks
  (`%2F`, `\`, `//`, control characters) are refused.
- **307 Temporary Redirect**: destinations may change; the short URL stays. Headers: `Cache-Control:
  no-store`, `Vary: Accept-Language`, `X-Robots-Tag: noindex, nofollow`, no cookie.
- **Unknown slug → 404** (small bilingual page, `noindex`), never a fallback redirect.
- **Language**: locale-neutral destinations get `/it` or `/en` from `Accept-Language` (default `it`);
  `/it/…` and `/en/…` destinations are fixed.
- **Persistence**: slugs are never deleted or reused. Same slug + same destination = no-op. A different
  destination is refused unless the owner authorises it (`--authorize "CHANGE <slug>"`); the previous
  destination is kept in `history`. A link verified OK in Production is **distributed**: its destination
  is locked.
- Query strings sent to `/r/<slug>` are ignored: the destination is exactly the registered one.

## 3. URL conventions

| Short URL | Destination (verified in the code) |
|---|---|
| `/r/map` | `/#map` — interactive map (home, section `#map`) |
| `/r/db` | `/#database` — public database (home, anchor `#database`) |
| `/r/news` | `/news` — News section |
| `/r/radar` | `/#newsletter` — RAINFOREST RADAR sign-up (home, section `#newsletter`) |
| `/r/2612` | `/news/radar-2026-12` — edition of December 2026 (AAMM), created with the edition |

Edition links (`npm run news -- shortlinks <id> --write`), AAMM from the edition id:

| Slug | Destination | Tracking |
|---|---|---|
| `2612` | `/news/radar-2026-12` (visitor language) — `/it/…` when only one language exists | none |
| `2612-it`, `2612-en` | fixed language (bilingual editions) | none |
| `2612-<channel>` | main destination + UTM | `utm_campaign=rainforest_radar_2612` |
| `2612-en-email` | `/en/news/…` + email UTM (English part of a bilingual campaign) | email |

## 4. Channels and UTM

| Suffix | Channel | utm_source | utm_medium | utm_content |
|---|---|---|---|---|
| `-ig` | Instagram (post / bio) | instagram | social | — |
| `-igs` | Instagram Stories | instagram | social | stories |
| `-fb` | Facebook | facebook | social | — |
| `-fbs` | Facebook Stories | facebook | social | stories |
| `-li` | LinkedIn | linkedin | social | — |
| `-x` | X | x | social | — |
| `-tt` | TikTok | tiktok | social | — |
| `-email` | Email (Brevo) | newsletter | email | — |
| `-wa` | WhatsApp | whatsapp | messaging | — |

`utm_campaign`: `rainforest_radar_<AAMM>` for editions, `--campaign` (default: the slug) for other
links. Values are lowercase tokens: no personal data can be placed in a URL. The site already keeps
first-touch UTM for the session (`captureUtm`, sessionStorage) for the forms' provenance.

## 5. Verification — "usable" only after a real check in Production

`npm run shortlink -- verify (<slug>… | --edition <id> | --all) [--origin …]` (default origin
`https://www.italianrainforest.org`), also run by `npm run news -- verify <id>`. For each language when the
destination is locale-neutral:
1. `/r/<slug>` answers **307** with exactly the expected path (only a host hop of the same `/r/<slug>`,
   e.g. www → apex, is followed);
2. the destination answers **200** without further redirect;
3. every `utm_*` parameter is still in the final URL;
4. the `#section` exists in the page.

The result is recorded in the registry (`verified`). Only a successful check on
`https://www.italianrainforest.org` (or www) marks a link usable — and distributed. Checks on localhost or a
Preview are recorded as "checked outside Production" and never declare a link usable.

## 6. Monthly report (CSV)

`npm run news -- links <id>` prints, per edition, the URLs ready for Brevo and social (READY only when
verified in Production) and writes a CSV (default
`C:\Users\charl\ItalianRainforest-data\shortlinks\<id>-links.csv`, outside the repository).
`npm run shortlink -- report [--edition <id>] [--out …]` does the same for any selection. Columns:
`edition_id, slug, short_url, channel, destination, original_url, utm_source, utm_medium, utm_campaign,
utm_content, publication_status, verified_at, verified_origin, redirect_check`. UTF-8 with BOM, CRLF,
formula-injection guard (Excel and Google Sheets).

## 7. Statistics and privacy

Nothing is recorded on a click: no cookie, no IP, no fingerprinting, no analytics, no database write.
Measurement today = UTM parameters on the destination + functional checks. A future **aggregated**
click count would go in one place, `onShortLinkHit(slug)` (today an empty function), e.g. a daily
counter per slug without any personal data — only with the owner's authorisation (and, if it uses
Supabase, a migration approved by the owner). A test fails if the route starts reading IP headers,
cookies, Supabase or calling out.

## 8. Commands

```
npm run shortlink -- plan "/#map" --slug map --channels ig,li --campaign irf_map   # dry run
npm run shortlink -- add  "/#map" --slug map --channels ig,li --campaign irf_map   # registry (local)
npm run shortlink -- add  "/news" --slug promo --authorize "CHANGE promo"         # change (authorised)
npm run shortlink -- list [--edition radar-2026-12]
npm run shortlink -- lint
npm run shortlink -- verify map map-ig --origin https://www.italianrainforest.org      # after the deploy
npm run shortlink -- report --edition radar-2026-12
```

Git Bash rewrites arguments starting with `/`: run with `MSYS_NO_PATHCONV=1` (or from PowerShell);
the CLI detects the rewritten path and says so.

## 9. Publication

`add` / `news shortlinks --write` only change the local registry. Online = commit
`content/shortlinks.json` (with the edition, for edition links) → all checks (lint, typecheck, test,
build, e2e) → push / deploy **with the owner's authorisation** → `verify` on Production. The production
release procedure checks `/r/map` and a 404 in its smoke test (`docs/production-release.md`).

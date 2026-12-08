---
name: irf-shortlink
description: Native Italian Rainforest short links https://www.italianrainforest.org/r/<slug> (no external shortener) — choose destination and slug, optional channel variants with UTM (ig, igs, fb, fbs, li, x, tt, email, wa), duplicate check, registry entry, publication with an authorised deploy, live verification and CSV report. Use when the user asks for a short link / short URL / tracked link for social or email, independently of the newsletter or for an edition.
---

# /irf-shortlink — native short links `/r/<slug>`

Full text: `docs/native-url-shortener.md`. Code: `src/lib/shortlinks.ts` (rules), `src/app/r/[slug]/route.ts`
(redirect), registry `content/shortlinks.json`, CLI `npm run shortlink` (`scripts/shortlink.mts`).
No external service, no key, no database, no DNS. In Git Bash prefix commands with `MSYS_NO_PATHCONV=1`
(paths starting with "/" are rewritten otherwise); PowerShell needs nothing.

## Rules

- **Internal public pages only**: `/`, `/news`, `/news/<id>`, `/privacy` (locale prefix optional; no prefix =
  visitor language), optional `#section`. Never a URL with a host, never `/api`, `/r/`, `/newsletter/*`
  (double opt-in, unsubscribe), `/embed/*`, never a signed / personal parameter. The code refuses them —
  do not try to work around it; if a new public page must be reachable, propose an allowlist change.
- **Main link without tracking**; channel variants `<slug>-<channel>` carry UTM. UTM values are lowercase
  tokens, never personal data.
- **Never overwrite** a slug: same destination = no-op; another destination needs the owner's explicit
  authorisation for that slug (`--authorize "CHANGE <slug>"`, kept in `history`). Slugs are never deleted
  or reused. Check `list` for an existing slug of the same destination before creating a new one.
- **Publication = authorised deploy** (commit `content/shortlinks.json`, all checks green, push / deploy
  only with the owner's go). Never deploy on your own.
- **Never declare a link usable before `verify` on `https://www.italianrainforest.org`** succeeded. Checks on
  localhost / Preview are technical only. Verified-in-Production links are distributed (locked).
- No analytics, cookies, IP logging; no Supabase change. Measurement = UTM only (future aggregated counts
  need the owner's authorisation: extension point `onShortLinkHit`).

## Steps

1. Ask / confirm: destination page (verify it exists: section ids `map`, `database`, `newsletter` on the
   home; `/news`, `/news/<id>`), slug (short, lowercase, hyphens), channels (`ig igs fb fbs li x tt email wa`
   or none), campaign name (default: slug).
2. `npm run shortlink -- plan "<path>" --slug <slug> [--channels …] [--campaign …]` → show the table.
3. With the user's OK: `npm run shortlink -- add …` (local registry), `npm run shortlink -- lint`.
4. Checks: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, `npm run test:e2e`; optional local
   proof: `npm run dev` + `npm run shortlink -- verify <slugs> --origin http://localhost:3000`.
5. Commit; push / deploy **only with explicit authorisation** (Preview / Production rules in CLAUDE.md).
6. `npm run shortlink -- verify <slugs> --origin https://www.italianrainforest.org` → commit the recorded result.
7. Report: `npm run shortlink -- report [--out …]` (CSV) and a table: short URL, channel, destination, UTM,
   status (registered / checked outside Production / LIVE), verification result.

Edition links (AAMM) are created by `/irf-newsletter` (`npm run news -- shortlinks <id> --write`).

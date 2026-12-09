# Permanent Preview URL — Italian Rainforest

**Active since 2026-12-08: https://italianrainforest-preview.vercel.app/it · /en** (project domain, Git branch
`preview/italianrainforest`, owner request). Owner instruction of 2026-12-08. The team always gets the same link, and it shows the latest authorised Preview of
`preview/italianrainforest`. It is never Production, and nothing is bought.

| Role                     | URL                                                                                   | State on 2026-12-08                                                      |
| ------------------------ | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Permanent                | https://italianrainforest-preview.vercel.app/it · /en                                 | ACTIVE: project domain bound to preview/italianrainforest; → `dpl_D8A3ypPyJK3DhTrWkyHn2iSQLQkC` (93d8b63, READY), 200 (re-checked 2026-12-08 16:00 UTC) |
| Alternative              | https://italianrainforest-preview-rainmakers3.vercel.app/it                           | free, not needed if the target can be assigned                           |
| Current (until verified) | https://italian-rainforest-it-website-git-preview-it-8179d9-rainmakers3.vercel.app/it | 200 on /it and /en; automatic branch alias, follows every Preview deploy |
| Manual alias (old)       | https://italianrainforest-org.vercel.app                                              | 200; public team link created 2026-12-08 on deploy `kw8ogl7fe` (Preview, before the permanent URL); moved by hand, it does not follow by itself; not used by any integration; not Production |
| Production (untouched)   | https://italian-rainforest-it-website.vercel.app                                      | branch `main`, never touched by this procedure                           |

## Read-only audit (2026-12-08, re-checked after the owner's Vercel configuration)

The owner configured Vercel by hand on 2026-12-08:
- restored the GitHub permissions of the Vercel app;
- disconnected and reconnected the repository;
- set Ignored Build Step = "Only build pre-production";
- kept `main` as the Production branch;
- left the Production domains unchanged.

Read-only check (`vercel api` GET only, project `prj_Hz2y1dGf8efRqmcYbLfXezWw50I6`) at 16:00 UTC:

| Setting | Value read | Matches |
| --- | --- | --- |
| Git link | GitHub `Rainmakers2026/ItalianRainforest.it-website`, re-created 2026-12-08 15:48 UTC (= the reconnection); same remote as the local repository | yes |
| Production branch | `main` | yes |
| Ignored Build Step | `if [ "$VERCEL_ENV" == "preview" ]; then exit 1; else exit 0; fi` (Vercel preset "Only build pre-production": Preview builds, Production skipped) | yes |
| Project domains | `italianrainforest-preview.vercel.app` → Git branch `preview/italianrainforest`, verified; `italian-rainforest-it-website.vercel.app` (Production default), no branch | yes |
| Production | target `dpl_J4B8F9UUshqaZrJpqJgtXdwJ8vW6`, READY, 2026-11-27; `italian-rainforest-it-website.vercel.app` → it | unchanged |
| Git deployments | `gitProviderOptions.createDeployments = disabled` (still), `disableRepositoryDispatchEvents = true` | **see note** |
| Deployment Protection | `ssoProtection = null`, `passwordProtection = null` (public, no authentication) | unchanged |
| Retention | 30 days, 10 deployments kept | unchanged |

**Note: Git deployments are still disabled.**
- A push to `preview/italianrainforest` (or to any branch) creates **no** deployment. The Ignored Build Step applies
  only when Git deployments are enabled.
- Previews keep being CLI deploys (`vercel deploy --target preview`, from `preview/italianrainforest`), as before.
- To deploy on push, the owner must enable them in Vercel → Settings → Git. Not changed here.
- If enabled:
  - every pushed branch gets a Preview build, including `copy-sync/pending`;
  - a push to `main` is skipped by the Ignored Build Step (no automatic Production build).

- The latest Preview is `93d8b63` (`dpl_D8A3ypPyJK3DhTrWkyHn2iSQLQkC`, READY, 14:22 UTC).
- **The branch alias `…git-preview-it-8179d9…` already follows the CLI deploys** (it points to the latest deployment).
  - It is used by the Supabase cron `/api/newsletter/reconcile` (`supabase/sql/09_reconcile_cron.sql`), by `scripts/brevo-templates-launch.mts` and by the Preview confirmation links (`VERCEL_BRANCH_URL`).
  - It stays as it is.
- **Deployment Protection:** off (`ssoProtection = null`), so Preview deployments are public. An automation bypass exists (value not shown). Nothing to change.
- **Project domains:** see the table above (Production default + the permanent Preview domain bound to the branch).
- **Indexing: the Preview is indexable today** (re-checked 2026-12-08 on the permanent URL, the branch alias and the team alias: `index, follow`, no `X-Robots-Tag`). The problem to fix:
  - `robots.txt` has `Allow: /`;
  - the page has `<meta name="robots" content="index, follow">`;
  - there is no `X-Robots-Tag` header.
  - The canonical points to `https://www.italianrainforest.org`, which limits duplicates but does not exclude the Preview.
- **Retention:** `deploymentExpiration` keeps deployments for 30 days and 10 deployments.
  - Check that the deployment behind the alias is not removed after 30 days without deploys.
  - If needed, extend the retention of Preview deployments (free setting, needs approval).

## Configuration (step 2 done on 2026-12-08; the others need the owner's approval)

1. **Noindex — IMPLEMENTED LOCALLY 2026-12-08 (owner approval), not yet committed / deployed.** `src/lib/indexing.ts`:
   - every Vercel deployment that is not Production (`VERCEL=1`, `VERCEL_ENV` ≠ production) gets:
     - `<meta name="robots" content="noindex, nofollow">` on every page (layout default plus the pages with their own
       robots: home, privacy, embeds);
     - `X-Robots-Tag: noindex, nofollow` on every path and every host: permanent URL, branch alias, team alias,
       temporary deployment URLs;
   - Production gets `X-Robots-Tag: noindex, nofollow` on every host except `www.italianrainforest.org`, so the
     `*.vercel.app` URLs of Production deployments are covered too;
   - `robots.txt` keeps `Allow: /` so that crawlers can read the noindex; outside Production it does not announce the
     sitemap;
   - Production on the canonical host and local builds are unchanged;
   - the Preview stays public, with no authentication;
   - tests: `tests/indexing.test.ts`.
2. **DONE (2026-12-08) — permanent URL as a project domain tied to the branch** (free on Hobby):
   - `vercel api -X POST /v10/projects/<project>/domains` with `name = italianrainforest-preview.vercel.app` and `gitBranch = preview/italianrainforest`, the same as Vercel → Settings → Domains → Add → Git branch.
   - Vercel assigns the domain to every later deployment of that branch, CLI deploys included, as it already does for the branch alias.
   - If the name is refused, use the alternative `italianrainforest-preview-rainmakers3.vercel.app`. If both are refused, keep the current URL.
3. **Fallback in the deploy procedure:**
   - after each `vercel deploy --target preview`, wait for `READY`;
   - check that the permanent URL serves the new deployment;
   - only if it does not, run `vercel alias set <deployment> <permanent URL>`.
4. **Verification on two consecutive authorised deployments:**
   - `READY`;
   - alias → new `dpl_…`;
   - 200 on `/it` and `/en` from an anonymous session (curl without cookies);
   - `X-Robots-Tag: noindex`;
   - branch alias and Production unchanged.
5. **Docs:** the copy-sync PR comment (`.github/workflows/copy-sync.yml`) and the docs then point to the permanent URL.

Never touched: Production, the `main` branch, DNS and the official domain, Supabase, Airtable, Brevo, SMTP, CRM,
webhooks, short links, data, Google, Rainmakers, and Vercel protections of other projects.

## Deployment log

- **2026-12-08, `503ba24`** (deployment `n0d8nxblk`, READY): the permanent domain moved to the new deployment by itself (1st verification).
- **2026-12-08, `93d8b63`** (`dpl_D8A3ypPyJK3DhTrWkyHn2iSQLQkC`, READY 14:22 UTC): the permanent domain moved by itself at
  14:23 UTC, with no `vercel alias set` (2nd verification: **passed**).
- The branch alias and `italianrainforest-org.vercel.app` do **not** follow automatically.
  - They were moved with `vercel alias set`; both are on `dpl_D8A3…` today.
  - This is needed after every Preview deploy, so that the integrations (Supabase cron, Brevo) run the same code.
- The reconnection of the repository (15:48 UTC) left the branch binding of the permanent domain in place.
- Still check it after every deploy (rule 3 above): READY → `/v4/aliases/italianrainforest-preview.vercel.app` gives the
  new `dpl_…` → 200 on `/it` and `/en`.

## End-of-task report (always)

See CLAUDE.md § "Permanent Preview URL and end-of-task report".

- The report covers: summary, tests, local or deployed, deployed commit, Vercel state, verified permanent URL.
- The last line is `**PREVIEW ITALIAN RAINFOREST: <URL>**`.

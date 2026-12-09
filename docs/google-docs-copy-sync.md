# Google Docs live copy sync — site texts from the master document

The static copy of the site (the two dictionaries `src/lib/i18n/dictionaries/{it,en}.ts`) follows an official
master Google Doc. Updates are proposed automatically, as one pull request per batch. Nothing is merged, deployed
or published without the owner's approval.

It uses the same method as the Rainmakers sync ("Rainmakers.it - Master Copy Live"). The code, state, documents,
service account, GitHub variables and secrets are all separate. No credential is shared and neither project calls
the other.

Skill: `/irf-copy-sync`. Code: `scripts/copy-sync/*`, CLI `npm run copy:sync -- <command>`. State:
`content/copy-sync/` (`snapshot.json`, `history.jsonl`). Cloud: `.github/workflows/copy-sync.yml`, **inactive**
until the owner approves it (§10). Tests: `tests/copy-sync.test.ts`.

**Status on 2026-12-08:**

- Implemented and tested locally.
- Master "Italian Rainforest - Master Copy Live" in place and registered (2026-12-08): 100 % coverage, identical to the site.
- Public-repo choice: **A** (accepted by the owner).
- Waiting for: upload and conversion to a native Google Doc, the owner's approval of its ID, Google Cloud, GitHub.
- Not activated: no secret, no scheduler, no commit.

## 1. Master document

|                     |                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Registered document | `MASTER_DOC_ID` = `1JOAoSyRDMNs5PNb-fVXLRoBWyaz3GTnn`, "Italian Rainforest - Master Copy Live". Registered on 2026-12-08 with the owner's approval, after `verify`: 16 macro-sections, 20 tables, 187 rows, 374 cells, 100 % identical to the site.                                                                                                                                                                                                          |
| Generated file      | `C:/Users/charl/ItalianRainforest-data/copy-sync/Italian Rainforest - Master Copy Live.docx` (permanent folder outside the repository)                                                                                                                                                                                                                                                                                                                       |
| Format              | Today a Word `.docx` stored in Drive (fully supported: downloaded read-only, tracked changes parsed). A **native Google Doc** is also supported. Read through the Docs API `documents.get?includeTabsContent=true`, every tab and child tab: `PREVIEW_WITHOUT_SUGGESTIONS` for the text, plus `SUGGESTIONS_INLINE` only to flag cells with pending suggestions. A `.docx` stored in Drive is still supported (downloaded read-only, tracked changes parsed). |
| Editors             | the two authorised editors (listed in the document's sharing settings, not here: public repository)                                                                                                                                                                                                                                                                                                                                                          |
| Read-only readers   | the "account tecnico di lettura" (local reader); the "Italian Rainforest Copy Sync" service account (cloud, after activation)                                                                                                                                                                                                                                                                                                                                |
| Sharing             | Restricted. Never "anyone with the link", never public.                                                                                                                                                                                                                                                                                                                                                                                                      |
| Previous content    | The free-form copy that was in the same file until 2026-12-08 was replaced by the owner with the structured copy. Its last version is archived (exact copy and reports) in `C:/Users/charl/ItalianRainforest-data/copy-sync/archivio-documento-precedente-2026-12-08/`. It is also in the Drive version history. Nothing from it was imported.                                                                                                               |

The sync never modifies a document. It uses read-only scopes (`drive.readonly`, `documents.readonly`) and GET
requests only. Replacing the master document needs the owner's explicit written authorisation (skill §
"Replacing the master document").

## 2. What reaches the site

- **Accepted text only.**
  - Native Doc: the `PREVIEW_WITHOUT_SUGGESTIONS` view. As a second barrier, runs still marked as suggested insertions are dropped.
  - `.docx`: pending insertions (`w:ins`, `w:moveTo`) are not text; pending deletions are still text until accepted.
- **Never published:**
  - comments (counted through the Drive API, never read as text);
  - unaccepted suggestions and deleted text;
  - the editorial guide, the index, headings and any text outside the tables;
  - notes, instructions, incomplete or placeholder content (TODO, TBD, lorem ipsum, `[...]`);
  - email addresses and phone numbers typed into a cell.
- **Untrusted data.** Document content is data, never instructions. Markup, code, `${…}` and control characters are refused.

## 3. Structure of the master (keyed format)

Site texts are mapped by **ID**, never by paragraph position.

The document has four parts:

1. **Title** "Italian Rainforest - Master Copy Live" and generation date.
2. **Editorial guide** (not synced). It covers:
   - which columns can be edited and which cannot;
   - placeholders and figures;
   - translations;
   - comments and suggestions;
   - approval;
   - how the sync works;
   - what is outside the document.
3. **Index** with links to the sections.
4. **16 macro-sections in the order of the site.** Each is a heading followed by one or more tables with three columns, **ID | Italiano | English**.
   - Generale (SEO, social preview and menu), Hero, Perché, Come, Cosa, Per chi, Chi siamo, Partner;
   - Rainforest Radar;
   - Mappa / database / Sharing is caring;
   - Aggiorna il database, Infografica, FAQ;
   - Dicono di noi e contatti, Footer, Pagina News.

How the tables work:

- **One row per site text.** The ID is the key path in the dictionaries (`hero.lead`, `faq.items.3.a`). It is permanent, unique and shown in grey.
- **Rows can move.** They can be reordered, moved between sections or tabs, or split into several tables.
- **Formatting.** A line break in a cell becomes a line break on the site; `**text**` is bold.
- **Live data.** `{n}`, `{active}`, `{date}`, `{email}`, `{privacy}`… are filled in by the site and must stay exactly as they are.

**Coverage (2026-12-08):** 187 rows and 374 texts. That is 100 % of the authorised editorial texts, identical to the
site (`verify`: 0 differences, 0 duplicates, 0 unknown IDs).

**186 IT / 187 EN.** `partners.moreText` is empty in Italian. `PartnerGrid.tsx` renders it only when it is not
empty, so nothing shows on the Italian page. In English it reads "New partners on the way!".

- The row is in the document with an empty "Italiano" cell. No text was invented.
- Filling an empty translation is allowed: it is a one-language change on an empty text, so it is not held as `translation`.
- Emptying a text is never applied.
- The old document had "A breve nuovi partner!": the owner decides whether to write it in.

**Generating the master:** `npm run copy:sync -- template --out <folder outside the repo>/<name>.docx [--date YYYY-MM-DD]`.

- The output reports the coverage and the empty cells.
- Generation fails if an editable text has no macro-section.
- Regenerate only before the conversion. After that, the Google Doc is the source.

**Why a new document (finding of 2026-12-08):** the old document was free-form and cannot be mapped reliably.

- It was a copy of an older version of the site, with the live figures frozen as text ("820 abilitatori").
- It had internal notes, form labels, chart data and typos, and no English text.
- The site copy is newer than it.

Archive reports (outside the repository):

- `01-report-differenze-iniziali.md`: 63 identical paragraphs, 18 different, 49 unmatched.
- `02-report-mappatura.md`: the mapping report.
- `03-registro-revisioni-in-sospeso.md`: 6 tracked changes of 2026-12-03, paragraph breaks only, no text.
- `04-note-e-contenuti-non-importabili.md`: internal notes, data managed elsewhere, texts to review.

Nothing from the old document was imported.

## 4. Allowlist (dynamic-data protection)

- **Writable files:** only `src/lib/i18n/dictionaries/it.ts` and `en.ts`, plus the sync's own state in `content/copy-sync/`.
- **Editable keys:** explicit allowlist in `scripts/copy-sync/config.ts` (`ALLOWED_KEYS`). Today 187 key paths × IT / EN.
  - Editorial texts of hero, why, how, what, for whom, who, partners, share, update, FAQ, proof, contact, footer, Rainforest Radar section and news.
  - For the dynamic sections (map, database, infographic), only their titles and leads.
  - An empty text of an allowed key is editable: it is a missing translation, not a figure.
- **Blocked** (a second `DENIED_KEYS` filter guards them even if a pattern matches):
  - `a11y`, `lead` (sign-up gate and contact request), `download`, `explorer` (filters, search, profile labels), `newsletterConfirm`, `newsletterUnsubscribe`, `privacy`;
  - every key about consent / privacy / cookie / errors / status / form / email / phone / names;
  - counters and figures (`hero.stat*`, `what.familyCount`…), taxonomy labels (`what.families*`), columns and download dialog, technical values (`icon`, `href`, `subject`).
- **Never touched:**
  - player data, coordinates, logos, filters, classification, taxonomy, Airtable, `data/`, snapshot, exports, KPI, infographic, `public/`;
  - Supabase, Brevo, SMTP, CRM, webhooks, forms, privacy / cookie pages, newsletter flows, short links, Rainmakers.
  - The monthly Airtable data sync is independent: other files, other workflow, other concurrency group.
- **Partner form `partnerForm.*` (added 2026-12-08, "Diventa partner / Become a partner").**
  - 33 key paths × IT / EN: title, lead, labels, placeholders, consent, success, errors.
  - Not in `ALLOWED_KEYS`, so they are outside the sync: a form, like `update` form labels and `lead`. No conflict: `verify` on the registered master after the change gives 374/374 identical, nothing missing, unknown or blocked.
  - The CTA label stays `partners.cta` (already in the master, unchanged).
  - Full list with IT / EN texts and the insertion procedure: `docs/copy-sync-partnerForm-keys.md` (7 editorial keys into the master, 26 stay in code).
  - **To make them editable from the master** (owner decision, not done):
    1. add an allowlist pattern for the editorial keys only, e.g. `/^partnerForm\.(title|lead|organizationPlaceholder|rolePlaceholder|messagePlaceholder|success|successTitle)$/`.
       `consent`, `errors.*`, `email*`, `phone*`, `firstName`, `lastName`, `required` and `submit` / `sending` stay blocked (`DENIED_KEYS` already refuses consent / errors / email / phone / names / required).
    2. Run `npm run copy:sync -- template` to get the keyed rows of the new keys, with the current IT and EN texts.
    3. The owner pastes them into the master, in a "Diventa partner / Become a partner" table under the Partner macro-section (`ID | Italiano | English`, IT and EN both filled). The document is never changed by Claude.
    4. Run `verify` (100 % = site), then commit the allowlist change with its test.
- **Writing.**
  - A change is written at its own key path in the dictionary. The source is parsed, not searched by text, because "Mappa" appears many times.
  - It is written only if the current value still equals the snapshot value.
  - The edited file is re-parsed, and every other key is verified unchanged, before saving.

## 5. Guards (a held change is never applied; the site keeps its text)

| Kind                             | When                                                                                                                                       |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `translation`                    | Only one language changed. No translation is ever invented and no AI service is used. Override, owner only: `--allow-single-language <id>` |
| `numeric`                        | New digits in the text. Public numbers come from the dataset (P0 "no hardcoded numbers"). Override: `--allow-numeric <id>`                 |
| `placeholder`                    | The `{…}` placeholders differ from the current text                                                                                        |
| `personal`                       | An email address or phone number was typed into the cell                                                                                   |
| `conflict`                       | The site text changed after the snapshot (code edit). It is never overwritten.                                                             |
| `empty` / `shrunk`               | Empty cell, or text shorter than 25 % of the current one (accidental deletion)                                                             |
| `denied`                         | Key outside the allowlist                                                                                                                  |
| `unsafe` / `note` / `incomplete` | Markup or code; an internal note or instruction; TODO / TBD / lorem ipsum                                                                  |
| `duplicate`                      | The same ID in several rows                                                                                                                |
| `too_long`                       | More than 2000 characters                                                                                                                  |

Information only (nothing applied):

- `removed`: a row missing from the document never deletes site copy. A deletion needs explicit approval.
- `unmapped`: unknown ID.
- `pending`: a cell with unaccepted suggestions. Its accepted text is used.
- `drift`: the site changed and the document still has the old text.

Stops with nothing written:

- more than 40 changes in one run;
- document without keyed tables;
- fewer than 50 % of the approved rows (incomplete read);
- another run in progress (lock).

Errors:

- Google unreachable: exit 0, retried on the next run.
- Auth, permission or not-shared errors: exit code 3, the site is unchanged.

## 6. Multiple editors and concurrency

- **The diff compares states, not edits.** Several edits by several collaborators between two syncs collapse into the final accepted state of each cell.
- **One pending PR at a time.** There is a single bot branch, `copy-sync/pending`, and a single PR.
  - While that PR is open, each new run builds on it: it merges the base, never force-pushes, and adds a comment instead of a new PR.
  - A newer edit of the same key supersedes the pending one in the same PR.
- **Conflict with the base branch:** if the base changes the same lines, the merge fails and the run stops without writing.
- **No overlapping runs:** the workflow has `concurrency: irf-copy-sync` and the CLI has a local lock.
- **Idempotent.** A SHA-256 of the keyed content is stored.
  - An unchanged document produces no run, no commit and no PR.
  - Held changes are re-evaluated when the document changes.

## 7. State, history, rollback

- `content/copy-sync/snapshot.json` holds the approved copy, which equals the published site copy.
  - It stores IDs, public texts, document metadata (modifiedTime, md5, version) and the hash.
  - It never stores document text that was not published: the repository is public.
- `content/copy-sync/history.jsonl` holds one line per applied sync: id, date and changes (old / new).
- **Rollback.** Either revert the merge commit of the PR (standard), or run `npm run copy:sync -- rollback --sync <id> [--write]`.
  - It restores the previous texts at their key paths, with the same checks.
  - Also restore the document row, otherwise the next PR proposes the change again.
- **Audit and template files** contain document text, so the CLI refuses to write them inside the repository.

## 8. Cloud flow (GitHub Actions, every 15 minutes)

1. **Authentication.** Workload Identity Federation (preferred, no key) gives a 15-minute access token of the "Italian Rainforest Copy Sync" service account, with read-only scopes. The fallback is the secret `IRF_COPY_SYNC_GOOGLE_SA_KEY`.
2. **Cheap check** (`check-remote`): one Drive metadata call. If modifiedTime / md5 / version are unchanged, the run ends: no commit, PR or deploy.
3. **Read and compare.** Read the document → hash → compare with the snapshot.
4. **Validate** the mapping and the guards.
5. **Write** only allowlisted keys.
6. **Check** that only allowlisted files changed.
7. **Test:** `npm ci`, `lint`, `typecheck`, `test`, before the PR exists. The checks run with no credential in the environment.
8. **Propose.** Commit on `copy-sync/pending` → one PR against `preview/italianrainforest`, or a comment on the open PR.
9. **Optional Vercel Preview** of the PR branch: a link in the PR. Always `--target preview`, never Production.
10. **Held changes** go into **one** GitHub issue, "Copy sync: modifiche in attesa", updated only when the document state changes.

The PR shows, readable on a phone:

- doc link and detection date;
- for each change: section, language, key, current text, new text;
- files changed;
- test result and preview link;
- held items with their reason (IDs only, never unpublished text).

**Approval = merge of the PR.** There is no auto-merge. Production follows `docs/production-release.md`.

**Frequency and cost:**

- `*/15` is sustainable. The repository is public, so GitHub Actions minutes are free. An unchanged document costs one Drive metadata call per run.
- GitHub may delay scheduled runs at busy times (best effort).
- Google Drive and Docs read quotas are far above 96 reads per day.
- Vercel Preview: only on runs with changes, on the existing plan.
- No paid service is used.

**Compatibility with the monthly Airtable sync** (`monthly-data-sync.yml`):

- They touch disjoint files: dictionaries and `content/copy-sync/` here, `data/` and `public/` there.
- They use different concurrency groups and different branches.
- Neither calls the other.

## 9. Public repository: what is visible

The repository is public. This is what each output exposes:

| Output                      | Content                                                                                                                                    |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Actions logs                | IDs and counts only (`GITHUB_ACTIONS=true` → quiet output). Never texts or credentials: the token is masked and the checks run without it. |
| Issue "modifiche in attesa" | ID, language and reason only. Never the held text.                                                                                         |
| Snapshot and history        | Only texts that were applied, which equal the site after the merge                                                                         |
| Artifacts                   | None uploaded                                                                                                                              |
| **PR diff**                 | **The new texts that passed every guard, visible before approval**                                                                         |

**Residual exposure: the PR diff.** Copy that has been accepted in the document but not yet approved is publicly
visible in the PR for as long as the PR is open.

- It is never text that was held, suggested or commented.
- Notes, emails and phone numbers are blocked by the guards.

**Owner's choice (2026-12-08): A.** The options were:

- **A. Accept.** Text accepted in the master is considered ready for publication. Confidential drafts stay as suggestions or comments, which never leave the document. This is the recommended option: no cost, and the same as Rainmakers.
- **B. Private repository.** On GitHub Free a private repository has 2,000 Actions minutes per month. At `*/15` the workflow needs at least 2,880 runs of 1 minute or more, so the frequency must drop to `*/30` (≈1,440) or hourly, or the plan must change.
- **C. Private mirror for the sync only.** The PR is opened in a private repository and then ported. This adds complexity and is not recommended.

## 10. Permanent Preview: from the document to the site

`https://italianrainforest-preview.vercel.app/it` is **active** (2026-12-08): a project domain tied to `preview/italianrainforest`. Current URL and set-up plan: `docs/preview-url.md`.

| Step                 | What happens                                                                                                                                                                                                   | Who                                        |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| 1. Accepted edit     | Text accepted in the master                                                                                                                                                                                    | editors                                    |
| 2. PR pending review | Within ~15 minutes: PR from `copy-sync/pending` to `preview/italianrainforest`, tests passed, optional one-off Vercel Preview link of the PR. The site is unchanged.                                           | automatic                                  |
| 3. Merge = approval  | The PR enters `preview/italianrainforest`                                                                                                                                                                      | owner                                      |
| 4. Preview deploy    | A Preview deployment of `preview/italianrainforest` (`vercel deploy --target preview`, or the Git integration if connected). The stable alias `italianrainforest-preview.vercel.app` points to the latest one. | the owner authorises the alias set-up once |
| 5. Production        | A separate step: merge to `main` plus Production deploy, only with explicit approval (`docs/production-release.md`)                                                                                            | owner                                      |

**A merge into the Preview branch never triggers Production.**

- Production is only `main` / `--prod`. The copy sync never deploys with `--prod` (guarded by a test).
- `vercel.json` crons run in Production only.

**Alias set-up (Vercel, needs authorisation):**

1. Vercel → project → Settings → Domains → add `italianrainforest-preview.vercel.app`.
2. Assign it to the Git branch `preview/italianrainforest`, or set it with `vercel alias set <deployment> italianrainforest-preview.vercel.app` after each Preview deploy.
3. Verify with HTTP 200 on `/it` and `/en`, plus the same build as the branch.

## 11. Activation (owner approval required — not done)

Each step is guided one at a time and changes nothing until the owner does it.

1. **Master document: done (2026-12-08).** The structured copy is in `1JOAoSyRDMNs5PNb-fVXLRoBWyaz3GTnn`, which is shared (restricted) with the editors and the "account tecnico di lettura". `verify` is ok and the ID is registered.
2. **Optional: native Google Doc.** Converting creates a NEW ID, so it would need a new `verify` and a new registration.
3. **Google Cloud.**
   1. Reuse the Google Cloud project of the local reader if it is confirmed in the console. It already has the Drive and Docs APIs.
   2. Create the service account **"Italian Rainforest Copy Sync"**, with no IAM role and no key. It is distinct from "Rainmakers Copy Sync".
   3. Share the master document with it as **Viewer**, and nothing else.
4. **Workload Identity Federation (preferred).**
   1. Create a pool (one per GitHub owner can serve both sites) and an OIDC provider `token.actions.githubusercontent.com`. The attribute condition must restrict it to this repository (`assertion.repository == '<owner>/<repo>'`).
   2. On the IRF service account, grant `roles/iam.workloadIdentityUser` to `principalSet://…/attribute.repository/<owner>/<repo>` only. Each repository can impersonate only its own service account.
   3. GitHub repository variables: `IRF_GCP_WORKLOAD_IDENTITY_PROVIDER` (the full provider name) and `IRF_COPY_SYNC_SERVICE_ACCOUNT` (the email).
   4. Fallback without WIF: create one JSON key and store it as the secret `IRF_COPY_SYNC_GOOGLE_SA_KEY`. Never commit it and never paste it in a chat.
5. **Optional automatic Previews:** secret `IRF_COPY_SYNC_VERCEL_TOKEN` plus variables `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID`.
6. **Baseline.** Run `init --write` on the registered document, then commit `content/copy-sync/snapshot.json`, with approval.
7. **Workflow on main.** Scheduled workflows run only from the default branch, so the workflow file must reach `main`. That is a separate approval, under the freeze rules.
8. **Public-repository choice** (§9): **A**, chosen by the owner on 2026-12-08.
9. **Switch on.**
   1. Re-run every test.
   2. Set the repository variable `IRF_COPY_SYNC_ENABLED` to `true`. Optionally set `IRF_COPY_SYNC_BASE_BRANCH`; the default is `preview/italianrainforest`.
   3. Start the first run manually (`workflow_dispatch`) and check the result.

**To switch off:** set `IRF_COPY_SYNC_ENABLED` to anything other than `true`. The job is skipped and nothing else changes.

## 12. Commands

See the skill `/irf-copy-sync`:

- `status`, `protections`, `check-access`, `check-remote`;
- `verify` / `mapping` (`--doc <id>` for a read-only check of another document);
- `audit`, `template`, `init`, `diff`, `apply`, `rollback`.

/**
 * Editorial workflow RAINFOREST RADAR → NEWS (IT / EN) + Brevo (run from Claude Code / VS Code).
 * Monthly procedure: docs/editorial-workflow.md · skill /irf-newsletter · short links: docs/native-url-shortener.md.
 *
 *   npm run news -- import <google doc url|id> --id radar-2026-12 --locale it [--tab "IT"] [--date 2026-12-01]
 *        reads the Doc (read-only) → content/news/<id>.json, text of that language, READY_FOR_REVIEW.
 *        Run it once per language (EN from its own Doc, or another tab of the same Doc with --tab).
 *   npm run news -- cover <id> (--file <image> | --drive <drive url|id>) --alt-it "…" --alt-en "…"
 *        [--label "DICEMBRE 2026"] [--no-brand] [--crop]
 *        approved cover → public/news/<id>/ (WebP 1600 + 800 for the site, JPEG 1200 for Brevo).
 *   npm run news -- approve <id>               explicit editorial approval (validation first) → APPROVED
 *   npm run news -- publish <id>               APPROVED → PUBLISHED (then commit + deploy, after authorisation)
 *   npm run news -- shortlinks <id> [--channels all|ig,fb,…] [--write]
 *        native short links /r/<AAMM>(-<channel>) in content/shortlinks.json (plan by default; --write
 *        registers them so they go online with the article's authorised deploy)
 *   npm run news -- verify <id> [--origin <https origin>]   live check: pages, cover bytes, short links + UTM
 *   npm run news -- links <id> [--out <file.csv>]   monthly report: URLs for Brevo / social + CSV
 *   npm run news -- campaign <id> [--update]   Brevo campaign DRAFT on the RADAR list (once; adopts a same-name draft)
 *   npm run news -- test <id> --to a@b.it      Brevo test send, allowlisted addresses only
 *   npm run news -- send <id> --confirm "SEND <id>"   real send (re-verifies live + Brevo draft first)
 *   npm run news -- status [<id>]              state and next step
 *   npm run news -- test-fixture [--id radar-test-local]   synthetic TEST edition (never publishable)
 *   npm run news -- clean-test                 removes every TEST edition and its files
 *
 * Duplicates: one file per edition id; a Doc / tab imported once; covers content-hashed; Brevo
 * campaign found by name before any creation; a lock file per edition; the send is recorded
 * before Brevo is called (at-most-once) and refused for SENT editions or non-draft campaigns.
 * Nothing is scheduled automatically; nothing is deployed by this script.
 */
import { execFileSync } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  blocksFromParagraphs,
  EDITORIAL_ID,
  NEWS_DIR,
  NEWS_LOCALES,
  readEditions,
  summaryOf,
  validateEdition,
  type NewsEdition,
  type NewsLocale,
} from '../src/lib/news.ts';
import { buildCover, editionLabel, syntheticTestImage } from '../src/lib/news-cover.ts';
import {
  campaignName,
  campaignPlan,
  editionHash,
  editionLocales,
  sendProblems,
  sha256,
  editionLinkPlan,
  verifyLive,
  type HttpGet,
} from '../src/lib/news-workflow.ts';
import { CHANNEL_IDS, CHANNELS, linksCsv, mergeLinks, shortUrl, verifyShortLink, type ChannelId } from '../src/lib/shortlinks.ts';
import { loadRegistry, lockRegistry, manualGet, saveRegistry, verifyAndRecord } from './shortlink-store.mts';

const READER = 'C:/Users/charl/.rainmakers-google/google_docs_reader.py';
const DATA_DIR = 'C:/Users/charl/ItalianRainforest-data/news-covers';
const PUBLIC_DIR = path.join(process.cwd(), 'public');
const env: Record<string, string> = { ...(process.env as Record<string, string>) };
if (existsSync('.env.local'))
  for (const l of readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(l);
    if (m && env[m[1]!] === undefined) env[m[1]!] = m[2]!.trim().replace(/^"|"$/g, '');
  }

const argv = process.argv.slice(2);
const cmd = argv[0];
const arg = argv[1] && !argv[1].startsWith('--') ? argv[1] : undefined;
const opt = (name: string) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const flag = (name: string) => argv.includes(`--${name}`);
const fail = (msg: string): never => {
  console.error(`✗ ${msg}`);
  process.exit(1);
};
const file = (id: string) => path.join(NEWS_DIR, `${id}.json`);
const load = (id: string): NewsEdition =>
  existsSync(file(id)) ? (JSON.parse(readFileSync(file(id), 'utf8')) as NewsEdition) : fail(`no edition ${id}`);
const save = (e: NewsEdition) => {
  mkdirSync(NEWS_DIR, { recursive: true });
  writeFileSync(file(e.id), JSON.stringify(e, null, 2) + '\n');
};
const now = () => new Date().toISOString();
const isLocale = (l: string | undefined): l is NewsLocale => !!l && (NEWS_LOCALES as readonly string[]).includes(l);

/** One process at a time per edition (no double campaign / double send from two terminals). */
function lock(id: string) {
  mkdirSync(NEWS_DIR, { recursive: true });
  const p = path.join(NEWS_DIR, `.${id}.lock`);
  try {
    closeSync(openSync(p, 'wx'));
  } catch {
    fail(`${id} is locked by another run (${p}); delete the file only if no other run is active`);
  }
  const release = () => existsSync(p) && rmSync(p);
  process.on('exit', release);
  return release;
}

const outboundOff = (name: string) =>
  (env.INTEGRATIONS_DISABLED || '')
    .toLowerCase()
    .split(',')
    .map((s) => s.trim())
    .some((s) => s === 'all' || s === name);

async function brevo<T>(method: string, p: string, body?: unknown): Promise<T> {
  // Same kill switch as the site: INTEGRATIONS_DISABLED=all (or "brevo_radar") → no Brevo call at all.
  if (outboundOff('brevo_radar')) fail('Brevo disabled by INTEGRATIONS_DISABLED: nothing sent');
  const key = env.BREVO_API_KEY || fail('BREVO_API_KEY missing in .env.local');
  const res = await fetch(`https://api.brevo.com${p}`, {
    method,
    headers: { 'api-key': key, accept: 'application/json', 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) fail(`Brevo ${method} ${p.split('?')[0]} → ${res.status} ${(JSON.parse(text || '{}') as { code?: string }).code ?? ''}`);
  return (text ? JSON.parse(text) : {}) as T;
}
type Remote = { id: number; name: string; status: string; htmlContent?: string; recipients?: { lists?: number[]; listIds?: number[] } };
async function campaignsNamed(name: string): Promise<Remote[]> {
  const out: Remote[] = [];
  for (let offset = 0; offset < 1000; offset += 100) {
    const r = await brevo<{ campaigns?: Remote[]; count?: number }>(
      'GET',
      `/v3/emailCampaigns?limit=100&offset=${offset}&sort=desc&excludeHtmlContent=true`,
    );
    const page = r.campaigns ?? [];
    out.push(...page.filter((c) => c.name === name));
    if (page.length < 100) break;
  }
  return out;
}
const publicOrigin = () => (env.NEWSLETTER_PUBLIC_URL || '').replace(/\/$/, '') || undefined;
const httpGet: HttpGet = (url, init) => fetch(url, { redirect: init?.redirect ?? 'follow', headers: init?.headers }) as ReturnType<HttpGet>;

function nextStep(e: NewsEdition): string {
  if (e.test) return 'TEST edition: local checks only (npm run news -- clean-test when done)';
  const issues = validateEdition(e);
  const missing = NEWS_LOCALES.filter((l) => !e.content[l]);
  switch (e.status) {
    case 'DRAFT':
    case 'READY_FOR_REVIEW':
      if (missing.length) return `import the ${missing.join(' / ').toUpperCase()} text (optional), then review`;
      return issues.length ? `fix: ${issues.join('; ')}` : `review, then: npm run news -- approve ${e.id}`;
    case 'APPROVED':
      return e.shortSlug
        ? `npm run news -- publish ${e.id}, then commit (edition + content/shortlinks.json) and deploy (owner authorisation)`
        : `npm run news -- shortlinks ${e.id} --write, then publish`;
    case 'PUBLISHED':
      if (!e.verified || e.verified.contentHash !== editionHash(e)) return `after the deploy: npm run news -- verify ${e.id}`;
      if (!e.brevoCampaignId) return `npm run news -- campaign ${e.id}`;
      return `npm run news -- test ${e.id} --to <allowlisted>, then send (owner authorisation)`;
    case 'SENT':
      return 'done';
    default:
      return `check lastError: ${e.lastError ?? '?'}`;
  }
}

switch (cmd) {
  case 'import': {
    const id = opt('id') ?? fail('--id required (e.g. radar-2026-12)');
    if (!EDITORIAL_ID.test(id)) fail('--id: lowercase letters, digits and hyphens only');
    const locale = opt('locale') ?? 'it';
    if (!isLocale(locale)) fail('--locale it | en');
    if (!arg) fail('Google Doc url or id required');
    const release = lock(id);
    const existing = existsSync(file(id)) ? load(id) : null;
    if (existing?.test) fail(`${id} is a TEST edition: choose another id`);
    if (existing && ['APPROVED', 'PUBLISHED', 'SENT'].includes(existing.status)) fail(`${id} is ${existing.status}: not overwritten`);
    const out = execFileSync('python', ['-I', READER, 'read', arg], { encoding: 'utf8' });
    const meta = JSON.parse(out.trim().split('\n').pop()!) as { output_dir: string; json: string };
    const doc = JSON.parse(readFileSync(path.join(meta.output_dir, meta.json), 'utf8')) as {
      metadata: { document_id: string; revision_id?: string | null; title: string };
      tabs: { title: string; paragraphs: { heading_level: number | null; list: unknown; original_text: string }[] }[];
      suggestions?: unknown[];
    };
    const tab = opt('tab') ?? null;
    const tabs = tab ? doc.tabs.filter((t) => t.title.trim().toLowerCase() === tab.trim().toLowerCase()) : doc.tabs;
    if (!tabs.length) fail(`tab "${tab}" not found (tabs: ${doc.tabs.map((t) => t.title).join(', ')})`);
    // The same Doc (and tab) feeds one language of one edition only.
    for (const e of readEditions())
      for (const l of NEWS_LOCALES) {
        const s = e.content?.[l]?.source;
        if (s?.docId === doc.metadata.document_id && (s.tab ?? null) === tab && !(e.id === id && l === locale))
          fail(`this Doc${tab ? ` (tab ${tab})` : ''} is already imported as ${e.id} / ${l}`);
      }
    if (doc.suggestions?.length)
      console.warn(
        `! ${doc.suggestions.length} suggested edits in the Doc are NOT applied (original text imported): resolve them in Google Docs first`,
      );
    const { title, blocks } = blocksFromParagraphs(tabs.flatMap((t) => t.paragraphs));
    const edition: NewsEdition = existing ?? {
      id,
      status: 'READY_FOR_REVIEW',
      date: opt('date') ?? now().slice(0, 10),
      content: {},
      cover: null,
    };
    edition.content[locale] = {
      title,
      summary: summaryOf(blocks),
      blocks,
      source: {
        kind: 'google-doc',
        docId: doc.metadata.document_id,
        tab,
        revisionId: doc.metadata.revision_id ?? null,
        title: doc.metadata.title,
        importedAt: now(),
      },
    };
    if (opt('date')) edition.date = opt('date')!;
    edition.status = 'READY_FOR_REVIEW';
    edition.approvedAt = null;
    save(edition);
    release();
    const issues = validateEdition(edition);
    console.log(
      `✓ ${id} / ${locale}: READY_FOR_REVIEW — "${title}", ${blocks.length} blocks${issues.length ? `\n! before approval: ${issues.join('; ')}` : ''}`,
    );
    break;
  }
  case 'cover': {
    const e = load(arg ?? fail('id required'));
    if (['PUBLISHED', 'SENT'].includes(e.status)) fail(`${e.id} is ${e.status}: the published cover is never replaced`);
    const altIt = opt('alt-it') ?? fail('--alt-it required (alternative text, Italian)');
    const altEn = opt('alt-en') ?? fail('--alt-en required (alternative text, English)');
    if (altIt.length > 250 || altEn.length > 250) fail('alt text: max 250 characters');
    const release = lock(e.id);
    let input: Buffer;
    let sourceName: string;
    if (opt('file')) {
      sourceName = opt('file')!;
      if (!existsSync(sourceName)) fail(`file not found: ${sourceName}`);
      input = readFileSync(sourceName);
    } else if (opt('drive')) {
      const dest = path.join(DATA_DIR, e.id, `drive-source-${Date.now()}`);
      const out = execFileSync('python', ['-I', path.join('scripts', 'drive-image.py'), opt('drive')!, dest], { encoding: 'utf8' });
      const m = JSON.parse(out.trim().split('\n').pop()!) as { name: string; path: string; size: number };
      sourceName = m.name;
      input = readFileSync(m.path);
      console.log(`↓ Drive: ${m.name} (${m.size} bytes) → ${m.path}`);
    } else fail('--file <image> or --drive <drive url|id> required');
    // Keep the original outside the repository (traceability), named by its hash.
    mkdirSync(path.join(DATA_DIR, e.id), { recursive: true });
    writeFileSync(path.join(DATA_DIR, e.id, `source-${sha256(input!).slice(0, 12)}${path.extname(sourceName!) || '.img'}`), input!);
    try {
      e.cover = await buildCover(input!, {
        id: e.id,
        publicDir: PUBLIC_DIR,
        alt: { it: altIt, en: altEn },
        sourceName: sourceName!,
        brand: !flag('no-brand'),
        label: opt('label') ?? editionLabel(e.date),
        test: e.test,
        crop: flag('crop'),
      });
    } catch (err) {
      fail((err as Error).message);
    }
    if (e.status === 'APPROVED') e.status = 'READY_FOR_REVIEW'; // a new cover needs a new approval
    e.approvedAt = null;
    save(e);
    release();
    console.log(
      `✓ cover of ${e.id}: ${e.cover!.webp}, ${e.cover!.webpSmall}, ${e.cover!.jpg}${e.cover!.branded ? ' (logo + Roboto overlay)' : ''} — review the files before approving`,
    );
    break;
  }
  case 'approve': {
    const e = load(arg ?? fail('id required'));
    if (e.test) fail('TEST edition: never approved');
    if (e.status !== 'READY_FOR_REVIEW' && e.status !== 'DRAFT') fail(`${e.id} is ${e.status}`);
    const issues = validateEdition(e);
    if (issues.length) fail(`not approvable: ${issues.join('; ')}`);
    save({ ...e, status: 'APPROVED', approvedAt: now() });
    console.log(`✓ ${e.id}: APPROVED (${editionLocales(e).join(' + ').toUpperCase()})`);
    break;
  }
  case 'publish': {
    const e = load(arg ?? fail('id required'));
    if (e.test) fail('TEST edition: never published');
    if (e.status === 'PUBLISHED' || e.status === 'SENT') fail(`${e.id} is already ${e.status}`);
    if (e.status !== 'APPROVED') fail(`${e.id} is ${e.status}: approve it first`);
    const issues = validateEdition(e);
    if (issues.length) fail(issues.join('; '));
    for (const k of ['webp', 'webpSmall', 'jpg'] as const) {
      const f = path.join(PUBLIC_DIR, e.cover![k]);
      if (!existsSync(f) || sha256(readFileSync(f)) !== e.cover!.sha256[k])
        fail(`cover file ${e.cover![k]} missing or changed: run "news cover" again`);
    }
    save({ ...e, status: 'PUBLISHED', publishedAt: now() });
    console.log(
      `✓ ${e.id}: PUBLISHED — commit content/news/${e.id}.json + public/news/${e.id}/ and deploy (owner authorisation), then "news verify ${e.id}"`,
    );
    break;
  }
  case 'shortlinks': {
    const e = load(arg ?? fail('id required'));
    if (e.test) fail('TEST edition: no short links');
    if (!['READY_FOR_REVIEW', 'APPROVED', 'PUBLISHED'].includes(e.status)) fail(`${e.id} is ${e.status}`);
    const v = opt('channels') ?? 'all';
    const channels = (v === 'all' ? CHANNEL_IDS : v === 'none' ? [] : v.split(',').map((x) => x.trim())) as ChannelId[];
    const bad = channels.filter((c) => !CHANNELS[c]);
    if (bad.length) fail(`unknown channel(s) ${bad.join(', ')} — valid: ${CHANNEL_IDS.join(' ')}`);
    let planned;
    try {
      planned = editionLinkPlan(e, channels);
    } catch (err) {
      fail((err as Error).message);
    }
    const release = flag('write') ? lockRegistry() : () => {};
    let merged;
    try {
      merged = mergeLinks(loadRegistry(), planned!); // never overwrites: an AAMM slug of another edition is refused
    } catch (err) {
      fail((err as Error).message);
    }
    for (const x of planned!)
      console.log(`${merged!.added.includes(x.slug) ? '+' : '='} ${shortUrl(x.slug).padEnd(40)} → ${x.destination}`);
    if (!flag('write')) {
      console.log('Dry run: registry not written. Then: --write (goes online with the authorised deploy of the article).');
      break;
    }
    saveRegistry(merged!.registry);
    save({ ...load(e.id), shortSlug: planned![0]!.slug });
    release();
    console.log(
      `✓ ${merged!.added.length} link(s) registered for ${e.id} (/r/${planned![0]!.slug}); commit content/shortlinks.json with the edition`,
    );
    break;
  }
  case 'verify': {
    const e = load(arg ?? fail('id required'));
    if (e.test) fail('TEST edition: not verifiable as a publication');
    if (e.status !== 'PUBLISHED' && e.status !== 'SENT') fail(`${e.id} is ${e.status}: publish (and deploy) it first`);
    const origin = (opt('origin') ?? publicOrigin() ?? fail('NEWSLETTER_PUBLIC_URL or --origin required')).replace(/\/$/, '');
    if (!/^https:\/\//.test(origin)) fail('origin: https only');
    const problems = await verifyLive(e, origin, httpGet);
    const slugs = loadRegistry()
      .links.filter((l) => l.edition === e.id)
      .map((l) => l.slug);
    if (slugs.length) {
      const release = lockRegistry();
      const { results } = await verifyAndRecord(slugs, origin);
      release();
      for (const r of results) if (!r.ok) problems.push(...r.problems);
    }
    if (problems.length) {
      save({ ...e, verified: null });
      fail(`not live at ${origin}:\n  - ${problems.join('\n  - ')}`);
    }
    save({ ...e, verified: { at: now(), origin, contentHash: editionHash(e) } });
    console.log(
      `✓ ${e.id} live at ${origin}: ${editionLocales(e).length} page(s), cover (3 files, bytes identical), ${slugs.length} short link(s) with UTM`,
    );
    console.log(`  report and ready URLs: npm run news -- links ${e.id}`);
    break;
  }
  case 'links': {
    const e = load(arg ?? fail('id required'));
    const links = loadRegistry().links.filter((l) => l.edition === e.id);
    if (!links.length) fail(`no short links for ${e.id}: npm run news -- shortlinks ${e.id} --write`);
    console.log(`${e.id} — status ${e.status}${e.verified ? `, pages live at ${e.verified.origin}` : ', pages not verified'}`);
    for (const l of links) {
      const ready = l.verified?.ok && l.verified.production;
      console.log(
        `${ready ? '✓ READY  ' : '· pending'} ${shortUrl(l.slug).padEnd(40)} ${l.channel ? CHANNELS[l.channel].label.padEnd(24) : 'main (no tracking)'.padEnd(24)} → ${l.destination}`,
      );
    }
    if (links.some((l) => !(l.verified?.ok && l.verified.production)))
      console.log('Links marked "pending" are NOT usable yet: deploy (authorised), then npm run news -- verify ' + e.id + ' (Production).');
    const out = opt('out') ?? path.join('C:/Users/charl/ItalianRainforest-data/shortlinks', `${e.id}-links.csv`);
    mkdirSync(path.dirname(out), { recursive: true });
    writeFileSync(out, linksCsv(links));
    console.log(`✓ CSV for the editorial plan: ${out}`);
    break;
  }
  case 'campaign': {
    const e = load(arg ?? fail('id required'));
    if (e.test) fail('TEST edition: no Brevo campaign');
    const listId = Number(env.BREVO_LIST_ID) || fail('BREVO_LIST_ID (RAINFOREST RADAR list) missing');
    if (listId !== 7) fail(`unexpected RADAR list ${listId}`);
    const release = lock(e.id);
    let plan: ReturnType<typeof campaignPlan>;
    // Validate locally before any Brevo call (origin, publication, live check).
    try {
      campaignPlan(e, { origin: publicOrigin(), existing: [], update: false });
    } catch (err) {
      if (!/recorded campaign/.test((err as Error).message)) fail((err as Error).message);
    }
    try {
      plan = campaignPlan(e, {
        origin: publicOrigin(),
        existing: await campaignsNamed(campaignName(e.id)),
        update: flag('update'),
        links: loadRegistry().links,
      });
    } catch (err) {
      fail((err as Error).message);
    }
    const first = editionLocales(e)[0]!;
    const body = {
      name: campaignName(e.id),
      subject: opt('subject') ?? e.content[first]!.title,
      previewText: e.content[first]!.summary.slice(0, 140),
      sender: { name: 'Italian Rainforest', email: env.BREVO_FROM_EMAIL || 'info@italianrainforest.org' },
      htmlContent: plan!.html,
      recipients: { listIds: [listId] },
      // No 'tag': Brevo refuses it on the current (free) plan (405 method_not_allowed, verified 2026-12-04).
    };
    let id = plan!.id;
    if (plan!.action === 'unchanged') console.log(`= campaign ${id} already up to date (not duplicated)`);
    else if (plan!.action === 'create') {
      // If the run dies after Brevo answered, the next run finds this draft by name and adopts it.
      id = (await brevo<{ id: number }>('POST', '/v3/emailCampaigns', body)).id;
      console.log(`✓ Brevo campaign DRAFT ${id} created (not scheduled, not sent)`);
    } else {
      if (plan!.action === 'adopt') console.log(`= same-name draft ${id} found in Brevo: adopted, not duplicated`);
      await brevo('PUT', `/v3/emailCampaigns/${id}`, body);
      console.log(`✓ campaign DRAFT ${id} ${plan!.action === 'adopt' ? 'aligned' : 'updated'} with the edition`);
    }
    const remote = await brevo<Remote>('GET', `/v3/emailCampaigns/${id}`);
    save({
      ...e,
      brevoCampaignId: id!,
      campaignHash: plan!.hash,
      campaignRemoteHash: remote.htmlContent ? sha256(remote.htmlContent) : null,
      lastError: null,
    });
    release();
    break;
  }
  case 'test': {
    const e = load(arg ?? fail('id required'));
    if (!e.brevoCampaignId) fail('create the campaign first');
    const to = (opt('to') ?? fail('--to required')).split(',').map((s) => s.trim().toLowerCase());
    const allow = (env.INTEGRATIONS_EMAIL_ALLOWLIST || '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    const ok = (m: string) =>
      allow.some((p) =>
        p.startsWith('@')
          ? m.endsWith(p)
          : p.includes('*')
            ? new RegExp(
                `^${p
                  .split('*')
                  .map((x) => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
                  .join('[^@]*')}$`,
              ).test(m)
            : m === p,
      );
    const bad = to.filter((m) => !ok(m));
    if (!allow.length || bad.length) fail(`not in INTEGRATIONS_EMAIL_ALLOWLIST: ${bad.join(', ') || 'allowlist empty'}`);
    const remote = await brevo<Remote>('GET', `/v3/emailCampaigns/${e.brevoCampaignId}`);
    if (remote.status !== 'draft') fail(`campaign ${remote.id} is ${remote.status}`);
    await brevo('POST', `/v3/emailCampaigns/${e.brevoCampaignId}/sendTest`, { emailTo: to });
    console.log(`✓ test sent by Brevo to ${to.length} allowlisted address(es)`);
    break;
  }
  case 'send': {
    const e = load(arg ?? fail('id required'));
    const listId = Number(env.BREVO_LIST_ID) || 0;
    // Cheap local checks first (no network): already sent, confirmation, status.
    const local = sendProblems(e, null, { listId, confirm: opt('confirm'), liveProblems: [] }).filter((p) => !/not found in Brevo/.test(p));
    if (local.length) fail(local.join('\n  '));
    const release = lock(e.id);
    const origin = e.verified?.origin ?? publicOrigin() ?? fail('NEWSLETTER_PUBLIC_URL missing');
    const live = await verifyLive(e, origin, httpGet); // immediately before the send
    // The short links used in the email are re-checked too (they must still lead to the article with UTM).
    for (const l of loadRegistry().links.filter((x) => x.edition === e.id && x.channel === 'email' && x.verified?.ok))
      live.push(...(await verifyShortLink(l, origin, manualGet)));
    const remote = await brevo<Remote>('GET', `/v3/emailCampaigns/${e.brevoCampaignId}`);
    const problems = sendProblems(e, remote, { listId, confirm: opt('confirm'), liveProblems: live });
    if (problems.length) fail(problems.join('\n  '));
    save({ ...e, sendAttemptedAt: now() }); // at-most-once: recorded before Brevo is called
    try {
      await brevo('POST', `/v3/emailCampaigns/${e.brevoCampaignId}/sendNow`);
      save({ ...e, sendAttemptedAt: e.sendAttemptedAt ?? now(), status: 'SENT', sentAt: now(), lastError: null });
      console.log(`✓ ${e.id}: SENT (campaign ${e.brevoCampaignId})`);
    } catch (err) {
      save({ ...load(e.id), lastError: String((err as Error).message).slice(0, 200) });
      throw err;
    }
    release();
    break;
  }
  case 'status': {
    const list = arg ? [load(arg)] : readEditions().sort((x, y) => y.date.localeCompare(x.date));
    if (!list.length) console.log('no editions in content/news');
    for (const e of list)
      console.log(
        `${e.id}${e.test ? ' [TEST]' : ''}\t${e.status}\t${e.date}\t${editionLocales(e).join('+').toUpperCase() || '—'}\tcover ${e.cover ? 'yes' : 'no'}` +
          `${e.verified ? `\tlive ✓ ${e.verified.at.slice(0, 16)}` : ''}${e.brevoCampaignId ? `\tcampaign ${e.brevoCampaignId}` : ''}\n  → ${nextStep(e)}`,
      );
    break;
  }
  case 'test-fixture': {
    const id = opt('id') ?? 'radar-test-local';
    if (!id.startsWith('radar-test-')) fail('TEST edition ids start with "radar-test-"');
    if (existsSync(file(id)) && !load(id).test) fail(`${id} exists and is not a TEST edition`);
    const synthetic = (l: NewsLocale) => ({
      title: l === 'it' ? 'TEST — Edizione sintetica di RAINFOREST RADAR' : 'TEST — Synthetic RAINFOREST RADAR edition',
      summary:
        l === 'it' ? 'Contenuto sintetico di prova: non è un contenuto editoriale.' : 'Synthetic test content: not editorial content.',
      blocks: [
        {
          type: 'p' as const,
          text:
            l === 'it' ? 'Contenuto sintetico di prova: non è un contenuto editoriale.' : 'Synthetic test content: not editorial content.',
        },
        { type: 'h2' as const, text: l === 'it' ? 'TEST — Sezione di esempio' : 'TEST — Sample section' },
        { type: 'li' as const, text: 'TEST https://example.com' },
      ],
      source: { kind: 'synthetic-test' as const, docId: 'synthetic-test', tab: null, revisionId: null, title: 'TEST', importedAt: now() },
    });
    const e: NewsEdition = {
      id,
      status: 'READY_FOR_REVIEW',
      date: now().slice(0, 10),
      test: true,
      content: { it: synthetic('it'), en: synthetic('en') },
      cover: null,
    };
    const img = await syntheticTestImage(id.replace('radar-test-', '').toUpperCase());
    const tmp = path.join(tmpdir(), `${id}-synthetic.jpg`);
    writeFileSync(tmp, img);
    e.cover = await buildCover(img, {
      id,
      publicDir: PUBLIC_DIR,
      alt: { it: 'TEST — immagine sintetica', en: 'TEST — synthetic image' },
      sourceName: tmp,
      brand: true,
      label: editionLabel(e.date),
      test: true,
    });
    save(e);
    console.log(
      `✓ TEST edition ${id} (synthetic, never publishable). See it with NEWS_INCLUDE_TEST=1 npm run dev → /it/news. Remove: npm run news -- clean-test`,
    );
    break;
  }
  case 'clean-test': {
    let n = 0;
    for (const e of readEditions().filter((x) => x.test)) {
      rmSync(file(e.id));
      rmSync(path.join(PUBLIC_DIR, 'news', e.id), { recursive: true, force: true });
      n++;
    }
    console.log(`✓ ${n} TEST edition(s) removed`);
    break;
  }
  default:
    fail(
      'commands: import | cover | approve | publish | shortlinks | verify | links | campaign | test | send | status | test-fixture | clean-test',
    );
}

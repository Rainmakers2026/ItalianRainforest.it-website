/**
 * Editorial workflow RAINFOREST RADAR → NEWS + Brevo (run from Claude Code / VS Code).
 *
 *   npm run news -- import <google doc url|id> --id radar-2026-12 [--date 2026-12-01] [--locale it]
 *        reads the Doc (read-only, Google account of the docs reader) → content/news/<id>.json,
 *        status READY_FOR_REVIEW. Refuses an id already approved / published / sent, and a Doc
 *        already imported under another id (no duplicates).
 *   npm run news -- approve <id>      explicit editorial approval (validation first) → APPROVED
 *   npm run news -- publish <id>      APPROVED → PUBLISHED (then commit + Preview deploy)
 *   npm run news -- campaign <id>     Brevo campaign DRAFT on the RADAR list, created once
 *   npm run news -- test <id> --to a@b.it[,c@d.it]   Brevo test send, allowlisted addresses only
 *   npm run news -- send <id> --confirm "SEND <id>"  real send to the RADAR list (explicit)
 *   npm run news -- status
 *
 * Partial failures never duplicate: the campaign id is stored before any send; `send` refuses
 * an article already SENT. Nothing is scheduled automatically.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { blocksFromParagraphs, campaignHtml, EDITORIAL_ID, NEWS_DIR, validateArticle, type NewsArticle } from '../src/lib/news.ts';

const READER = 'C:/Users/charl/.rainmakers-google/google_docs_reader.py';
const env: Record<string, string> = { ...(process.env as Record<string, string>) };
if (existsSync('.env.local'))
  for (const l of readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(l);
    if (m && env[m[1]!] === undefined) env[m[1]!] = m[2]!.trim();
  }

const [cmd, arg, ...rest] = process.argv.slice(2);
const opt = (name: string) => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? rest[i + 1] : undefined;
};
const fail = (msg: string): never => {
  console.error(`✗ ${msg}`);
  process.exit(1);
};
const file = (id: string) => path.join(NEWS_DIR, `${id}.json`);
const load = (id: string): NewsArticle =>
  existsSync(file(id)) ? (JSON.parse(readFileSync(file(id), 'utf8')) as NewsArticle) : fail(`no article ${id}`);
const save = (a: NewsArticle) => {
  mkdirSync(NEWS_DIR, { recursive: true });
  writeFileSync(file(a.id), JSON.stringify(a, null, 2) + '\n');
};
const all = () =>
  existsSync(NEWS_DIR)
    ? readdirSync(NEWS_DIR)
        .filter((f) => f.endsWith('.json'))
        .map((f) => JSON.parse(readFileSync(path.join(NEWS_DIR, f), 'utf8')) as NewsArticle)
    : [];

async function brevo<T>(method: string, p: string, body?: unknown): Promise<T> {
  // Same kill switch as the site: INTEGRATIONS_DISABLED=all (or "brevo_radar") → no Brevo call.
  const off = (env.INTEGRATIONS_DISABLED || '')
    .toLowerCase()
    .split(',')
    .map((s) => s.trim());
  if (off.includes('all') || off.includes('brevo_radar')) fail('Brevo disabled by INTEGRATIONS_DISABLED: nothing sent');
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
const siteUrl = () => (env.NEWSLETTER_PUBLIC_URL || env.NEXT_PUBLIC_SITE_URL || 'https://www.italianrainforest.it').replace(/\/$/, '');

switch (cmd) {
  case 'import': {
    const id = opt('id') ?? fail('--id required (e.g. radar-2026-12)');
    if (!EDITORIAL_ID.test(id)) fail('--id: lowercase letters, digits and hyphens only');
    if (!arg) fail('Google Doc url or id required');
    const existing = existsSync(file(id)) ? load(id) : null;
    if (existing && ['APPROVED', 'PUBLISHED', 'SENT'].includes(existing.status)) fail(`${id} is ${existing.status}: not overwritten`);
    const out = execFileSync('python', ['-I', READER, 'read', arg], { encoding: 'utf8' });
    const meta = JSON.parse(out.trim().split('\n').pop()!) as { output_dir: string; json: string };
    const doc = JSON.parse(readFileSync(path.join(meta.output_dir, meta.json), 'utf8')) as {
      metadata: { document_id: string; revision_id?: string | null; title: string };
      tabs: { paragraphs: { heading_level: number | null; list: unknown; original_text: string }[] }[];
      suggestions?: unknown[];
    };
    const other = all().find((a) => a.source.docId === doc.metadata.document_id && a.id !== id);
    if (other) fail(`this Doc is already imported as ${other.id}`);
    if (doc.suggestions?.length)
      console.warn(
        `! ${doc.suggestions.length} suggested edits in the Doc are NOT applied (original text imported): resolve them in Google Docs first`,
      );
    const { title, blocks } = blocksFromParagraphs(doc.tabs.flatMap((t) => t.paragraphs));
    const firstP = blocks.find((b) => b.type === 'p')?.text ?? '';
    const article: NewsArticle = {
      id,
      status: 'READY_FOR_REVIEW',
      locale: (opt('locale') as 'it' | 'en') ?? 'it',
      title,
      date: opt('date') ?? new Date().toISOString().slice(0, 10),
      summary: firstP.length > 220 ? `${firstP.slice(0, 217)}…` : firstP,
      blocks,
      source: {
        docId: doc.metadata.document_id,
        revisionId: doc.metadata.revision_id ?? null,
        title: doc.metadata.title,
        importedAt: new Date().toISOString(),
      },
      approvedAt: null,
      publishedAt: null,
      brevoCampaignId: existing?.brevoCampaignId ?? null,
      sentAt: null,
      lastError: null,
    };
    const issues = validateArticle(article);
    save(article);
    console.log(
      `✓ ${id}: READY_FOR_REVIEW — "${title}", ${blocks.length} blocks${issues.length ? `\n! to fix before approval: ${issues.join('; ')}` : ''}`,
    );
    break;
  }
  case 'approve': {
    const a = load(arg ?? fail('id required'));
    if (a.status !== 'READY_FOR_REVIEW' && a.status !== 'DRAFT') fail(`${a.id} is ${a.status}`);
    const issues = validateArticle(a);
    if (issues.length) fail(`not approvable: ${issues.join('; ')}`);
    save({ ...a, status: 'APPROVED', approvedAt: new Date().toISOString() });
    console.log(`✓ ${a.id}: APPROVED`);
    break;
  }
  case 'publish': {
    const a = load(arg ?? fail('id required'));
    if (a.status !== 'APPROVED') fail(`${a.id} is ${a.status}: approve it first`);
    save({ ...a, status: 'PUBLISHED', publishedAt: new Date().toISOString() });
    console.log(`✓ ${a.id}: PUBLISHED — commit content/news/${a.id}.json and deploy the Preview to show it`);
    break;
  }
  case 'campaign': {
    const a = load(arg ?? fail('id required'));
    if (a.status !== 'PUBLISHED' && a.status !== 'APPROVED') fail(`${a.id} is ${a.status}`);
    if (a.brevoCampaignId) {
      console.log(`= campaign already created: ${a.brevoCampaignId} (not duplicated)`);
      break;
    }
    const listId = Number(env.BREVO_LIST_ID) || fail('BREVO_LIST_ID (RAINFOREST RADAR list) missing');
    const r = await brevo<{ id: number }>('POST', '/v3/emailCampaigns', {
      name: `RAINFOREST RADAR – ${a.id}`,
      subject: a.title,
      sender: { name: 'Italian Rainforest', email: env.BREVO_FROM_EMAIL || 'info@italianrainforest.org' },
      htmlContent: campaignHtml(a, `${siteUrl()}/${a.locale}/news/${a.id}`),
      recipients: { listIds: [listId] },
      // No 'tag': Brevo refuses it on the current (free) plan (405 method_not_allowed, verified 2026-12-04).
    });
    save({ ...a, brevoCampaignId: r.id });
    console.log(`✓ Brevo campaign DRAFT ${r.id} (not scheduled, not sent)`);
    break;
  }
  case 'test': {
    const a = load(arg ?? fail('id required'));
    if (!a.brevoCampaignId) fail('create the campaign first');
    const to = (opt('to') ?? fail('--to required')).split(',').map((s) => s.trim().toLowerCase());
    const allow = (env.INTEGRATIONS_EMAIL_ALLOWLIST || '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    const ok = (e: string) =>
      allow.some((p) =>
        p.startsWith('@')
          ? e.endsWith(p)
          : p.includes('*')
            ? new RegExp(
                `^${p
                  .split('*')
                  .map((x) => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
                  .join('[^@]*')}$`,
              ).test(e)
            : e === p,
      );
    const bad = to.filter((e) => !ok(e));
    if (!allow.length || bad.length) fail(`not in INTEGRATIONS_EMAIL_ALLOWLIST: ${bad.join(', ') || 'allowlist empty'}`);
    await brevo('POST', `/v3/emailCampaigns/${a.brevoCampaignId}/sendTest`, { emailTo: to });
    console.log(`✓ test sent by Brevo to ${to.length} allowlisted address(es)`);
    break;
  }
  case 'send': {
    const a = load(arg ?? fail('id required'));
    if (a.status === 'SENT') fail(`${a.id} was already sent on ${a.sentAt}`);
    if (a.status !== 'PUBLISHED') fail('publish the article first (same editorial cycle)');
    if (!a.brevoCampaignId) fail('create the campaign first');
    if (opt('confirm') !== `SEND ${a.id}`) fail(`real send to the RADAR list: repeat with --confirm "SEND ${a.id}"`);
    try {
      await brevo('POST', `/v3/emailCampaigns/${a.brevoCampaignId}/sendNow`);
      save({ ...a, status: 'SENT', sentAt: new Date().toISOString(), lastError: null });
      console.log(`✓ ${a.id}: SENT (campaign ${a.brevoCampaignId})`);
    } catch (err) {
      save({ ...a, lastError: String((err as Error).message).slice(0, 200) });
      throw err;
    }
    break;
  }
  case 'status':
    for (const a of all().sort((x, y) => y.date.localeCompare(x.date)))
      console.log(`${a.id}\t${a.status}\t${a.date}\t${a.title}${a.brevoCampaignId ? `\tcampaign ${a.brevoCampaignId}` : ''}`);
    break;
  default:
    fail('commands: import | approve | publish | campaign | test | send | status');
}

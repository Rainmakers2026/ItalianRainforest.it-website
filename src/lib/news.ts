import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * NEWS — file-based (no CMS): one JSON per RAINFOREST RADAR edition in content/news/<id>.json,
 * built by `npm run news` (scripts/news.mts, workflow in docs/editorial-workflow.md). The same
 * edition feeds the NEWS pages (IT and EN) and the Brevo campaign.
 *
 * Editorial states: DRAFT → READY_FOR_REVIEW → APPROVED → PUBLISHED → SENT (ERROR on failure).
 * Approval is always explicit (`news approve`). The site shows PUBLISHED and SENT only.
 * One edition = one id = one URL slug, with the text of each language (IT and/or EN, each from
 * its own Google Doc or tab) and one approved cover (public/news/<id>/, WebP for the site, JPEG
 * for Brevo). Content is stored as plain-text blocks (never raw HTML): React escapes it on the
 * site and campaignHtml() escapes it for Brevo.
 *
 * TEST editions (`test: true`, synthetic content and images) are never published, never sent and
 * never shown — except on a local dev server started with NEWS_INCLUDE_TEST=1. A test guards that
 * none is committed (tests/news.test.ts).
 */

export type NewsLocale = 'it' | 'en';
export const NEWS_LOCALES: readonly NewsLocale[] = ['it', 'en'];
export type NewsStatus = 'DRAFT' | 'READY_FOR_REVIEW' | 'APPROVED' | 'PUBLISHED' | 'SENT' | 'ERROR';
export type NewsBlock = { type: 'h2' | 'h3' | 'p' | 'li'; text: string };
export type NewsSource = {
  kind: 'google-doc' | 'synthetic-test';
  docId: string;
  tab?: string | null;
  revisionId: string | null;
  title: string;
  importedAt: string;
};
export type NewsContent = { title: string; summary: string; blocks: NewsBlock[]; source: NewsSource };
/** Files under public/ (paths start with /news/<id>/), content-hashed names (no stale CDN copy). */
export type NewsCover = {
  webp: string; // 1600×900, site (article hero, og:image fallback)
  webpSmall: string; // 800×450, news list
  jpg: string; // 1200×675, Brevo campaign
  width: number;
  height: number;
  alt: Record<NewsLocale, string>;
  sha256: { source: string; webp: string; webpSmall: string; jpg: string };
  sourceName: string;
  branded: boolean; // official logo + Roboto title overlay applied by `news cover`
  processedAt: string;
};
export type NewsEdition = {
  /** Unique editorial id, e.g. "radar-2026-12" (file name, URL slug, Brevo campaign name). */
  id: string;
  status: NewsStatus;
  date: string; // YYYY-MM-DD
  /** Synthetic TEST edition: never publishable, sendable or visible (except local dev opt-in). */
  test?: boolean;
  content: Partial<Record<NewsLocale, NewsContent>>;
  cover?: NewsCover | null;
  approvedAt?: string | null;
  publishedAt?: string | null;
  /** AAMM slug of the native short links (/r/<slug>, registry content/shortlinks.json), e.g. "2612". */
  shortSlug?: string | null;
  /** Last successful live check of the public pages and cover (`news verify`). */
  verified?: { at: string; origin: string; contentHash: string } | null;
  brevoCampaignId?: number | null;
  /** sha256 of the campaign HTML last written to Brevo: the send refuses a different draft. */
  campaignHash?: string | null;
  /** sha256 of the htmlContent Brevo returned right after that write (Brevo may normalise it). */
  campaignRemoteHash?: string | null;
  sendAttemptedAt?: string | null;
  sentAt?: string | null;
  lastError?: string | null;
};
/** One language of a published edition, as the pages render it. */
export type NewsView = NewsContent & {
  id: string;
  date: string;
  locale: NewsLocale;
  status: NewsStatus;
  test: boolean;
  cover: NewsCover | null;
};

export const NEWS_DIR = path.join(process.cwd(), 'content', 'news');
export const EDITORIAL_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SITE_STATUSES: NewsStatus[] = ['PUBLISHED', 'SENT'];

/** Google Docs reader export (tabs[].paragraphs[]) → title + blocks. Empty lines dropped. */
export function blocksFromParagraphs(paragraphs: { heading_level: number | null; list: unknown; original_text: string }[]): {
  title: string;
  blocks: NewsBlock[];
} {
  let title = '';
  const blocks: NewsBlock[] = [];
  for (const p of paragraphs) {
    const text = (p.original_text ?? '').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    if (!title && (p.heading_level === 1 || p.heading_level === 0)) {
      title = text;
      continue;
    }
    if (p.list) blocks.push({ type: 'li', text });
    else if (p.heading_level && p.heading_level <= 2) blocks.push({ type: 'h2', text });
    else if (p.heading_level) blocks.push({ type: 'h3', text });
    else blocks.push({ type: 'p', text });
  }
  if (!title) {
    const first = blocks.findIndex((b) => b.type !== 'li');
    if (first >= 0) title = blocks.splice(first, 1)[0]!.text;
  }
  return { title, blocks };
}

export function summaryOf(blocks: NewsBlock[]): string {
  const firstP = blocks.find((b) => b.type === 'p')?.text ?? '';
  return firstP.length > 220 ? `${firstP.slice(0, 217)}…` : firstP;
}

const COVER_PATH = (id: string) => new RegExp(`^/news/${id}/cover-[a-z0-9-]+\\.(webp|jpg)$`);

/** Issues that block approval (empty list = approvable). */
export function validateEdition(e: NewsEdition): string[] {
  const issues: string[] = [];
  if (!EDITORIAL_ID.test(e.id)) issues.push('id: lowercase letters, digits and hyphens only');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date)) issues.push('date: YYYY-MM-DD');
  const locales = NEWS_LOCALES.filter((l) => e.content[l]);
  if (!locales.length) issues.push('no content in any language');
  for (const l of locales) {
    const c = e.content[l]!;
    if (!c.title.trim()) issues.push(`${l}: title missing`);
    if (!c.blocks.length) issues.push(`${l}: no content`);
    for (const b of c.blocks)
      for (const m of b.text.matchAll(/https?:\/\/[^\s)]+/g)) if (!/^https:\/\//.test(m[0])) issues.push(`${l}: insecure link ${m[0]}`);
  }
  if (!e.cover) issues.push('cover missing (npm run news -- cover <id> --file …)');
  else {
    for (const k of ['webp', 'webpSmall', 'jpg'] as const)
      if (!COVER_PATH(e.id).test(e.cover[k])) issues.push(`cover.${k}: unexpected path`);
    for (const l of locales) if (!e.cover.alt[l]?.trim()) issues.push(`cover: alt text ${l} missing`);
  }
  return issues;
}

/** Hash of what readers see (texts + cover files): a live check is valid for this content only. */
export function contentHash(e: NewsEdition, hash: (s: string) => string): string {
  return hash(JSON.stringify({ id: e.id, date: e.date, content: e.content, cover: e.cover?.sha256 ?? null, alt: e.cover?.alt ?? null }));
}

/**
 * Every edition file (any status). The site reads the statically scoped content/news folder
 * (narrow output tracing); `dir` is for tests only.
 */
export function readEditions(dir?: string): NewsEdition[] {
  const json = (f: string) => f.endsWith('.json');
  try {
    if (dir === undefined)
      return readdirSync(NEWS_DIR)
        .filter(json)
        .map((f) => JSON.parse(readFileSync(path.join(NEWS_DIR, f), 'utf8')) as NewsEdition);
    return readdirSync(/*turbopackIgnore: true*/ dir)
      .filter(json)
      .map((f) => JSON.parse(readFileSync(/*turbopackIgnore: true*/ path.join(dir, f), 'utf8')) as NewsEdition);
  } catch {
    return [];
  }
}

/** TEST editions are visible only on a local dev server explicitly started with NEWS_INCLUDE_TEST=1. */
const includeTest = () => process.env.NEWS_INCLUDE_TEST === '1' && process.env.NODE_ENV !== 'production';

/** Published editions in one language (PUBLISHED or SENT), newest first. Read at build / render time. */
export function publishedNews(locale: NewsLocale, dir?: string): NewsView[] {
  return readEditions(dir)
    .filter((e) => (e.test ? includeTest() && e.status !== 'ERROR' : SITE_STATUSES.includes(e.status)) && e.content?.[locale])
    .map((e) => ({ ...e.content[locale]!, id: e.id, date: e.date, locale, status: e.status, test: !!e.test, cover: e.cover ?? null }))
    .sort((a, b) => b.date.localeCompare(a.date));
}

export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Escaped text with https links made clickable. */
export function linkify(s: string): string {
  return esc(s).replace(/https:\/\/[^\s<)"]+/g, (u) => `<a href="${u}" style="color:#4b61d1">${u}</a>`);
}

/**
 * Footer of every RADAR campaign. First link: the subscriber's own signed site link
 * (contact attribute IRF_UNSUBSCRIBE_URL, written at the double opt-in) → removed from the
 * RADAR list only; every other list and communication is untouched. Second link: Brevo's
 * mandatory `{{ unsubscribe }}`, an account-wide marketing opt-out (Brevo blocklist, also caught
 * by the webhook / reconciliation) — kept so the legal opt-out never depends on our site.
 */
export function campaignFooter(locale: NewsLocale): string {
  const t =
    locale === 'en'
      ? {
          why: 'You receive Rainforest Radar because you subscribed with double opt-in on ItalianRainforest.it.',
          radar: 'Unsubscribe from Rainforest Radar',
          radarNote: '(your other communications are not affected)',
          all: 'Unsubscribe from all marketing emails',
        }
      : {
          why: 'Ricevi Rainforest Radar perché ti sei iscritto con doppia conferma su ItalianRainforest.it.',
          radar: 'Disiscriviti da Rainforest Radar',
          radarNote: '(le altre comunicazioni non cambiano)',
          all: 'Disiscriviti da tutte le email marketing',
        };
  const a = 'color:#6b7690;text-decoration:underline';
  return `<p style="margin:28px 0 0;font-size:12px;line-height:1.5;color:#6b7690">${t.why}<br>{% if contact.IRF_UNSUBSCRIBE_URL %}<a href="{{ contact.IRF_UNSUBSCRIBE_URL }}" style="${a}">${t.radar}</a> ${t.radarNote} · {% endif %}<a href="{{ unsubscribe }}" style="${a}">${t.all}</a></p>`;
}

function blocksHtml(blocks: NewsBlock[]): string {
  const body: string[] = [];
  let list: string[] = [];
  const flush = () => {
    if (list.length) body.push(`<ul style="padding-left:20px;margin:0 0 16px">${list.join('')}</ul>`);
    list = [];
  };
  for (const b of blocks) {
    if (b.type === 'li') {
      list.push(`<li style="margin:0 0 6px">${linkify(b.text)}</li>`);
      continue;
    }
    flush();
    if (b.type === 'h2') body.push(`<h2 style="font-size:20px;margin:24px 0 8px;color:#14304f">${linkify(b.text)}</h2>`);
    else if (b.type === 'h3') body.push(`<h3 style="font-size:17px;margin:20px 0 6px;color:#14304f">${linkify(b.text)}</h3>`);
    else body.push(`<p style="margin:0 0 14px">${linkify(b.text)}</p>`);
  }
  flush();
  return body.join('\n');
}

export type CampaignLinks = {
  /** Public https origin of the site (never localhost): the cover JPEG is loaded from it. */
  origin: string;
  /** Article link per language (native /r/ link verified in Production, else the public article URL). */
  article: Partial<Record<NewsLocale, string>>;
};

/**
 * HTML of the Brevo campaign: cover (JPEG on the public site, linked to the article), then the
 * Italian text and, when the edition has it, the English text under an anchor — one bilingual
 * email, like the RADAR templates — and the RADAR footer in the edition's first language.
 */
export function campaignHtml(e: NewsEdition, links: CampaignLinks): string {
  const locales = NEWS_LOCALES.filter((l) => e.content[l]);
  const first = locales[0] ?? 'it';
  const main = e.content[first]!;
  const origin = links.origin.replace(/\/$/, '');
  const cover = e.cover
    ? `<a href="${esc(links.article[first] ?? origin)}"><img src="${esc(origin + e.cover.jpg)}" width="584" height="329" alt="${esc(e.cover.alt[first] ?? '')}" style="display:block;width:100%;max-width:584px;height:auto;border:0;border-radius:12px;margin:0 0 20px"></a>`
    : '';
  const switcher =
    locales.length > 1
      ? `<p style="margin:0 0 16px;font-size:13px"><a href="#english" style="color:#4b61d1">English version below ↓</a></p>`
      : '';
  const sections = locales.map((l, i) => {
    const c = e.content[l]!;
    const more = l === 'en' ? 'Read it on Italian Rainforest' : 'Leggi su Italian Rainforest';
    const href = links.article[l];
    return `${i ? `<hr style="border:0;border-top:1px solid #dbe3f3;margin:32px 0"><a id="english" name="english"></a>` : ''}
<p style="margin:0;font-size:12px;letter-spacing:.14em;color:#4b61d1;font-weight:bold">RAINFOREST RADAR${locales.length > 1 ? ` · ${l.toUpperCase()}` : ''}</p>
<h1 style="font-size:26px;line-height:1.2;margin:8px 0 18px;color:#14304f">${esc(c.title)}</h1>
${blocksHtml(c.blocks)}
${href ? `<p style="margin:24px 0 0"><a href="${esc(href)}" style="color:#4b61d1;font-weight:bold">${more}</a></p>` : ''}`;
  });
  return `<!doctype html><html lang="${first}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(main.title)}</title></head>
<body style="margin:0;background:#f3f6fd;font-family:Roboto,Arial,Helvetica,sans-serif;color:#2c3a55;font-size:15px;line-height:1.6">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;background:#fff;border-radius:16px;padding:28px">
<tr><td>${cover}${switcher}
${sections.join('\n')}
${campaignFooter(first)}
</td></tr></table></td></tr></table></body></html>`;
}

import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * NEWS — file-based (no CMS): one JSON per article in content/news/, created from the monthly
 * RAINFOREST RADAR Google Doc by `npm run news -- import <doc url>` (scripts/news.mts).
 * The same article feeds the NEWS page and the Brevo campaign draft.
 *
 * Editorial states: DRAFT → READY_FOR_REVIEW → APPROVED → PUBLISHED → SENT (ERROR on failure).
 * Approval is always explicit (`news approve`). The site shows PUBLISHED and SENT only.
 * Content is stored as plain-text blocks (never raw HTML): React escapes it on the site and
 * campaignHtml() escapes it for Brevo. Images are not imported (the Docs reader does not
 * extract them): add them by hand in the Brevo draft if needed.
 */

export type NewsStatus = 'DRAFT' | 'READY_FOR_REVIEW' | 'APPROVED' | 'PUBLISHED' | 'SENT' | 'ERROR';
export type NewsBlock = { type: 'h2' | 'h3' | 'p' | 'li'; text: string };
export type NewsArticle = {
  /** Unique editorial id, e.g. "radar-2026-12" (also the file name and the URL slug). */
  id: string;
  status: NewsStatus;
  locale: 'it' | 'en';
  title: string;
  date: string; // YYYY-MM-DD
  summary: string;
  blocks: NewsBlock[];
  source: { docId: string; revisionId: string | null; title: string; importedAt: string };
  approvedAt?: string | null;
  publishedAt?: string | null;
  brevoCampaignId?: number | null;
  sentAt?: string | null;
  lastError?: string | null;
};

export const NEWS_DIR = path.join(process.cwd(), 'content', 'news');
export const EDITORIAL_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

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

export function validateArticle(a: NewsArticle): string[] {
  const issues: string[] = [];
  if (!EDITORIAL_ID.test(a.id)) issues.push('id: lowercase letters, digits and hyphens only');
  if (!a.title.trim()) issues.push('title missing');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(a.date)) issues.push('date: YYYY-MM-DD');
  if (!a.blocks.length) issues.push('no content');
  for (const b of a.blocks)
    for (const m of b.text.matchAll(/https?:\/\/[^\s)]+/g)) if (!/^https:\/\//.test(m[0])) issues.push(`insecure link: ${m[0]}`);
  return issues;
}

/** Published articles (PUBLISHED or SENT), newest first. Read at build / render time. */
export function publishedNews(locale?: 'it' | 'en'): NewsArticle[] {
  let files: string[];
  try {
    files = readdirSync(NEWS_DIR).filter((f) => f.endsWith('.json'));
  } catch {
    return [];
  }
  return files
    .map((f) => JSON.parse(readFileSync(path.join(NEWS_DIR, f), 'utf8')) as NewsArticle)
    .filter((a) => (a.status === 'PUBLISHED' || a.status === 'SENT') && (!locale || a.locale === locale))
    .sort((a, b) => b.date.localeCompare(a.date));
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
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
export function campaignFooter(locale: 'it' | 'en'): string {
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

/** HTML of the Brevo campaign (same content as the NEWS article) with the RADAR footer. */
export function campaignHtml(a: NewsArticle, articleUrl: string): string {
  const body: string[] = [];
  let list: string[] = [];
  const flush = () => {
    if (list.length) body.push(`<ul style="padding-left:20px;margin:0 0 16px">${list.join('')}</ul>`);
    list = [];
  };
  for (const b of a.blocks) {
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
  return `<!doctype html><html lang="${a.locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(a.title)}</title></head>
<body style="margin:0;background:#f3f6fd;font-family:Arial,Helvetica,sans-serif;color:#2c3a55;font-size:15px;line-height:1.6">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;background:#fff;border-radius:16px;padding:28px">
<tr><td><p style="margin:0;font-size:12px;letter-spacing:.14em;color:#4b61d1;font-weight:bold">RAINFOREST RADAR</p>
<h1 style="font-size:26px;line-height:1.2;margin:8px 0 18px;color:#14304f">${esc(a.title)}</h1>
${body.join('\n')}
<p style="margin:24px 0 0"><a href="${esc(articleUrl)}" style="color:#4b61d1;font-weight:bold">${a.locale === 'en' ? 'Read it on Italian Rainforest' : 'Leggi su Italian Rainforest'}</a></p>
${campaignFooter(a.locale)}
</td></tr></table></td></tr></table></body></html>`;
}

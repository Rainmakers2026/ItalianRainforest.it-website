/** NEWS workflow building blocks (scripts/news.mts, src/lib/news.ts). Synthetic content only. */
import { describe, expect, it } from 'vitest';
import { blocksFromParagraphs, campaignHtml, publishedNews, validateArticle, type NewsArticle } from '@/lib/news';

const paras = [
  { heading_level: 1, list: null, original_text: 'RAINFOREST RADAR — Dicembre' },
  { heading_level: null, list: null, original_text: 'Ciao rainmaker, ecco le novità del mese.' },
  { heading_level: 2, list: null, original_text: 'Nuovi player' },
  { heading_level: null, list: { list_id: '1' }, original_text: 'Acme Ventures https://acme.example' },
  { heading_level: null, list: null, original_text: '   ' },
  { heading_level: 3, list: null, original_text: 'Eventi' },
];
const article = (extra: Partial<NewsArticle> = {}): NewsArticle => ({
  id: 'radar-test-2026-12',
  status: 'READY_FOR_REVIEW',
  locale: 'it',
  date: '2026-12-01',
  summary: '',
  source: { docId: 'doc', revisionId: null, title: 'Doc', importedAt: '2026-12-01T00:00:00Z' },
  ...blocksFromParagraphs(paras),
  ...extra,
});

describe('news', () => {
  it('Google Doc paragraphs → title + blocks (headings, list items, empty lines dropped)', () => {
    const { title, blocks } = blocksFromParagraphs(paras);
    expect(title).toBe('RAINFOREST RADAR — Dicembre');
    expect(blocks.map((b) => b.type)).toEqual(['p', 'h2', 'li', 'h3']);
  });

  it('validation: editorial id, date, content, https links only', () => {
    expect(validateArticle(article())).toEqual([]);
    expect(validateArticle(article({ id: 'Radar Dicembre!' }))).toContain('id: lowercase letters, digits and hyphens only');
    expect(validateArticle(article({ blocks: [{ type: 'p', text: 'see http://insecure.example' }] }))).toEqual([
      'insecure link: http://insecure.example',
    ]);
  });

  it('Brevo HTML: same content, escaped, links clickable, link to the article', () => {
    const html = campaignHtml(
      article({ blocks: [{ type: 'p', text: '<script>alert(1)</script> https://acme.example' }] }),
      'https://preview.example/it/news/radar-test-2026-12',
    );
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('<a href="https://acme.example"');
    expect(html).toContain('https://preview.example/it/news/radar-test-2026-12');
    expect(html).toContain('RAINFOREST RADAR — Dicembre');
  });

  it('Brevo HTML: RADAR-only unsubscribe first, Brevo account-wide opt-out kept', () => {
    for (const locale of ['it', 'en'] as const) {
      const html = campaignHtml(article({ locale }), `https://preview.example/${locale}/news/x`);
      const radar = html.indexOf('href="{{ contact.IRF_UNSUBSCRIBE_URL }}"');
      const all = html.indexOf('href="{{ unsubscribe }}"');
      expect(radar).toBeGreaterThan(0);
      expect(all).toBeGreaterThan(radar);
      // A contact without the attribute still gets the mandatory opt-out, never an empty link.
      expect(html).toMatch(/\{% if contact\.IRF_UNSUBSCRIBE_URL %\}<a href="\{\{ contact\.IRF_UNSUBSCRIBE_URL \}\}"[^]*?\{% endif %\}<a href="\{\{ unsubscribe \}\}"/);
      expect(html).toContain(locale === 'en' ? 'Unsubscribe from Rainforest Radar' : 'Disiscriviti da Rainforest Radar');
    }
  });

  it('the site shows published articles only (none in the repository yet)', () => {
    expect(publishedNews('it').every((a) => a.status === 'PUBLISHED' || a.status === 'SENT')).toBe(true);
  });
});

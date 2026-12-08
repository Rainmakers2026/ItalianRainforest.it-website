/**
 * RAINFOREST RADAR editorial module (src/lib/news*.ts, scripts/news.mts; native short links: tests/shortlinks.test.ts).
 * Synthetic TEST content and images only — never editorial content; every network call is a mock.
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterAll, describe, expect, it } from 'vitest';
import { blocksFromParagraphs, campaignHtml, NEWS_DIR, publishedNews, readEditions, validateEdition, type NewsEdition } from '@/lib/news';
import { buildCover, CoverRefused, editionLabel, inspectSource, syntheticTestImage } from '@/lib/news-cover';
import {
  campaignName,
  campaignPlan,
  editionCampaignHtml,
  editionHash,
  sendProblems,
  sha256,
  verifyLive,
  type HttpGet,
} from '@/lib/news-workflow';
import { editionLinkPlan } from '@/lib/news-workflow';
import type { ShortLinkEntry } from '@/lib/shortlinks';

const paras = [
  { heading_level: 1, list: null, original_text: 'TEST — RAINFOREST RADAR sintetico' },
  { heading_level: null, list: null, original_text: 'TEST: paragrafo sintetico, non editoriale.' },
  { heading_level: 2, list: null, original_text: 'TEST sezione' },
  { heading_level: null, list: { list_id: '1' }, original_text: 'TEST voce https://example.com' },
  { heading_level: null, list: null, original_text: '   ' },
  { heading_level: 3, list: null, original_text: 'TEST sottosezione' },
];
const tmp = mkdtempSync(path.join(tmpdir(), 'irf-news-test-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const content = (l: 'it' | 'en') => ({
  ...blocksFromParagraphs(
    l === 'it' ? paras : paras.map((p) => ({ ...p, original_text: p.original_text.replace('sintetico', 'synthetic') })),
  ),
  summary: 'TEST',
  source: {
    kind: 'synthetic-test' as const,
    docId: `doc-${l}`,
    tab: null,
    revisionId: null,
    title: 'TEST',
    importedAt: '2026-12-01T00:00:00Z',
  },
});
let cover: NewsEdition['cover'] = null;
const ORIGIN = 'https://www.example.org';
const edition = (extra: Partial<NewsEdition> = {}): NewsEdition => ({
  id: 'radar-test-2026-12',
  status: 'READY_FOR_REVIEW',
  date: '2026-12-01',
  content: { it: content('it'), en: content('en') },
  cover,
  ...extra,
});

describe('news — content model', () => {
  it('Google Doc paragraphs → title + blocks (headings, list items, empty lines dropped)', () => {
    const { title, blocks } = blocksFromParagraphs(paras);
    expect(title).toBe('TEST — RAINFOREST RADAR sintetico');
    expect(blocks.map((b) => b.type)).toEqual(['p', 'h2', 'li', 'h3']);
  });

  it('validation: id, date, content per language, https links, cover with alt text IT/EN', () => {
    expect(validateEdition(edition())).toContain('cover missing (npm run news -- cover <id> --file …)');
    expect(validateEdition(edition({ id: 'Radar Dicembre!' }))).toContain('id: lowercase letters, digits and hyphens only');
    expect(validateEdition(edition({ content: {} }))).toContain('no content in any language');
    const insecure = edition({ content: { it: { ...content('it'), blocks: [{ type: 'p', text: 'http://insecure.example' }] } } });
    expect(validateEdition(insecure)).toContain('it: insecure link http://insecure.example');
  });

  it('committed editions: never a TEST edition, every cover file present with the recorded bytes', () => {
    for (const e of readEditions()) {
      expect(e.test, `${e.id} is a TEST edition: run "npm run news -- clean-test"`).toBeFalsy();
      if (e.cover)
        for (const k of ['webp', 'webpSmall', 'jpg'] as const) {
          const f = path.join(process.cwd(), 'public', e.cover[k]);
          expect(existsSync(f), f).toBe(true);
          expect(sha256(readFileSync(f))).toBe(e.cover.sha256[k]);
        }
    }
    const pub = path.join(process.cwd(), 'public', 'news');
    if (existsSync(pub)) expect(readdirSync(pub).filter((d) => d.startsWith('radar-test-'))).toEqual([]);
  });

  it('the site shows published, non-TEST editions only, one language at a time', () => {
    const dir = path.join(tmp, 'editions');
    const write = (e: NewsEdition) => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(path.join(dir, `${e.id}.json`), JSON.stringify(e));
    };
    write(edition({ id: 'a', status: 'PUBLISHED', date: '2026-11-01' }));
    write(edition({ id: 'b', status: 'SENT', date: '2026-12-01', content: { it: content('it') } }));
    write(edition({ id: 'c', status: 'APPROVED' }));
    write(edition({ id: 'd', status: 'PUBLISHED', test: true }));
    expect(publishedNews('it', dir).map((v) => v.id)).toEqual(['b', 'a']);
    expect(publishedNews('en', dir).map((v) => v.id)).toEqual(['a']);
    expect(publishedNews('en', dir)[0]!.title).toContain('synthetic');
    expect(publishedNews('it', NEWS_DIR).every((v) => !v.test)).toBe(true);
  });
});

describe('news — cover pipeline (synthetic TEST image)', () => {
  it('approved image → WebP 1600 + 800 for the site, JPEG 1200 for Brevo; hashed names; metadata stripped', async () => {
    const src = await syntheticTestImage('UNIT');
    cover = await buildCover(src, {
      id: 'radar-test-2026-12',
      publicDir: tmp,
      alt: { it: 'TEST alt it', en: 'TEST alt en' },
      sourceName: 'C:/somewhere/synthetic.jpg',
      brand: true,
      label: editionLabel('2026-12-01'),
      test: true,
    });
    expect(cover.webp).toMatch(/^\/news\/radar-test-2026-12\/cover-[a-f0-9]{10}\.webp$/);
    expect(cover.sourceName).toBe('synthetic.jpg');
    const meta = async (p: string) => sharp(readFileSync(path.join(tmp, p))).metadata();
    const [w, s, j] = await Promise.all([meta(cover.webp), meta(cover.webpSmall), meta(cover.jpg)]);
    expect([w.format, w.width, w.height]).toEqual(['webp', 1600, 900]);
    expect([s.format, s.width, s.height]).toEqual(['webp', 800, 450]);
    expect([j.format, j.width, j.height, j.isProgressive]).toEqual(['jpeg', 1200, 675, true]);
    expect(j.exif).toBeUndefined();
    expect(sha256(readFileSync(path.join(tmp, cover.jpg)))).toBe(cover.sha256.jpg);
    expect(editionLabel('2026-12-01')).toBe('DICEMBRE 2026');
    expect(editionLabel('2027-01-01', 'en')).toBe('JANUARY 2027');
    expect(validateEdition(edition())).toEqual([]);
  });

  it('re-processing replaces the old files of that edition (no stale cover served)', async () => {
    const again = await buildCover(await syntheticTestImage('UNIT2'), {
      id: 'radar-test-2026-12',
      publicDir: tmp,
      alt: { it: 'a', en: 'b' },
      sourceName: 'x.jpg',
      brand: false,
      label: 'X',
    });
    const files = readdirSync(path.join(tmp, 'news', 'radar-test-2026-12'));
    expect(files.sort()).toEqual([again.webp, again.webpSmall, again.jpg].map((p) => path.basename(p)).sort());
    cover = again;
    // keep the files of `cover` on disk for the verify mock below
  });

  it('refuses small, non-16:9 (without --crop) and non-image sources', async () => {
    const small = await sharp({ create: { width: 1200, height: 675, channels: 3, background: '#142d4a' } })
      .png()
      .toBuffer();
    await expect(inspectSource(small)).rejects.toThrow(CoverRefused);
    const square = await sharp({ create: { width: 2000, height: 2000, channels: 3, background: '#142d4a' } })
      .png()
      .toBuffer();
    await expect(inspectSource(square)).rejects.toThrow(/not 16:9/);
    await expect(inspectSource(square, { crop: true })).resolves.toMatchObject({ width: 2000 });
    await expect(inspectSource(Buffer.from('<svg/>not an image'))).rejects.toThrow(CoverRefused);
  });
});

describe('news — Brevo campaign HTML', () => {
  it('cover JPEG from the public origin, IT then EN, escaped text, links, RADAR footer', () => {
    const e = edition({
      content: {
        it: { ...content('it'), blocks: [{ type: 'p', text: '<script>alert(1)</script> https://example.com' }] },
        en: content('en'),
      },
    });
    const html = campaignHtml(e, { origin: ORIGIN, article: { it: `${ORIGIN}/it/news/x`, en: `${ORIGIN}/en/news/x` } });
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain(`<img src="${ORIGIN}${cover!.jpg}"`);
    expect(html).toContain('alt="a"');
    expect(html.indexOf('/it/news/x')).toBeLessThan(html.indexOf('/en/news/x'));
    expect(html).toContain('English version below');
    expect(html).toContain('href="{{ unsubscribe }}"');
  });

  it('RADAR-only unsubscribe first, Brevo account-wide opt-out kept (both languages)', () => {
    for (const l of ['it', 'en'] as const) {
      const html = campaignHtml(edition({ content: { [l]: content(l) } }), { origin: ORIGIN, article: { [l]: `${ORIGIN}/${l}/news/x` } });
      const radar = html.indexOf('href="{{ contact.IRF_UNSUBSCRIBE_URL }}"');
      expect(radar).toBeGreaterThan(0);
      expect(html.indexOf('href="{{ unsubscribe }}"')).toBeGreaterThan(radar);
      expect(html).toMatch(
        /\{% if contact\.IRF_UNSUBSCRIBE_URL %\}<a href="\{\{ contact\.IRF_UNSUBSCRIBE_URL \}\}"[^]*?\{% endif %\}<a href="\{\{ unsubscribe \}\}"/,
      );
      expect(html).toContain(l === 'en' ? 'Unsubscribe from Rainforest Radar' : 'Disiscriviti da Rainforest Radar');
    }
  });

  it('native email short links replace the article URLs only once verified in Production', () => {
    const e = edition({ shortSlug: '2612' });
    const links = editionLinkPlan(e, ['email']);
    const ok = (l: ShortLinkEntry): ShortLinkEntry => ({
      ...l,
      verified: { at: '', origin: 'https://www.italianrainforest.org', production: true, ok: true },
    });
    expect(editionCampaignHtml(e, ORIGIN, links)).toContain(`href="${ORIGIN}/it/news/radar-test-2026-12"`); // not verified → long URL
    const html = editionCampaignHtml(e, ORIGIN, links.map(ok));
    expect(html).toContain(`href="${ORIGIN}/r/2612-email"`);
    expect(html).toContain(`href="${ORIGIN}/r/2612-en-email"`);
    const preview = links.map((l) => ({ ...l, verified: { at: '', origin: 'http://localhost:3200', production: false, ok: true } }));
    expect(editionCampaignHtml(e, ORIGIN, preview)).not.toContain('/r/2612');
  });
});

/** Mock of the public site serving the edition (or not). */
function site(e: NewsEdition, opts: { missingEn?: boolean; staleCover?: boolean; oldBuild?: boolean } = {}): HttpGet {
  return async (url) => {
    const u = new URL(url);
    const res = (status: number, body: string | Uint8Array, type = 'text/html', loc?: string) => ({
      ok: status < 400,
      status,
      headers: { get: (n: string) => (n === 'content-type' ? type : n === 'location' ? (loc ?? null) : null) },
      text: async () => String(body),
      arrayBuffer: async () => (typeof body === 'string' ? new TextEncoder().encode(body) : body).slice().buffer as ArrayBuffer,
    });
    const m = /^\/(it|en)\/news\/(.+)$/.exec(u.pathname);
    if (m) {
      if (m[1] === 'en' && opts.missingEn) return res(404, 'not found');
      return res(200, `<article ${opts.oldBuild ? '' : `data-edition="${m[2]}"`}><h1>${e.content[m[1] as 'it']!.title}</h1></article>`);
    }
    if (u.pathname.startsWith('/news/')) {
      const bytes = new Uint8Array(readFileSync(path.join(tmp, u.pathname)));
      if (opts.staleCover && u.pathname.endsWith('.jpg')) bytes[bytes.length - 1] = bytes.at(-1)! ^ 1;
      return res(200, bytes, u.pathname.endsWith('.jpg') ? 'image/jpeg' : 'image/webp');
    }
    return res(404, '');
  };
}

describe('news — live publication check before the send', () => {
  it('passes only when every page and the exact cover bytes are live', async () => {
    const e = edition({ status: 'PUBLISHED' });
    expect(await verifyLive(e, ORIGIN, site(e))).toEqual([]);
    expect((await verifyLive(e, ORIGIN, site(e, { missingEn: true }))).join()).toMatch(/\/en\/news\/radar-test-2026-12 → 404/);
    expect((await verifyLive(e, ORIGIN, site(e, { staleCover: true }))).join()).toMatch(/bytes differ/);
    expect((await verifyLive(e, ORIGIN, site(e, { oldBuild: true }))).join()).toMatch(/edition marker missing/);
  });
});

describe('news — no duplicate campaign, no duplicate send', () => {
  const published = () => {
    const e = edition({ status: 'PUBLISHED' });
    return { ...e, verified: { at: '', origin: ORIGIN, contentHash: editionHash(e) } };
  };

  it('campaign: requires publication, a public https origin and a fresh live check', () => {
    expect(() => campaignPlan(edition({ status: 'APPROVED' }), { origin: ORIGIN, existing: [], update: false })).toThrow(
      /after the publication/,
    );
    expect(() => campaignPlan(published(), { origin: 'http://localhost:3200', existing: [], update: false })).toThrow(
      /https only|local address/,
    );
    expect(() => campaignPlan(published(), { origin: undefined, existing: [], update: false })).toThrow(/NEWSLETTER_PUBLIC_URL missing/);
    expect(() => campaignPlan(published(), { origin: 'https://x.vercel.app', existing: [], update: false })).toThrow(/Vercel preview/);
    const changed = { ...published(), date: '2026-12-02' }; // content changed after the check
    expect(() => campaignPlan(changed, { origin: ORIGIN, existing: [], update: false })).toThrow(/news verify/);
    expect(() => campaignPlan({ ...published(), test: true }, { origin: ORIGIN, existing: [], update: false })).toThrow(/TEST/);
  });

  it('campaign: created once; a same-name draft is adopted; never recreated or modified once sent', () => {
    const e = published();
    const name = campaignName(e.id);
    expect(campaignPlan(e, { origin: ORIGIN, existing: [], update: false }).action).toBe('create');
    expect(campaignPlan(e, { origin: ORIGIN, existing: [{ id: 9, name, status: 'draft' }], update: false })).toMatchObject({
      action: 'adopt',
      id: 9,
    });
    const p = campaignPlan(e, { origin: ORIGIN, existing: [], update: false });
    const recorded = { ...e, brevoCampaignId: 9, campaignHash: p.hash };
    expect(campaignPlan(recorded, { origin: ORIGIN, existing: [{ id: 9, name, status: 'draft' }], update: false }).action).toBe(
      'unchanged',
    );
    expect(() =>
      campaignPlan({ ...recorded, campaignHash: 'old' }, { origin: ORIGIN, existing: [{ id: 9, name, status: 'draft' }], update: false }),
    ).toThrow(/--update/);
    expect(
      campaignPlan({ ...recorded, campaignHash: 'old' }, { origin: ORIGIN, existing: [{ id: 9, name, status: 'draft' }], update: true })
        .action,
    ).toBe('update');
    expect(() => campaignPlan(recorded, { origin: ORIGIN, existing: [{ id: 9, name, status: 'sent' }], update: true })).toThrow(
      /never modified/,
    );
    expect(() => campaignPlan(recorded, { origin: ORIGIN, existing: [], update: false })).toThrow(/not found in Brevo/);
    expect(() =>
      campaignPlan(e, {
        origin: ORIGIN,
        existing: [
          { id: 1, name, status: 'draft' },
          { id: 2, name, status: 'draft' },
        ],
        update: false,
      }),
    ).toThrow(/duplicate/);
  });

  it('send: confirmation, live check, draft with the prepared content, RADAR list only, at most once', () => {
    const html = '<html>prepared</html>';
    const e = { ...published(), brevoCampaignId: 9, campaignRemoteHash: sha256(html) };
    const remote = { id: 9, name: campaignName(e.id), status: 'draft', htmlContent: html, recipients: { lists: [7] } };
    const ok = { listId: 7, confirm: `SEND ${e.id}`, liveProblems: [] };
    expect(sendProblems(e, remote, ok)).toEqual([]);
    expect(sendProblems(e, remote, { ...ok, confirm: undefined }).join()).toMatch(/--confirm/);
    expect(sendProblems(e, remote, { ...ok, liveProblems: ['x → 404'] }).join()).toMatch(/live check: x → 404/);
    expect(sendProblems(e, { ...remote, status: 'sent' }, ok).join()).toMatch(/never resent/);
    expect(sendProblems(e, { ...remote, htmlContent: '<html>edited</html>' }, ok).join()).toMatch(/content differs/);
    expect(sendProblems(e, { ...remote, recipients: { lists: [7, 14] } }, ok).join()).toMatch(/expected \[7\]/);
    expect(sendProblems({ ...e, status: 'SENT', sentAt: '2026-12-01' }, remote, ok).join()).toMatch(/already sent/);
    expect(sendProblems({ ...e, sendAttemptedAt: '2026-12-01' }, remote, ok).join()).toMatch(/at-most-once/);
    expect(sendProblems({ ...e, test: true }, remote, ok).join()).toMatch(/TEST/);
    expect(sendProblems(e, remote, { ...ok, listId: 6 }).join()).toMatch(/unexpected RADAR list/);
  });
});

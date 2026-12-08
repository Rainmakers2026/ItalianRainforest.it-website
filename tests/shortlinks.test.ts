/**
 * Native URL shortener /r/<slug> (src/lib/shortlinks.ts, src/app/r/[slug]/route.ts, content/shortlinks.json).
 * Synthetic TEST data only; network calls are mocks.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { GET, HEAD } from '@/app/r/[slug]/route';
import type { NewsEdition } from '@/lib/news';
import { editionLinkPlan } from '@/lib/news-workflow';
import {
  CHANNEL_IDS,
  destinationIssues,
  editionSlug,
  isProductionOrigin,
  linksCsv,
  mergeLinks,
  planLinks,
  registryIssues,
  resolveShortLink,
  verifyShortLink,
  type ManualGet,
  type ShortLinkEntry,
  type ShortLinkRegistry,
} from '@/lib/shortlinks';

const committed = JSON.parse(readFileSync(path.join(process.cwd(), 'content', 'shortlinks.json'), 'utf8')) as ShortLinkRegistry;
const NOW = '2026-12-04T00:00:00.000Z';
const call = (slug: string, lang = 'it', method: 'GET' | 'HEAD' = 'GET') =>
  (method === 'GET' ? GET : HEAD)(new Request(`https://www.italianrainforest.org/r/${slug}`, { headers: { 'accept-language': lang } }), {
    params: Promise.resolve({ slug }),
  });

describe('shortlinks — destinations (no open redirect, no reserved endpoint)', () => {
  it('accepts authorised internal pages, with or without locale, UTM and section', () => {
    for (const d of [
      '/',
      '/#map',
      '/news',
      '/it/news/radar-2026-12',
      '/en',
      '/en/privacy',
      '/news/radar-2026-12?utm_source=instagram&utm_medium=social',
    ])
      expect(destinationIssues(d), d).toEqual([]);
  });

  it('refuses external, protocol-relative, scheme, local, Preview and encoded tricks', () => {
    for (const d of [
      'https://evil.example',
      '//evil.example/x',
      '/\\evil.example',
      'javascript:alert(1)',
      'http://localhost:3200/it',
      'https://irf-x.vercel.app/it',
      '/%2F%2Fevil.example',
      '/it/news/%2e%2e/api',
      ' /it',
      'it/news',
    ])
      expect(destinationIssues(d).length, d).toBeGreaterThan(0);
  });

  it('never shortens DOI, unsubscribe, webhook, API, embeds or another short link (no loop)', () => {
    for (const d of [
      '/it/newsletter/confirmed',
      '/en/newsletter/unsubscribe',
      '/api/newsletter/brevo-webhook',
      '/api/newsletter/confirm?token=x',
      '/api/download',
      '/r/map',
      '/it/r/map',
      '/it/embed/map',
    ])
      expect(destinationIssues(d).length, d).toBeGreaterThan(0);
  });

  it('query: utm_* only, lowercase tokens (no personal data, no signed parameters)', () => {
    expect(destinationIssues('/news?token=abc').join()).toMatch(/not allowed/);
    expect(destinationIssues('/news?utm_source=Mario.Rossi@example.com').join()).toMatch(/no personal data/);
    expect(destinationIssues('/news?ref=1').join()).toMatch(/utm_\* only/);
  });
});

describe('shortlinks — /r/[slug] route', () => {
  it('committed registry: consistent, every destination authorised, fixed links present', () => {
    expect(registryIssues(committed)).toEqual([]);
    const fixed = Object.fromEntries(committed.links.filter((l) => l.kind === 'fixed').map((l) => [l.slug, l.destination]));
    expect(fixed).toEqual({ map: '/#map', db: '/#database', news: '/news', radar: '/#newsletter' });
  });

  it('307 with a RELATIVE Location in the visitor language; no cookie; noindex; no cache', async () => {
    const it_ = await call('map', 'it-IT,it;q=0.9');
    expect(it_.status).toBe(307);
    expect(it_.headers.get('location')).toBe('/it#map');
    expect(it_.headers.get('set-cookie')).toBeNull();
    expect(it_.headers.get('x-robots-tag')).toMatch(/noindex/);
    expect(it_.headers.get('cache-control')).toBe('no-store');
    expect(it_.headers.get('vary')).toBe('Accept-Language');
    expect((await call('news', 'en-GB,en;q=0.8')).headers.get('location')).toBe('/en/news');
    expect((await call('db', 'de-DE')).headers.get('location')).toBe('/it#database'); // default language
    expect((await call('RADAR', 'en')).headers.get('location')).toBe('/en#newsletter'); // case-insensitive
    expect((await call('map', 'it', 'HEAD')).status).toBe(307);
  });

  it('unknown or malformed slug → 404 page (noindex), never a redirect', async () => {
    for (const s of ['does-not-exist', '..', '%2F%2Fevil.example', 'map/extra', '']) {
      const r = await call(s);
      expect(r.status, s).toBe(404);
      expect(r.headers.get('location')).toBeNull();
    }
    expect(await (await call('nope')).text()).toContain('Link non trovato');
  });

  it('a corrupted registry entry is never served', () => {
    const reg: ShortLinkRegistry = {
      version: 1,
      links: [{ slug: 'bad', destination: 'https://evil.example', kind: 'custom', createdAt: NOW }],
    };
    expect(resolveShortLink(reg, 'bad', 'it')).toBeNull();
  });

  it('the locale proxy does not intercept /r/ (no /it/r/… detour)', () => {
    const src = readFileSync(path.join(process.cwd(), 'src', 'proxy.ts'), 'utf8');
    const m = /matcher: \['(.+)'\]/.exec(src)![1]!.replace(/\\\\/g, '\\');
    const re = new RegExp(`^${m.replace('/((?!', '/(?!').replace(').*)', ').*')}$`);
    expect(re.test('/r/2612')).toBe(false);
    expect(re.test('/news')).toBe(true);
    expect(re.test('/radar')).toBe(true);
  });

  it('privacy: the route records nothing (no storage, no analytics, no IP / cookie access)', () => {
    const src = readFileSync(path.join(process.cwd(), 'src', 'app', 'r', '[slug]', 'route.ts'), 'utf8');
    expect(src).not.toMatch(/x-forwarded-for|x-real-ip|cookies\(|supabase|fetch\(|track\(/i);
  });
});

describe('shortlinks — channels, UTM, duplicates', () => {
  it('main link without tracking + one variant per channel with the right UTM', () => {
    const links = planLinks({ slug: 'map', destination: '/#map', kind: 'fixed', channels: CHANNEL_IDS, campaign: 'irf_map', now: NOW });
    expect(links[0]).toMatchObject({ slug: 'map', destination: '/#map' });
    const by = Object.fromEntries(links.map((l) => [l.slug, l.destination]));
    expect(by['map-ig']).toBe('/?utm_source=instagram&utm_medium=social&utm_campaign=irf_map#map');
    expect(by['map-igs']).toBe('/?utm_source=instagram&utm_medium=social&utm_campaign=irf_map&utm_content=stories#map');
    expect(by['map-fbs']).toContain('utm_source=facebook&utm_medium=social&utm_campaign=irf_map&utm_content=stories');
    expect(by['map-email']).toContain('utm_source=newsletter&utm_medium=email');
    expect(by['map-wa']).toContain('utm_source=whatsapp&utm_medium=messaging');
    expect(Object.keys(by).sort()).toEqual(['map', ...CHANNEL_IDS.map((c) => `map-${c}`)].sort());
    expect(() => planLinks({ slug: 'x', destination: '/news?utm_source=a', kind: 'custom' })).toThrow(/no tracking/);
    expect(() => planLinks({ slug: 'Bad Slug', destination: '/news', kind: 'custom' })).toThrow(/slug/);
  });

  it('idempotent; never overwrites (distributed or not) without explicit authorisation; history kept', () => {
    const reg: ShortLinkRegistry = { version: 1, links: [] };
    const a = mergeLinks(reg, planLinks({ slug: 'promo', destination: '/news', kind: 'custom', now: NOW }));
    expect(a.added).toEqual(['promo']);
    expect(mergeLinks(a.registry, planLinks({ slug: 'promo', destination: '/news', kind: 'custom', now: NOW })).unchanged).toEqual([
      'promo',
    ]);
    const other = planLinks({ slug: 'promo', destination: '/#map', kind: 'custom', now: NOW });
    expect(() => mergeLinks(a.registry, other)).toThrow(/not overwritten/);
    const distributed = { version: 1 as const, links: [{ ...a.registry.links[0]!, distributedAt: NOW }] };
    expect(() => mergeLinks(distributed, other)).toThrow(/DISTRIBUTED/);
    const c = mergeLinks(distributed, other, { authorize: ['promo'], authorization: 'CHANGE promo', now: NOW });
    expect(c.changed).toEqual(['promo']);
    expect(c.registry.links[0]).toMatchObject({
      destination: '/#map',
      verified: null,
      history: [{ destination: '/news', authorization: 'CHANGE promo' }],
    });
  });

  it('registry lint: duplicate slugs, orphan variants, tracking on a main link', () => {
    const l = (x: Partial<ShortLinkEntry>): ShortLinkEntry => ({ slug: 'a', destination: '/news', kind: 'custom', createdAt: NOW, ...x });
    expect(registryIssues({ version: 1, links: [l({}), l({})] })).toContain('duplicate slug a');
    expect(registryIssues({ version: 1, links: [l({ slug: 'a-ig', parent: 'zz', channel: 'ig' })] }).join()).toMatch(/parent zz missing/);
    expect(registryIssues({ version: 1, links: [l({ destination: '/news?utm_source=x' })] }).join()).toMatch(/no tracking/);
  });
});

describe('shortlinks — editions (AAMM)', () => {
  const edition = (content: NewsEdition['content']): NewsEdition => ({
    id: 'radar-2026-12',
    status: 'APPROVED',
    date: '2026-12-05',
    content,
  });
  const c = {
    title: 'TEST',
    summary: '',
    blocks: [],
    source: { kind: 'synthetic-test' as const, docId: 'd', revisionId: null, title: 'T', importedAt: NOW },
  };

  it('AAMM from the edition id (or date)', () => {
    expect(editionSlug({ id: 'radar-2026-12', date: '2026-12-05' })).toBe('2612');
    expect(editionSlug({ id: 'radar-2027-01', date: '2027-01-02' })).toBe('2701');
    expect(editionSlug({ id: 'special', date: '2027-02-10' })).toBe('2702');
  });

  it('bilingual: neutral main + -it / -en + channels + -en-email; monolingual: fixed language', () => {
    const plan = editionLinkPlan(edition({ it: c, en: c }), ['ig', 'email'], NOW);
    const by = Object.fromEntries(plan.map((l) => [l.slug, l.destination]));
    expect(by).toEqual({
      '2612': '/news/radar-2026-12',
      '2612-ig': '/news/radar-2026-12?utm_source=instagram&utm_medium=social&utm_campaign=rainforest_radar_2612',
      '2612-email': '/news/radar-2026-12?utm_source=newsletter&utm_medium=email&utm_campaign=rainforest_radar_2612',
      '2612-it': '/it/news/radar-2026-12',
      '2612-en': '/en/news/radar-2026-12',
      '2612-en-email': '/en/news/radar-2026-12?utm_source=newsletter&utm_medium=email&utm_campaign=rainforest_radar_2612',
    });
    expect(registryIssues({ version: 1, links: plan })).toEqual([]);
    expect(editionLinkPlan(edition({ it: c }), [], NOW).map((l) => l.destination)).toEqual(['/it/news/radar-2026-12']);
  });

  it('the AAMM slug of one edition cannot be taken over by another', () => {
    const reg = mergeLinks({ version: 1, links: [] }, editionLinkPlan(edition({ it: c }), [], NOW)).registry;
    const other: NewsEdition = { ...edition({ it: c }), id: 'radar-2026-12-bis', date: '2026-12-20' };
    expect(() => mergeLinks(reg, editionLinkPlan({ ...other, shortSlug: '2612' }, [], NOW))).toThrow(/not overwritten/);
  });
});

/** Mock of the deployed site (apex, with a www → apex host redirect) running the real route. */
function server(opts: { noSection?: boolean; brokenPage?: boolean } = {}): ManualGet {
  return async (url, headers) => {
    const u = new URL(url);
    const res = (status: number, body = '', loc?: string) => ({
      status,
      headers: { get: (n: string) => (n === 'location' ? (loc ?? null) : null) },
      text: async () => body,
    });
    if (u.hostname === 'italianrainforest.org') return res(308, '', `https://www.italianrainforest.org${u.pathname}`);
    if (u.pathname.startsWith('/r/')) {
      const r = await GET(new Request(url, { headers }), { params: Promise.resolve({ slug: u.pathname.slice(3) }) });
      const loc = r.headers.get('location') ?? undefined;
      return res(r.status, '', loc);
    }
    if (opts.brokenPage) return res(404);
    return res(
      200,
      opts.noSection ? '<main></main>' : '<section id="map"></section><span id="database"></span><section id="newsletter"></section>',
    );
  };
}

describe('shortlinks — live verification', () => {
  const entry = (slug: string, destination: string): ShortLinkEntry => ({ slug, destination, kind: 'custom', createdAt: NOW });

  it('passes for both languages, through the www → apex hop', async () => {
    expect(await verifyShortLink(entry('map', '/#map'), 'https://italianrainforest.org', server())).toEqual([]);
  });

  it('detects a missing section, a broken destination and an unknown slug', async () => {
    expect((await verifyShortLink(entry('map', '/#map'), 'https://www.italianrainforest.org', server({ noSection: true }))).join()).toMatch(
      /section #map not found/,
    );
    expect((await verifyShortLink(entry('news', '/news'), 'https://www.italianrainforest.org', server({ brokenPage: true }))).join()).toMatch(
      /404/,
    );
    expect((await verifyShortLink(entry('nope', '/news'), 'https://www.italianrainforest.org', server())).join()).toMatch(
      /404 \(expected 307\)/,
    );
  });

  it('UTM preserved end to end (and its loss detected)', async () => {
    const get: ManualGet = async (url, headers) => {
      const u = new URL(url);
      if (u.pathname === '/r/x-ig')
        return {
          status: 307,
          headers: {
            get: (n: string) =>
              n === 'location' ? `/${headers['accept-language']}/news?utm_source=instagram&utm_medium=social&utm_campaign=x` : null,
          },
          text: async () => '',
        };
      return { status: 200, headers: { get: () => null }, text: async () => '' };
    };
    const ig = entry('x-ig', '/news?utm_source=instagram&utm_medium=social&utm_campaign=x');
    expect(await verifyShortLink(ig, 'https://www.italianrainforest.org', get)).toEqual([]);
    const dropping: ManualGet = async (url, headers) => {
      const r = await get(url, headers);
      const loc = r.headers.get('location');
      return loc ? { ...r, headers: { get: (n: string) => (n === 'location' ? loc.replace(/\?.*$/, '') : null) } } : r;
    };
    expect((await verifyShortLink(ig, 'https://www.italianrainforest.org', dropping)).join()).toMatch(/utm_source lost/);
  });

  it('Production origin only for "usable" links', () => {
    expect(isProductionOrigin('https://italianrainforest.org')).toBe(true);
    expect(isProductionOrigin('https://www.italianrainforest.org')).toBe(true);
    expect(isProductionOrigin('https://italianrainforest.it')).toBe(false);
    expect(isProductionOrigin('http://localhost:3200')).toBe(false);
    expect(isProductionOrigin('https://irf-x.vercel.app')).toBe(false);
  });
});

describe('shortlinks — monthly CSV', () => {
  it('UTF-8 BOM, CRLF, UTM columns, status, formula-injection guard', () => {
    const links = planLinks({
      slug: '2612',
      destination: '/news/radar-2026-12',
      kind: 'edition',
      edition: 'radar-2026-12',
      channels: ['li'],
      campaign: 'rainforest_radar_2612',
      now: NOW,
    });
    links[0]!.verified = { at: NOW, origin: 'https://www.italianrainforest.org', production: true, ok: true };
    links[1]!.note = '=HYPERLINK("x")';
    const csv = linksCsv(links);
    expect(csv.startsWith('﻿edition_id,slug,short_url,channel')).toBe(true);
    expect(csv).toContain('\r\n');
    const rows = csv.trim().split('\r\n');
    expect(rows[1]).toContain('radar-2026-12,2612,https://www.italianrainforest.org/r/2612,main (no tracking)');
    expect(rows[1]).toContain('LIVE (verified in Production)');
    expect(rows[2]).toContain('linkedin,social,rainforest_radar_2612');
    expect(rows[2]).toContain('registered, not verified');
    expect(linksCsv([{ ...links[0]!, edition: '=cmd()' }])).toContain("'=cmd()");
  });
});

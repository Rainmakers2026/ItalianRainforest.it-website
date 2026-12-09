/**
 * No Preview is ever indexed (owner request 2026-12-08), Production on the canonical host unchanged:
 * src/lib/indexing.ts, next.config.ts headers(), src/app/robots.ts, src/lib/seo.ts.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { canonicalHost, isNonProductionDeployment, noindexHeaderRule, robotsFor } from '@/lib/indexing';

const PREVIEW = { VERCEL: '1', VERCEL_ENV: 'preview' };
const PRODUCTION = { VERCEL: '1', VERCEL_ENV: 'production' };
const KEYS = ['VERCEL', 'VERCEL_ENV', 'NEXT_PUBLIC_SITE_URL'] as const;
const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));

afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  vi.resetModules();
});

const setEnv = (env: Record<string, string>) => {
  for (const k of KEYS) delete process.env[k];
  Object.assign(process.env, env);
};

/** Next's own host matching (prepare-destination.js matchHas): anchored regex on the hostname, port removed. */
const hostMatches = (value: string, host: string) => new RegExp(`^${value}$`).test(host.split(':', 1)[0]!.toLowerCase());
/** Does the X-Robots-Tag rule apply to a request for `host`? */
const applies = (rule: ReturnType<typeof noindexHeaderRule>, host: string) =>
  !('missing' in rule && rule.missing) || !rule.missing.some((m) => hostMatches(m.value, host));

describe('deployment kind', () => {
  it('every Vercel deployment that is not Production is non-indexable; Production and local builds are not', () => {
    expect(isNonProductionDeployment(PREVIEW)).toBe(true);
    expect(isNonProductionDeployment({ VERCEL: '1', VERCEL_ENV: 'development' })).toBe(true);
    expect(isNonProductionDeployment({ VERCEL: '1' })).toBe(true); // unknown on Vercel → fail closed
    expect(isNonProductionDeployment(PRODUCTION)).toBe(false);
    expect(isNonProductionDeployment({})).toBe(false); // local build: unchanged
  });

  it('page robots: forced noindex, nofollow outside Production; the page value in Production', () => {
    expect(robotsFor({ index: true, follow: true }, PREVIEW)).toEqual({ index: false, follow: false });
    expect(robotsFor({ index: false, follow: true }, PREVIEW)).toEqual({ index: false, follow: false });
    expect(robotsFor({ index: true, follow: true }, PRODUCTION)).toEqual({ index: true, follow: true });
  });
});

describe('X-Robots-Tag (next.config.ts headers)', () => {
  it('Preview: noindex, nofollow on every path and every host (aliases, temporary deployment URLs)', () => {
    const rule = noindexHeaderRule(PREVIEW);
    expect(rule.source).toBe('/:path*');
    expect(rule.headers).toEqual([{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }]);
    for (const host of [
      'italianrainforest-preview.vercel.app',
      'italian-rainforest-it-website-git-preview-it-8179d9-rainmakers3.vercel.app',
      'italianrainforest-org.vercel.app',
      'italian-rainforest-it-website-l995ssy5n-rainmakers3.vercel.app',
      'www.italianrainforest.org', // even if a Preview were ever served there
    ])
      expect(applies(rule, host)).toBe(true);
  });

  it('Production: no header on the canonical host only; every vercel.app / other host gets noindex', () => {
    const rule = noindexHeaderRule(PRODUCTION);
    expect(canonicalHost(PRODUCTION)).toBe('www.italianrainforest.org');
    expect(applies(rule, 'www.italianrainforest.org')).toBe(false);
    expect(applies(rule, 'WWW.ItalianRainforest.org:443')).toBe(false);
    for (const host of [
      'italian-rainforest-it-website.vercel.app',
      'italian-rainforest-it-website-abc123-rainmakers3.vercel.app',
      'italianrainforest-org.vercel.app',
      'italianrainforest.org',
      'wwwXitalianrainforest.org', // the dot is escaped, not "any character"
      'www.italianrainforest.org.evil.example',
      'localhost',
    ])
      expect(applies(rule, host)).toBe(true);
  });

  it('next.config.ts includes the rule (Preview build) and keeps the existing security headers', async () => {
    setEnv(PREVIEW);
    vi.resetModules();
    const { default: config } = await import('../next.config');
    const rules = await config.headers!();
    expect(rules.at(-1)).toEqual({ source: '/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] });
    expect(rules.some((r) => r.source === '/:locale(it|en)/embed/:path*')).toBe(true);
    setEnv(PRODUCTION);
    vi.resetModules();
    const prod = await (await import('../next.config')).default.headers!();
    expect(prod.at(-1)).toMatchObject({ missing: [{ type: 'host', value: 'www\\.italianrainforest\\.org' }] });
  });
});

describe('robots.txt and page metadata', () => {
  it('robots.txt: crawling allowed everywhere (so the noindex is read); sitemap only in Production', async () => {
    setEnv(PREVIEW);
    vi.resetModules();
    const preview = (await import('@/app/robots')).default();
    expect(preview.rules).toEqual([{ userAgent: '*', allow: '/', disallow: ['/api/'] }]);
    expect(preview.sitemap).toBeUndefined();
    setEnv(PRODUCTION);
    vi.resetModules();
    const prod = (await import('@/app/robots')).default();
    expect(prod.rules).toEqual(preview.rules);
    expect(prod.sitemap).toBe('https://www.italianrainforest.org/sitemap.xml');
  });

  it('home metadata: noindex, nofollow on a Preview; index, follow in Production (unchanged)', async () => {
    const stats = { total: 1 } as never;
    setEnv(PREVIEW);
    vi.resetModules();
    expect((await import('@/lib/seo')).homeMetadata('it', stats).robots).toEqual({ index: false, follow: false });
    setEnv(PRODUCTION);
    vi.resetModules();
    expect((await import('@/lib/seo')).homeMetadata('en', stats).robots).toEqual({ index: true, follow: true });
  });
});

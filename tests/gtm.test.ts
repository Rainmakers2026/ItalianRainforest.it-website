/**
 * Google Tag Manager (src/lib/gtm.ts): container ID validation, excluded paths, Consent Mode v2
 * defaults (all denied before gtm.js), consent update hook, one single GTM loader.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ANALYTICS_EVENTS, ANALYTICS_PARAMS } from '@/lib/analytics';
import { CONSENT_STORAGE_KEY, consentDefaultScript, gtmEnvironment, gtmId, gtmLoadsOn, updateConsent } from '@/lib/gtm';
import {
  ACTIVITY_REGEX,
  assertMeasurementId,
  buildContainer,
  CLEAN_LOCATION_JS,
  CLEAN_REFERRER_JS,
  CONTAINER_PATH,
  GA4_MEASUREMENT_ID,
  GTM_PUBLIC_ID,
} from '@/lib/gtm-container';

type Cmd = { 0: string; 1: unknown; 2?: unknown; length: number };

function runConsentScript(stored: string | null, environment = 'preview') {
  const w: { dataLayer?: Cmd[]; gtag?: unknown; localStorage: { getItem: (k: string) => string | null } } = {
    localStorage: { getItem: (k) => (k === CONSENT_STORAGE_KEY ? stored : null) },
  };
  runInNewContext(consentDefaultScript(environment), { window: w });
  const raw = (w.dataLayer ?? []) as unknown[];
  // gtag commands are `arguments` objects; plain objects are data pushes.
  const cmds = raw
    .filter((c) => Object.prototype.toString.call(c) === '[object Arguments]')
    .map((c) => Array.from(c as ArrayLike<unknown>));
  return Object.assign(cmds, { raw });
}

describe('GTM container ID', () => {
  it('accepts only a well-formed container ID', () => {
    expect(gtmId('GTM-W99CBPLX')).toBe('GTM-W99CBPLX');
    expect(gtmId(' gtm-w99cbplx ')).toBe('GTM-W99CBPLX');
    for (const bad of [undefined, '', 'G-ABC1234', 'GTM-', 'GTM-W99<script>', 'UA-123-1']) expect(gtmId(bad)).toBeNull();
  });

  it('reports the deployment environment', () => {
    expect(gtmEnvironment({ VERCEL: '1', VERCEL_ENV: 'production' })).toBe('production');
    expect(gtmEnvironment({ VERCEL: '1', VERCEL_ENV: 'preview' })).toBe('preview');
    expect(gtmEnvironment({})).toBe('development');
  });
});

describe('GTM paths', () => {
  it('loads on every public page in both locales', () => {
    for (const p of ['/it', '/en', '/it/privacy', '/en/news', '/it/news/2612', '/en/database-preview', '/it/newsletter']) {
      expect(gtmLoadsOn(p)).toBe(true);
    }
  });

  it('never loads on embeds or on the newsletter token pages', () => {
    for (const p of ['/it/embed/map', '/en/embed/database', '/it/newsletter/confirmed', '/en/newsletter/unsubscribe']) {
      expect(gtmLoadsOn(p)).toBe(false);
    }
    expect(gtmLoadsOn(null)).toBe(false);
  });
});

describe('Consent Mode v2', () => {
  it('pushes the environment first, before any consent command or gtm.js', () => {
    const { raw } = runConsentScript(null, 'preview');
    expect(raw[0]).toEqual({ irf_environment: 'preview' });
  });

  it('denies every storage and ads signal by default, as gtag arguments', () => {
    const cmds = runConsentScript(null);
    expect(cmds[0]![0]).toBe('consent');
    expect(cmds[0]![1]).toBe('default');
    expect(cmds[0]![2]).toMatchObject({
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
      analytics_storage: 'denied',
      functionality_storage: 'denied',
      personalization_storage: 'denied',
      security_storage: 'granted',
    });
    expect(cmds).toContainEqual(['set', 'ads_data_redaction', true]);
    expect(cmds.some((c) => c[1] === 'update')).toBe(false);
  });

  it('applies a stored choice after the default, never before', () => {
    const cmds = runConsentScript(JSON.stringify({ v: 1, analytics: true, ads: false }));
    const i = cmds.findIndex((c) => c[1] === 'update');
    expect(i).toBeGreaterThan(0);
    expect(cmds[i]![2]).toEqual({
      analytics_storage: 'granted',
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
    });
  });

  it('ignores a malformed or foreign stored value', () => {
    for (const v of ['not json', JSON.stringify({ analytics: true }), JSON.stringify({ v: 2, analytics: true })]) {
      expect(runConsentScript(v).some((c) => c[1] === 'update')).toBe(false);
    }
  });
});

describe('consent banner choice', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('stores the choice, updates consent (ads always denied) and carries the landing UTMs', () => {
    const store = new Map<string, string>();
    const w = {
      dataLayer: [] as unknown[],
      localStorage: { setItem: (k: string, v: string) => store.set(k, v), getItem: (k: string) => store.get(k) ?? null },
    };
    vi.stubGlobal('window', w);
    updateConsent({ analytics: true, ads: false }, { utm_source: 'linkedin', utm_medium: 'social', other: 'x' });
    expect(JSON.parse(store.get(CONSENT_STORAGE_KEY)!)).toMatchObject({ v: 1, analytics: true, ads: false });
    const update = Array.from(w.dataLayer[0] as ArrayLike<unknown>);
    expect(update).toEqual([
      'consent',
      'update',
      { analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' },
    ]);
    expect(w.dataLayer[1]).toEqual({
      event: 'irf_consent_update',
      irf_consent_analytics: true,
      irf_consent_ads: false,
      irf_utm_source: 'linkedin',
      irf_utm_medium: 'social',
    });
  });
});

describe('site events → dataLayer', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('resets the parameters an event does not carry (no stale value in GA4) and drops PII', async () => {
    vi.stubEnv('NEXT_PUBLIC_GTM_ID', 'GTM-W99CBPLX');
    const w = { dataLayer: [] as Record<string, unknown>[] };
    vi.stubGlobal('window', w);
    vi.resetModules();
    const { track } = await import('@/lib/analytics');
    track('map_player_open', { player: 'abc', from: 'map' });
    track('database_view');
    track('newsletter_submit', { value: 'someone@example.com' });
    expect(w.dataLayer[0]).toMatchObject({ event: 'map_player_open', player: 'abc', from: 'map' });
    expect(w.dataLayer[1]!.event).toBe('database_view');
    expect('player' in w.dataLayer[1]! && w.dataLayer[1]!.player === undefined).toBe(true);
    expect(w.dataLayer[2]!.value).toBeUndefined();
  });

  it('a click tracked by its component is not counted again by the generic tracker', async () => {
    vi.stubEnv('NEXT_PUBLIC_GTM_ID', 'GTM-W99CBPLX');
    const click = { type: 'click' } as unknown as Event;
    const other = { type: 'click' } as unknown as Event;
    const w: { dataLayer: unknown[]; event?: Event } = { dataLayer: [], event: click };
    vi.stubGlobal('window', w);
    vi.resetModules();
    const { track, trackedExplicitly } = await import('@/lib/analytics');
    track('button_click', { element_text: 'x' }); // generic: does not mark the event
    expect(trackedExplicitly(click)).toBe(false);
    track('language_switch', { from: 'it', to: 'en' });
    expect(trackedExplicitly(click)).toBe(true);
    expect(trackedExplicitly(other)).toBe(false);
  });

  it('every parameter the components send is mapped in the container', () => {
    const files: string[] = [];
    const walk = (d: string) => {
      for (const f of readdirSync(d)) {
        const p = join(d, f);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.tsx?$/.test(f)) files.push(p);
      }
    };
    walk('src');
    const used = new Set<string>();
    for (const f of files) {
      const src = readFileSync(f, 'utf8');
      for (const m of src.matchAll(/track\([^,()]+,\s*\{([^}]*)\}/g)) {
        for (const k of m[1]!.matchAll(/(?:^|,)\s*([a-z_]+)\s*(?::|,|$)/g)) used.add(k[1]!);
      }
      for (const m of src.matchAll(/props=\{\{([^}]*)\}\}/g)) {
        for (const k of m[1]!.matchAll(/(?:^|,)\s*([a-z_]+)\s*:/g)) used.add(k[1]!);
      }
    }
    expect(used.size).toBeGreaterThan(10);
    expect([...used].filter((k) => !(ANALYTICS_PARAMS as readonly string[]).includes(k))).toEqual([]);
  });
});

describe('GTM container (docs/gtm)', () => {
  const file = JSON.parse(readFileSync(CONTAINER_PATH, 'utf8'));
  const cv = file.containerVersion;
  type Param = { key?: string; value?: string };
  const param = (t: { parameter: Param[] }, key: string) => t.parameter.find((p) => p.key === key)?.value;

  it('is the generator output, for container GTM-W99CBPLX (regenerate with npm run gtm:container)', () => {
    const id = param(
      cv.variable.find((v: { name: string }) => v.name === 'GA4 Measurement ID'),
      'value',
    )!;
    expect(file).toEqual(buildContainer(id));
    expect(cv.container.publicId).toBe(GTM_PUBLIC_ID);
  });

  it('carries the confirmed GA4 Measurement ID G-ZS4QVSFVG6, which is also the generator default', () => {
    expect(GA4_MEASUREMENT_ID).toBe('G-ZS4QVSFVG6');
    expect(
      param(
        cv.variable.find((v: { name: string }) => v.name === 'GA4 Measurement ID'),
        'value',
      ),
    ).toBe(GA4_MEASUREMENT_ID);
    expect(buildContainer()).toEqual(file);
    expect(JSON.stringify(file)).not.toMatch(/G-X{3,}/);
  });

  it('refuses placeholder or invalid Measurement IDs and accepts an explicit valid override', () => {
    for (const bad of [
      'G-XXXXXXXXXX',
      'G-XXXX1234',
      'G-AAAAAAAA',
      'G-0000000000',
      'G-ABCDEF1234',
      'G-1234567890',
      'G-TEST1234',
      'G-ABC',
      'G-zs4qvsfvg6',
      'GTM-W99CBPLX',
      'UA-12345-1',
      'G-ZS4QVSFVG6 ',
      '',
      'G-ABC<script>',
    ])
      expect(() => buildContainer(bad), bad).toThrow();
    expect(assertMeasurementId('G-ZS4QVSFVG6')).toBe('G-ZS4QVSFVG6');
    const other = buildContainer('G-AB12CD34EF');
    expect(JSON.stringify(other)).toContain('G-AB12CD34EF');
    expect(JSON.stringify(other)).not.toContain(GA4_MEASUREMENT_ID);
  });

  it('triggers on every site event and nothing else', () => {
    const re = new RegExp(ACTIVITY_REGEX);
    for (const e of ANALYTICS_EVENTS) expect(re.test(e)).toBe(true);
    for (const e of ['gtm.js', 'virtual_page_view', 'irf_consent_update', 'map_view_x']) expect(re.test(e)).toBe(false);
  });

  it('only GA4 tags, each one requiring analytics consent; no advertising tag', () => {
    expect(cv.tag.length).toBeGreaterThan(0);
    for (const t of cv.tag) {
      expect(['googtag', 'gaawe']).toContain(t.type);
      expect(t.consentSettings).toEqual({
        consentStatus: 'NEEDED',
        consentType: { type: 'LIST', list: [{ type: 'TEMPLATE', value: 'analytics_storage' }] },
      });
    }
  });

  it('sends URLs without query string (search text, tokens) — only utm_* — and a clean referrer', () => {
    const loc = (href: string) => runInNewContext(`(${CLEAN_LOCATION_JS})()`, { location: new URL(href), URL });
    expect(loc('https://www.italianrainforest.org/it?q=mario%20rossi&player=abc&utm_source=newsletter&utm_medium=email#map')).toBe(
      'https://www.italianrainforest.org/it?utm_source=newsletter&utm_medium=email',
    );
    expect(loc('https://www.italianrainforest.org/en/privacy?t=secret-token')).toBe('https://www.italianrainforest.org/en/privacy');
    const ref = (r: string) => runInNewContext(`(${CLEAN_REFERRER_JS})()`, { document: { referrer: r }, URL });
    expect(ref('https://mail.example.com/inbox?u=someone@example.com#x')).toBe('https://mail.example.com/inbox');
    expect(ref('')).toBeUndefined();
    for (const t of cv.tag) {
      const rows = (
        t.parameter.find((p: Param) => p.key === 'eventSettingsTable' || p.key === 'configSettingsTable') as { list: { map: Param[] }[] }
      ).list.map((row) => [row.map[0]!.value, row.map[1]!.value]);
      const location = rows.find(([k]) => k === 'page_location')?.[1];
      expect(location === '{{Page location (clean)}}' || location === '{{DLV - page_location}}').toBe(true);
    }
    const googleTag = cv.tag.find((t: { type: string }) => t.type === 'googtag');
    expect(JSON.stringify(googleTag)).toContain('{{Page referrer (clean)}}');
    expect(JSON.stringify(file)).not.toMatch(/linker|cross_domain|ads_|conversion/i);
  });

  it('marks non-Production traffic as internal', () => {
    const v = cv.variable.find((x: { name: string }) => x.name === 'Traffic type');
    expect(param(v, 'javascript')).toContain("==='production'?undefined:'internal'");
  });
});

describe('single GTM loader', () => {
  it('only the root layout loads GTM, through @next/third-parties, with the consent defaults first', () => {
    const layout = readFileSync('src/app/[locale]/layout.tsx', 'utf8');
    expect(layout).toMatch(/strategy="beforeInteractive"[\s\S]*consentDefaultScript\(\)/);
    expect(layout.indexOf('consentDefaultScript()')).toBeLessThan(layout.indexOf('<TagManager'));
    const loader = readFileSync('src/components/TagManager.tsx', 'utf8');
    expect(loader).toContain('<ConsentBanner');
    expect(loader).toContain("from '@next/third-parties/google'");
    // No hand-written GTM snippet anywhere else (no duplicate container, no noscript iframe without consent).
    expect(layout).not.toContain('googletagmanager.com');
    expect(loader).not.toContain('googletagmanager.com');
  });
});

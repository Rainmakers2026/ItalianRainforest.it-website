/**
 * Live source: Airtable RAINMAKERS OS, view "IRF Public" (read-only).
 *
 * ALL SIMULATED: Airtable is a stubbed `fetch` serving fixtures built from the published
 * snapshot (data/snapshot/irf-records.json, itself written from the real view by
 * `npm run data:sync`), plus private values and junk rows. No real Airtable request, no
 * Airtable record is ever modified. The real read is a separate, read-only check:
 * `npm run data:live-check`.
 *
 * Guards:
 *   - the allowlist (frozen), requested fields, second filter, GET only, pagination;
 *   - parity: the live rules reproduce the published snapshot exactly (shape-record.mjs, idempotent);
 *   - junk rows (empty, pasted header, credential-like values) never published;
 *   - additions, edits and deletions in the master appear at the next refresh;
 *   - validation: a view missing a whole type is refused, the last good dataset stays;
 *   - Airtable unavailable → last good dataset / snapshot, never an empty dataset;
 *   - REVEAL_GATED_CONTACTS cannot bring contacts back; LOGO private in the files;
 *   - monthly statistics (Europe/Rome month, frozen perimeter ∩ current dataset);
 *   - the refresh endpoint: secret required, counts only.
 */
import { existsSync, readFileSync } from 'node:fs';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PUBLIC_FILE_COLUMNS } from './support/public-columns';
import type { RawRecord } from '@/lib/data/normalize';
import type { PublicPlayer } from '@/lib/data/schema';

vi.mock('server-only', () => ({}));
const revalidated: string[] = [];
vi.mock('next/cache', () => ({
  revalidateTag: (t: string) => revalidated.push(`tag:${t}`),
  revalidatePath: (p: string) => revalidated.push(`path:${p}`),
  unstable_cache: (fn: () => unknown) => fn,
}));

// ---------- fixtures (from the published snapshot) ----------
function parseCsv(t: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let f = '';
  let q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i]!;
    if (q) {
      if (c === '"') {
        if (t[i + 1] === '"') (f += '"'), i++;
        else q = false;
      } else f += c;
    } else if (c === '"') q = true;
    else if (c === ',') row.push(f), (f = '');
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && t[i + 1] === '\n') i++;
      row.push(f), rows.push(row), (row = []), (f = '');
    } else f += c;
  }
  if (f || row.length) row.push(f), rows.push(row);
  return rows;
}
const snapshot = JSON.parse(readFileSync('data/snapshot/irf-records.json', 'utf8')) as { records: RawRecord[] };

const COLUMNS = ['COMPANY NAME', 'WEBSITE', 'REFERENCE', 'SHORT DESCRIPTION', 'INFORMATION SOURCE', 'MAIN TYPE', 'SECONDARY TYPE', 'ADDRESS', 'REGION', 'CITY', 'EMAIL', 'PHONE', 'INDUSTRY', 'STATUS', 'GOOGLE MAPS LINK', 'LOGO', 'Pasted field 1'];
const PRIVATE_MARK = 'PRIVATEVALUE7Q';
// A credential-shaped value (synthetic, built at run time): it must never be published.
const FAKE_PAT = `pat${'Zq9'.repeat(5).slice(0, 14)}.${'c0ffee'.repeat(11).slice(0, 64)}`;

const joined = (v: unknown) => (Array.isArray(v) ? v.join(';') : (v as string | undefined) ?? undefined);
type AirRec = { id: string; createdTime: string; fields: Record<string, unknown> };
function airtableRecords(): AirRec[] {
  const out: AirRec[] = snapshot.records.map((r, i) => ({
    id: `rec${String(i).padStart(5, '0')}`,
    createdTime: '2026-01-01T00:00:00.000Z',
    fields: {
      'COMPANY NAME': r.fields['COMPANY NAME'],
      WEBSITE: r.fields.WEBSITE ?? undefined,
      'SHORT DESCRIPTION': r.fields['SHORT DESCRIPTION'] ?? undefined,
      'MAIN TYPE': r.fields['MAIN TYPE'],
      ADDRESS: r.fields.ADDRESS ?? undefined,
      REGION: r.fields.REGION ?? undefined,
      CITY: r.fields.CITY ?? undefined,
      INDUSTRY: joined(r.fields.INDUSTRY),
      STATUS: r.fields.STATUS ?? undefined,
      // Private columns: a misbehaving source returns them anyway.
      EMAIL: `${PRIVATE_MARK.toLowerCase()}${i}@private.example`,
      PHONE: `+39 0${i} ${PRIVATE_MARK}`,
      REFERENCE: `REF ${PRIVATE_MARK} ${i}`,
      'INFORMATION SOURCE': `SRC ${PRIVATE_MARK}`,
      // Real tags plus free text outside the taxonomy: the free text is dropped by the
      // SECONDARY TYPE allowlist, never published.
      'SECONDARY TYPE': [joined(r.fields['SECONDARY TYPE']), `SEC ${PRIVATE_MARK}`].filter(Boolean).join(';'),
      LOGO: 'SI',
      'Pasted field 1': `PASTED ${PRIVATE_MARK}`,
    },
  }));
  // Junk rows of the real view: empty rows, a pasted header carrying a credential, a credential.
  for (let i = 0; i < 5; i++) out.push({ id: `recEMPTY${i}`, createdTime: '', fields: {} });
  out.push({ id: 'recHEADER', createdTime: '', fields: { 'COMPANY NAME': FAKE_PAT, 'MAIN TYPE': 'MAIN TYPE', STATUS: 'STATUS' } });
  out.push({ id: 'recSECRET', createdTime: '', fields: { 'COMPANY NAME': 'Leaky Ventures', 'MAIN TYPE': 'VC', 'SHORT DESCRIPTION': `token ${FAKE_PAT}` } });
  return out;
}

let fixture: AirRec[] = [];
const requested: string[] = [];
let failing: false | 'http' | 'network' = false;
function stubAirtable() {
  vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    if ((init?.method ?? 'GET') !== 'GET') throw new Error('write attempted');
    if (!url.startsWith('https://api.airtable.com/')) throw new Error(`unexpected host ${url}`);
    requested.push(url);
    if (failing === 'network') throw new TypeError('fetch failed');
    if (failing === 'http') return new Response('{}', { status: 503 });
    if (url.includes('/meta/bases/')) return Response.json({ tables: [{ id: 'tblTEST', name: 'RAINMAKERS OS', fields: COLUMNS.map((name) => ({ name })) }] });
    const u = new URL(url);
    const start = Number(u.searchParams.get('offset') ?? 0);
    const page = fixture.slice(start, start + 100);
    const next = start + 100 < fixture.length ? String(start + 100) : undefined;
    return Response.json({ records: page, ...(next ? { offset: next } : {}) });
  });
}

const ENV = { AIRTABLE_TOKEN: 'patTESTONLY.readonly', AIRTABLE_BASE_ID: 'appTEST', AIRTABLE_TABLE: 'tblTEST', AIRTABLE_VIEW: 'viwTEST', DOWNLOAD_REQUIRES_EMAIL: 'false' };
const clearEnv = () => {
  for (const k of [...Object.keys(ENV), 'AIRTABLE_SYNC_PAT', 'REVEAL_GATED_CONTACTS', 'DATA_REFRESH_SECRET', 'CRON_SECRET', 'EXPORT_COLUMNS']) delete process.env[k];
};

async function freshProvider() {
  vi.resetModules();
  const provider = await import('@/lib/data/provider');
  provider.resetDatasetCache();
  return provider;
}

// =============================================================================================
describe('allowlist and shared rules', () => {
  it('the live allowlist is frozen: exact Airtable names, no private field', async () => {
    const { LIVE_PUBLIC_FIELDS, KNOWN_PRIVATE_FIELDS, keepAllowlisted, liveRequestFields } = await import('@/lib/data/public-fields');
    // SECONDARY TYPE: owner decision 2026-12-04, player profile only (mapped to the taxonomy).
    expect([...LIVE_PUBLIC_FIELDS]).toEqual(['COMPANY NAME', 'WEBSITE', 'SHORT DESCRIPTION', 'MAIN TYPE', 'ADDRESS', 'REGION', 'CITY', 'INDUSTRY', 'STATUS', 'SECONDARY TYPE']);
    for (const f of KNOWN_PRIVATE_FIELDS) expect(LIVE_PUBLIC_FIELDS).not.toContain(f);
    for (const f of ['EMAIL', 'PHONE', 'LOGO', 'GOOGLE MAPS LINK', 'REFERENCE']) expect(LIVE_PUBLIC_FIELDS as readonly string[]).not.toContain(f);
    // Second filter: unknown and private keys dropped, case-sensitive.
    expect(keepAllowlisted({ 'COMPANY NAME': 'A', EMAIL: 'x@y.z', 'company name': 'b', 'NEW COLUMN': 1 })).toEqual({ 'COMPANY NAME': 'A' });
    // A new column of the master is private by default: never requested.
    expect(liveRequestFields([...COLUMNS, 'BOARD NOTES'])).not.toContain('BOARD NOTES');
  });

  it('parity: the live rules on the public view reproduce the published snapshot exactly', async () => {
    // The snapshot is written by `npm run data:sync` from the live path: shaping its public
    // fields again changes nothing (one rule set, shape-record.mjs, idempotent).
    const { createShaper } = await import('@/lib/data/shape-record.mjs');
    const { PROVINCES, REGIONS } = await import('@/lib/geo/territories');
    const displayText = JSON.parse(readFileSync('data/source/display-text.json', 'utf8')).entries;
    const typeMap = JSON.parse(readFileSync('data/source/player-type-overrides.json', 'utf8'));
    const { shapeRows } = createShaper({ regions: REGIONS, provinces: PROVINCES, displayText, typeMap });
    const { records } = shapeRows(
      snapshot.records.map((r) => {
        const f = r.fields;
        // The view carries the master value (kept in MAIN TYPE (EXPORT)), e.g. "FAMILY OFFICES / HOLDINGS".
        // Abroad players: the view's REGION holds their country (kept in COUNTRY).
        return { name: f['COMPANY NAME'], website: f.WEBSITE, description: f['SHORT DESCRIPTION'], type: f['MAIN TYPE (EXPORT)'] ?? f['MAIN TYPE'], address: f.ADDRESS, region: f.REGION ?? f.COUNTRY, city: f.CITY, industry: f.INDUSTRY, status: f.STATUS, secondaryType: joined(f['SECONDARY TYPE']) };
      }),
    );
    const strip = (f: Record<string, unknown>) => {
      const { LOGO: _l, Latitude: _a, Longitude: _b, 'GEO PRECISION': _g, ...rest } = f;
      return rest;
    };
    expect(records.map((r) => ({ id: r.id, fields: r.fields }))).toEqual(snapshot.records.map((r) => ({ id: r.id, fields: strip(r.fields) })));
  });

  it('junk rows are dropped: empty, pasted header, credential-like values, CRM notes removed', async () => {
    const { createShaper, looksLikeSecret } = await import('@/lib/data/shape-record.mjs');
    const { PROVINCES, REGIONS } = await import('@/lib/geo/territories');
    const { shapeRows } = createShaper({ regions: REGIONS, provinces: PROVINCES, displayText: {}, typeMap: { rename: {}, byName: {} } });
    expect(looksLikeSecret(FAKE_PAT)).toBe(true);
    expect(looksLikeSecret('Pattern Ventures')).toBe(false);
    const { records, report } = shapeRows([
      {},
      { name: '   ' },
      { name: 'COMPANY NAME', type: 'MAIN TYPE' },
      { name: FAKE_PAT, type: 'MAIN TYPE', sourceId: 'recH' },
      { name: 'Leaky', type: 'VC', description: `x ${FAKE_PAT}`, sourceId: 'recS' },
      { name: 'Alpha', type: 'VC', description: 'Seed fund. | CHELONIA ITALIA — STATUS CONTATTO: MEETING' },
      { name: 'Beta', type: ' startup ' },
      { name: 'Gamma', type: 'VENTURE BUILDER / STARTUP STUDIO' },
      { name: 'Delta', type: 'VC', status: 'INACTIVE' },
      // Contact details inside the description (EMAIL / PHONE are reserved): the description is dropped.
      { name: 'Epsilon', type: 'VC', description: 'Email: info@epsilon.example.' },
      { name: 'Zeta', type: 'VC', description: 'Seed fund. Tel: 02 1234567' },
      { name: 'Eta', type: 'VC', description: 'Seed fund. Call +39 333 1234567' },
      { name: 'Theta', type: 'VC', description: 'Actualités récentes 578 630 1089 30 1109 1040 38 507 342 1459 1112 430 1308 69' },
      { name: 'Iota', type: 'VC', description: 'Founded in 2019, 120 startups, 35 M€ invested in 12 deals.' },
    ]);
    expect(records.map((r) => r.fields['COMPANY NAME'])).toEqual(['Alpha', 'Gamma', 'Epsilon', 'Zeta', 'Eta', 'Theta', 'Iota']);
    expect(records[0]!.fields['SHORT DESCRIPTION']).toBe('Seed fund.');
    expect(records.slice(2, 6).map((r) => r.fields['SHORT DESCRIPTION'])).toEqual([null, null, null, null]);
    expect(records[6]!.fields['SHORT DESCRIPTION']).toBe('Founded in 2019, 120 startups, 35 M€ invested in 12 deals.');
    expect(report).toMatchObject({ empty: 2, header: 2, secretLike: ['recS'], startups: ['Beta'], inactive: ['Delta'] });
    expect(JSON.stringify({ records, report })).not.toContain(FAKE_PAT);
  });
});

// =============================================================================================
describe('live source end to end (stubbed Airtable)', () => {
  beforeAll(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    stubAirtable();
  });
  beforeEach(() => {
    clearEnv();
    Object.assign(process.env, ENV);
    fixture = airtableRecords();
    requested.length = 0;
    failing = false;
  });
  afterEach(() => vi.useRealTimers());
  afterAll(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    clearEnv();
  });

  it('reads every page, GET only, requesting only allowlisted fields of the configured view', async () => {
    const { getDatasetStatus } = await freshProvider();
    const { dataset, live } = await getDatasetStatus();
    const lists = requested.filter((u) => !u.includes('/meta/'));
    expect(lists.length).toBe(Math.ceil(fixture.length / 100));
    for (const u of lists) {
      const sp = new URL(u).searchParams;
      expect(sp.get('view')).toBe('viwTEST');
      expect(sp.getAll('fields[]')).toEqual(['COMPANY NAME', 'WEBSITE', 'SHORT DESCRIPTION', 'MAIN TYPE', 'ADDRESS', 'REGION', 'CITY', 'INDUSTRY', 'STATUS', 'SECONDARY TYPE']);
    }
    expect(dataset.source).toBe('airtable');
    expect(live).toMatchObject({ read: fixture.length, empty: 5, header: 1, secretLike: ['recSECRET'] });
  });

  it('publishes the same players as the snapshot; no private value, name or credential anywhere', async () => {
    const { getDataset } = await freshProvider();
    const ds = await getDataset();
    const snap = (await import('@/lib/data/provider')).SnapshotProvider;
    const { buildPublicDataset } = await import('@/lib/data/normalize');
    const ref = buildPublicDataset((await new snap().readRecords()).records).players;
    expect(ds.players.map((p) => p.name).sort()).toEqual(ref.map((p) => p.name).sort());
    expect(ds.players.map((p) => p.categories[0]).sort()).toEqual(ref.map((p) => p.categories[0]).sort());
    const text = JSON.stringify(ds);
    for (const v of [PRIVATE_MARK, PRIVATE_MARK.toLowerCase(), FAKE_PAT, 'private.example', 'Leaky Ventures', '"EMAIL"', '"PHONE"', '"LOGO"', 'Pasted field', 'SECONDARY']) expect(text).not.toContain(v);
    expect(ds.players.some((p) => p.categories[0] === 'venture-builder')).toBe(true);
    expect(ds.players.some((p) => /startup$/i.test(p.mainType ?? '') && !/studio/i.test(p.mainType ?? ''))).toBe(false);
  });

  it('API, downloads (all + filtered, CSV + XLSX) carry no private value and no private column', async () => {
    process.env.REVEAL_GATED_CONTACTS = 'true'; // removed option: must have no effect
    process.env.EXPORT_COLUMNS = 'master'; // the public layout is definitive: no override
    await freshProvider();
    const players = await import('@/app/api/players/route');
    const download = await import('@/app/api/download/route');
    const api = await (await players.GET()).text();
    const csvAll = await (await download.GET(new Request('http://localhost:3000/api/download?format=csv&scope=all', { headers: { 'x-forwarded-for': '10.9.0.1' } }))).text();
    const csvFiltered = await (await download.GET(new Request('http://localhost:3000/api/download?format=csv&scope=filtered&types=vc', { headers: { 'x-forwarded-for': '10.9.0.2' } }))).text();
    const xlsx = Buffer.from(await (await download.GET(new Request('http://localhost:3000/api/download?format=xlsx&scope=all', { headers: { 'x-forwarded-for': '10.9.0.3' } }))).arrayBuffer()).toString('latin1');
    for (const t of [api, csvAll, csvFiltered, xlsx]) for (const v of [PRIVATE_MARK, PRIVATE_MARK.toLowerCase(), FAKE_PAT, 'private.example']) expect(t).not.toContain(v);
    const rows = parseCsv(csvAll.replace(/^﻿/, '')).filter((r) => r.length > 1);
    // Definitive layout (EXPORT_COLUMNS=public): private columns are not in the files at all,
    // whatever the environment says (EXPORT_COLUMNS=master has no effect).
    expect(rows[0]).toEqual([...PUBLIC_FILE_COLUMNS]);
    for (const c of ['LOGO', 'EMAIL', 'PHONE', 'REFERENCE', 'INFORMATION SOURCE', 'SECONDARY TYPE', 'Pasted field 1']) {
      expect(rows[0], c).not.toContain(c);
      for (const t of [csvAll, csvFiltered, xlsx]) expect(t).not.toContain(c);
    }
    const filtered = parseCsv(csvFiltered.replace(/^﻿/, '')).filter((r) => r.length > 1).slice(1);
    expect(filtered.length).toBeGreaterThan(100); // every VC, not one page
  });

  it('additions, edits and deletions in the master appear at the next refresh', async () => {
    const { getDataset, resetDatasetCache } = await freshProvider();
    const before = await getDataset();
    const victim = fixture.find((r) => String(r.fields['COMPANY NAME']).toUpperCase() === '20 FUND')!;
    const edited = fixture.find((r) => String(r.fields['COMPANY NAME']).toUpperCase() === '360 CAPITAL')!;
    fixture = fixture.filter((r) => r !== victim);
    edited.fields['SHORT DESCRIPTION'] = 'New description from the master';
    fixture.push({ id: 'recNEW', createdTime: '', fields: { 'COMPANY NAME': 'Brand New Ventures', 'MAIN TYPE': 'VC', REGION: 'LOMBARDIA', CITY: 'MILANO', STATUS: 'ACTIVE' } });
    fixture.push({ id: 'recNEWSTARTUP', createdTime: '', fields: { 'COMPANY NAME': 'BRAND NEW STARTUP', 'MAIN TYPE': 'STARTUP' } });
    resetDatasetCache();
    const after = await getDataset();
    const names = after.players.map((p) => p.name);
    expect(names).not.toContain('20 Fund');
    expect(names).toContain('Brand New Ventures');
    expect(names.some((n) => /brand new startup/i.test(n))).toBe(false);
    expect(after.players.find((p) => p.name === '360 Capital')?.description).toBe('New description from the master');
    expect(after.players.length).toBe(before.players.length);
    // The new player is placed on the map from the local city cache (no geocoder call).
    expect(after.players.find((p) => p.name === 'Brand New Ventures')?.location?.lat).toBeTypeOf('number');
  });

  it('a view missing a whole player type is refused: the last good dataset stays', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { getDataset, resetDatasetCache } = await freshProvider();
    const good = await getDataset();
    expect(good.source).toBe('airtable');
    // The real view's filter bug: VENTURE BUILDER / STARTUP STUDIO excluded with the startups.
    fixture = fixture.filter((r) => !/VENTURE BUILDER/i.test(String(r.fields['MAIN TYPE'] ?? '')));
    vi.setSystemTime(Date.now() + 10 * 60_000);
    const kept = await getDataset();
    expect(kept.source).toBe('airtable');
    expect(kept.players.length).toBe(good.players.length);
    // Cold start while the view is still wrong: the validated snapshot, flagged.
    resetDatasetCache();
    const cold = await getDataset();
    expect(cold.source).toBe('snapshot');
    expect(cold.warnings.join()).toContain('live-refused:type-missing:venture-builder');
    expect(cold.players.some((p) => p.categories[0] === 'venture-builder')).toBe(true);
  });

  it('an empty view or a sudden drop is refused', async () => {
    const { assessLive } = await freshProvider();
    const ref = Array.from({ length: 200 }, (_, i) => ({ categories: [i % 2 ? 'vc' : 'media'] }) as PublicPlayer);
    expect(assessLive([], ref)).toContain('too-few:0');
    expect(assessLive(ref.slice(0, 120), ref).join()).toContain('drop:120/200');
    expect(assessLive(ref.slice(0, 190), ref)).toEqual([]);
  });

  it('Airtable unavailable (HTTP error or network): never an empty dataset', async () => {
    for (const mode of ['http', 'network'] as const) {
      const { getDataset } = await freshProvider();
      failing = mode;
      const ds = await getDataset();
      expect(ds.source).toBe('snapshot');
      expect(ds.players.length).toBeGreaterThan(700);
      expect(ds.warnings).toContain('source-unavailable');
    }
  }, 30_000);

  it('the CRM sync token is never used as the public read token', async () => {
    process.env.AIRTABLE_SYNC_PAT = ENV.AIRTABLE_TOKEN;
    const { getDataset } = await freshProvider();
    const ds = await getDataset();
    expect(ds.source).toBe('snapshot');
    expect(requested).toEqual([]);
  });
});

// =============================================================================================
describe('monthly statistics', () => {
  it('the month is the Europe/Rome month', async () => {
    const { romeMonth } = await import('@/lib/data/monthly');
    expect(romeMonth(new Date('2026-11-30T23:30:00Z'))).toBe('2026-12'); // 00:30 on Dec 1 in Rome (UTC+1)
    expect(romeMonth(new Date('2026-11-30T22:59:59Z'))).toBe('2026-11'); // 23:59:59 in Rome
    expect(romeMonth(new Date('2026-11-30T23:00:00Z'))).toBe('2026-12');
    expect(romeMonth(new Date('2026-11-30T21:59:00Z'))).toBe('2026-11');
    expect(romeMonth(new Date('2026-07-31T22:30:00Z'))).toBe('2026-08'); // summer time, UTC+2
  });

  it('published perimeter = frozen list ∩ current dataset: additions wait, removals apply at once', async () => {
    const { applySnapshot, snapshotOf } = await import('@/lib/data/monthly');
    const { computeStats } = await import('@/lib/data/stats');
    const p = (id: string, cat: string) => ({ id, name: id, categories: [cat], status: 'active', location: null, logo: null }) as unknown as PublicPlayer;
    const ds = (players: PublicPlayer[]) => ({ players, updatedAt: '2026-12-01T00:00:00Z', source: 'airtable' as const, hasDemoGeo: false, warnings: [] });
    const frozen = snapshotOf(ds([p('a', 'vc'), p('b', 'vc'), p('c', 'media')]), '2026-12', new Date('2026-12-01T00:05:00Z'));
    const later = ds([p('a', 'vc'), p('c', 'media'), p('d', 'vc')]); // b removed, d added
    const pub = applySnapshot(later, frozen);
    expect(pub.players.map((x) => x.id)).toEqual(['a', 'c']);
    const stats = computeStats({ ...later, players: pub.players, updatedAt: pub.frozenAt });
    expect(stats.total).toBe(2);
    expect(stats.categoryCounts.reduce((s, c) => s + c.count, 0)).toBe(stats.total);
    expect(stats.updatedAt).toBe('2026-12-01T00:05:00.000Z');
  });

  it('outside the Next.js runtime the published perimeter is the current dataset', async () => {
    const { getPublishedPlayers } = await import('@/lib/data/monthly');
    const ds = { players: [], updatedAt: '2026-12-02', source: 'snapshot' as const, hasDemoGeo: false, warnings: [] };
    const out = await getPublishedPlayers(ds, new Date('2026-12-15T10:00:00Z'));
    expect(out).toMatchObject({ month: '2026-12', frozen: existsSync('data/stats/monthly-snapshot.json') ? out.frozen : false });
  });
});

// =============================================================================================
describe('refresh endpoint /api/data/refresh', () => {
  const SECRET = 'r'.repeat(40);
  beforeAll(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    stubAirtable();
  });
  beforeEach(() => {
    clearEnv();
    Object.assign(process.env, ENV);
    fixture = airtableRecords();
    failing = false;
    revalidated.length = 0;
  });
  afterAll(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    clearEnv();
  });
  const call = async (auth?: string) => {
    vi.resetModules();
    const route = await import('@/app/api/data/refresh/route');
    return route.GET(new Request('http://localhost:3000/api/data/refresh', { headers: auth ? { authorization: `Bearer ${auth}` } : {} }));
  };

  it('disabled without a secret, 401 with a wrong one', async () => {
    expect((await call(SECRET)).status).toBe(503);
    process.env.DATA_REFRESH_SECRET = SECRET;
    expect((await call()).status).toBe(401);
    expect((await call('x'.repeat(40))).status).toBe(401);
    expect(revalidated).toEqual([]);
  });

  it('valid read: refreshes data and pages; the answer carries counts only', async () => {
    process.env.DATA_REFRESH_SECRET = SECRET;
    const res = await call(SECRET);
    expect(res.status).toBe(200);
    const text = await res.text();
    const body = JSON.parse(text);
    expect(body.live).toMatchObject({ ok: true });
    expect(body.served.source).toBe('airtable');
    expect(revalidated).toContain('tag:irf-dataset');
    for (const v of ['360 Capital', PRIVATE_MARK, FAKE_PAT, '"players":[']) expect(text).not.toContain(v);
  });

  it('refused read: nothing is invalidated, the problems are reported', async () => {
    process.env.DATA_REFRESH_SECRET = SECRET;
    fixture = fixture.filter((r) => !/VENTURE BUILDER/i.test(String(r.fields['MAIN TYPE'] ?? '')));
    const body = await (await call(SECRET)).json();
    expect(body.live.ok).toBe(false);
    expect(body.live.problems).toContain('type-missing:venture-builder');
    expect(revalidated).toEqual([]);
  });
});

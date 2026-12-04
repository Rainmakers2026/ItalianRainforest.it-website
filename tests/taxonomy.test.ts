/**
 * Official Italian Rainforest taxonomy (owner update 2026-12-04, same as the Rainmakers OS
 * master): 4 kinds of enablers, 21 public PLAYER TYPEs with the approved English names
 * (identical on the IT and EN site), TO VERIFY and ABROAD outside the families, STARTUPS never
 * public; the IT → EN mapping of MAIN TYPE, one type per player and counts that add up.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildPublicDataset, type RawRecord } from '@/lib/data/normalize';
import { computeStats } from '@/lib/data/stats';
import { CATEGORY_BY_KEY, CATEGORY_FAMILIES, categoryFromSource } from '@/lib/data/taxonomy';
import { applyTypeOverrides } from '@/lib/data/type-overrides';

const OFFICIAL = {
  personal: ['UNIVERSITY COURSES', 'INFORMAL EDUCATION', 'MENTORS GROUPS', 'FOUNDERS GROUPS', 'EVENTS / PRIZES AND AWARDS'],
  // STARTUPS is part of the owner's taxonomy (business) but never public: no category.
  business: [
    'PUBLIC INCUBATORS / ACCELERATORS',
    'PRIVATE INCUBATORS / ACCELERATORS',
    'VENTURE BUILDERS / STARTUP STUDIOS',
    'VENTURE CLIENTS',
  ],
  financial: [
    'VC FUNDS',
    'BUSINESS ANGEL NETWORKS',
    'RDFIS (REGIONAL DEVELOPMENT FINANCIAL INSTITUTIONS)',
    'CORPORATE VENTURE CAPITAL',
    'EQUITY CROWDFUNDING PLATFORMS',
    'FAMILY OFFICES / HOLDINGS',
    'STARTUP BANKS',
  ],
  environmental: ['INSTITUTIONS', 'MEDIA', 'CATEGORY ASSOCIATIONS', 'SCIENCE & TECHNOLOGY PARKS', 'COWORKING SPACES'],
};

/** Current MAIN TYPE values of the master: each maps to the public type of the same name. */
const MASTER_VALUES = [...Object.values(OFFICIAL).flat(), 'TO VERIFY', 'ABROAD'];

/** Official mapping table: original Italian MAIN TYPE → official English PLAYER TYPE. */
const IT_TO_EN: [string, string][] = [
  ['CORSI UNIVERSITARI', 'UNIVERSITY COURSES'],
  ['FORMAZIONE INFORMALE', 'INFORMAL EDUCATION'],
  ['GRUPPI DI MENTOR', 'MENTORS GROUPS'],
  ['GRUPPI DI FOUNDERS', 'FOUNDERS GROUPS'],
  ['INCUBATORI / ACCELERATORI PUBBLICI', 'PUBLIC INCUBATORS / ACCELERATORS'],
  ['INCUBATORS / ACCELERATORS', 'PUBLIC INCUBATORS / ACCELERATORS'],
  ['INCUBATORI / ACCELERATORI PRIVATI', 'PRIVATE INCUBATORS / ACCELERATORS'],
  ['VENTURE BUILDER / STARTUP STUDIO', 'VENTURE BUILDERS / STARTUP STUDIOS'],
  ['EVENTI / PREMI', 'EVENTS / PRIZES AND AWARDS'],
  ['VC', 'VC FUNDS'],
  ['BUSINESS ANGEL NETWORK', 'BUSINESS ANGEL NETWORKS'],
  ['FINANZIARIE REGIONALI', 'RDFIS (REGIONAL DEVELOPMENT FINANCIAL INSTITUTIONS)'],
  ['CORPORATE VENTURE CAPITAL', 'CORPORATE VENTURE CAPITAL'],
  ['PIATTAFORME EQUITY CROWDFUNDING', 'EQUITY CROWDFUNDING PLATFORMS'],
  ['FAMILY OFFICE', 'FAMILY OFFICES / HOLDINGS'],
  // Master value until 2026-12-04 (renamed by the owner): historical data keeps the same public type.
  ['FAMILY OFFICES', 'FAMILY OFFICES / HOLDINGS'],
  ['BANCHE PER STARTUP', 'STARTUP BANKS'],
  ['ISTITUZIONI', 'INSTITUTIONS'],
  ['MEDIA', 'MEDIA'],
  ['ASSOCIAZIONI DI CATEGORIA', 'CATEGORY ASSOCIATIONS'],
  ['PARCHI SCIENTIFICI TECNOLOGICI', 'SCIENCE & TECHNOLOGY PARKS'],
  ['COWORKING', 'COWORKING SPACES'],
];

const labelOf = (key: string) => CATEGORY_BY_KEY[key as keyof typeof CATEGORY_BY_KEY].label;

describe('official taxonomy', () => {
  it('4 kinds of enablers in the approved order, 21 PLAYER TYPEs with the exact official names and order', () => {
    expect(CATEGORY_FAMILIES.map((f) => f.key)).toEqual(['personal', 'business', 'financial', 'environmental']);
    for (const f of CATEGORY_FAMILIES) expect(f.categories.map((k) => labelOf(k).en)).toEqual(OFFICIAL[f.key]);
    expect(CATEGORY_FAMILIES.flatMap((f) => f.categories)).toHaveLength(21);
    expect(labelOf('unclassified').en).toBe('TO VERIFY');
    expect(labelOf('abroad').en).toBe('ABROAD');
  });

  it('every current MAIN TYPE of the master maps to the public type of the same name (snapshot and live path)', () => {
    for (const v of MASTER_VALUES) {
      expect(labelOf(categoryFromSource(v)!).en).toBe(v);
      const [rec] = applyTypeOverrides([{ id: 'x', fields: { 'COMPANY NAME': 'Synthetic Org', 'MAIN TYPE': v } }]);
      expect(labelOf(categoryFromSource(String(rec!.fields['MAIN TYPE']))!).en).toBe(v);
    }
  });

  it('the PLAYER TYPE name is the same English name on the Italian and the English site', () => {
    for (const k of CATEGORY_FAMILIES.flatMap((f) => f.categories)) {
      const c = CATEGORY_BY_KEY[k];
      expect(c.label.it).toBe(c.label.en);
      expect(c.short.it).toBe(c.label.en); // never abbreviated
      expect(c.family).toBe(CATEGORY_FAMILIES.find((f) => (f.categories as readonly string[]).includes(k))!.key);
    }
  });

  it('official IT → EN mapping (MAIN TYPE, spaces / case / slash spacing normalised), live path included', () => {
    for (const [it, en] of IT_TO_EN) {
      expect(labelOf(categoryFromSource(it)!).en).toBe(en);
      expect(labelOf(categoryFromSource(`  ${it.toLowerCase().replace(' / ', '/')} `)!).en).toBe(en);
      const [rec] = applyTypeOverrides([{ id: 'x', fields: { 'COMPANY NAME': 'Synthetic Org', 'MAIN TYPE': it } }]);
      expect(labelOf(categoryFromSource(String(rec!.fields['MAIN TYPE']))!).en).toBe(en);
    }
  });

  it('STARTUP / STARTUPS (exact match) are excluded; types merely containing the word are not', () => {
    expect(categoryFromSource('STARTUP')).toBeNull();
    expect(categoryFromSource('STARTUPS')).toBeNull();
    expect(labelOf(categoryFromSource('VENTURE BUILDER/STARTUP STUDIO')!).en).toBe('VENTURE BUILDERS / STARTUP STUDIOS');
    expect(labelOf(categoryFromSource('VENTURE BUILDERS / STARTUP STUDIOS')!).en).toBe('VENTURE BUILDERS / STARTUP STUDIOS');
    expect(labelOf(categoryFromSource('STARTUP STUDIO')!).en).toBe('VENTURE BUILDERS / STARTUP STUDIOS');
    expect(labelOf(categoryFromSource('BANCHE PER STARTUP')!).en).toBe('STARTUP BANKS');
  });

  it('public snapshot: every player classified in one of the 21 types (or TO VERIFY / ABROAD), counts add up per type and per kind', () => {
    const snap = JSON.parse(readFileSync('data/snapshot/irf-records.json', 'utf8')) as { records: RawRecord[] };
    const players = buildPublicDataset(snap.records, { logos: {}, geo: {} } as never).players;
    const twenty = new Set<string>(CATEGORY_FAMILIES.flatMap((f) => f.categories));
    // TO VERIFY and ABROAD are values of the master, public outside the four families (owner decision 2026-12-04).
    const outside = new Set(['unclassified', 'abroad']);
    expect(players.filter((p) => p.categories.length !== 1 || !(twenty.has(p.categories[0]!) || outside.has(p.categories[0]!))).map((p) => p.name)).toEqual([]);
    const stats = computeStats({
      players,
      updatedAt: '2026-11-24T00:00:00Z',
      source: 'snapshot',
      hasDemoGeo: false,
      warnings: [],
    } as never);
    expect(stats.categoryCounts.reduce((s, c) => s + c.count, 0)).toBe(stats.total);
    const outsideCount = stats.categoryCounts.filter((c) => outside.has(c.key)).reduce((s, c) => s + c.count, 0);
    expect(Object.values(stats.familyCounts as Record<string, number>).reduce((s, n) => s + n, 0) + outsideCount).toBe(stats.total);
  });
});

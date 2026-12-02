/**
 * Official Italian Rainforest taxonomy (FINAL MASTER IMPLEMENTATION §15–16): 4 kinds of
 * enablers, 20 PLAYER TYPEs with the approved English names (identical on the IT and EN site),
 * the official IT → EN mapping of MAIN TYPE, one type per player and counts that add up.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildPublicDataset, type RawRecord } from '@/lib/data/normalize';
import { computeStats } from '@/lib/data/stats';
import { CATEGORY_BY_KEY, CATEGORY_FAMILIES, categoryFromSource } from '@/lib/data/taxonomy';
import { applyTypeOverrides } from '@/lib/data/type-overrides';

const OFFICIAL = {
  personal: ['UNIVERSITY COURSES', 'INFORMAL EDUCATION', 'MENTORS GROUPS', 'FOUNDERS GROUPS'],
  business: [
    'INCUBATORS / ACCELERATORS',
    'PRIVATE INCUBATORS / ACCELERATORS',
    'VENTURE BUILDER / STARTUP STUDIO',
    'EVENTS / PRIZES AND AWARDS',
  ],
  financial: [
    'VC',
    'BUSINESS ANGEL NETWORK',
    'RDFIS (REGIONAL DEVELOPMENT FINANCIAL INSTITUTIONS)',
    'CORPORATE VENTURE CAPITAL',
    'EQUITY CROWDFUNDING PLATFORMS',
    'FAMILY OFFICE',
    'STARTUP BANKS',
  ],
  environmental: ['INSTITUTIONS', 'MEDIA', 'CATEGORY ASSOCIATIONS', 'SCIENCE & TECHNOLOGY PARKS', 'COWORKING'],
};

/** Official mapping table: original Italian MAIN TYPE → official English PLAYER TYPE. */
const IT_TO_EN: [string, string][] = [
  ['CORSI UNIVERSITARI', 'UNIVERSITY COURSES'],
  ['FORMAZIONE INFORMALE', 'INFORMAL EDUCATION'],
  ['GRUPPI DI MENTOR', 'MENTORS GROUPS'],
  ['GRUPPI DI FOUNDERS', 'FOUNDERS GROUPS'],
  ['INCUBATORI / ACCELERATORI PUBBLICI', 'INCUBATORS / ACCELERATORS'],
  ['INCUBATORI / ACCELERATORI PRIVATI', 'PRIVATE INCUBATORS / ACCELERATORS'],
  ['VENTURE BUILDER / STARTUP STUDIO', 'VENTURE BUILDER / STARTUP STUDIO'],
  ['EVENTI / PREMI', 'EVENTS / PRIZES AND AWARDS'],
  ['VC', 'VC'],
  ['BUSINESS ANGEL NETWORK', 'BUSINESS ANGEL NETWORK'],
  ['FINANZIARIE REGIONALI', 'RDFIS (REGIONAL DEVELOPMENT FINANCIAL INSTITUTIONS)'],
  ['CORPORATE VENTURE CAPITAL', 'CORPORATE VENTURE CAPITAL'],
  ['PIATTAFORME EQUITY CROWDFUNDING', 'EQUITY CROWDFUNDING PLATFORMS'],
  ['FAMILY OFFICE', 'FAMILY OFFICE'],
  ['BANCHE PER STARTUP', 'STARTUP BANKS'],
  ['ISTITUZIONI', 'INSTITUTIONS'],
  ['MEDIA', 'MEDIA'],
  ['ASSOCIAZIONI DI CATEGORIA', 'CATEGORY ASSOCIATIONS'],
  ['PARCHI SCIENTIFICI TECNOLOGICI', 'SCIENCE & TECHNOLOGY PARKS'],
  ['COWORKING', 'COWORKING'],
];

const labelOf = (key: string) => CATEGORY_BY_KEY[key as keyof typeof CATEGORY_BY_KEY].label;

describe('official taxonomy', () => {
  it('4 kinds of enablers in the approved order, 20 PLAYER TYPEs with the exact official names and order', () => {
    expect(CATEGORY_FAMILIES.map((f) => f.key)).toEqual(['personal', 'business', 'financial', 'environmental']);
    for (const f of CATEGORY_FAMILIES) expect(f.categories.map((k) => labelOf(k).en)).toEqual(OFFICIAL[f.key]);
    expect(CATEGORY_FAMILIES.flatMap((f) => f.categories)).toHaveLength(20);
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

  it('STARTUP (exact match) is excluded; types merely containing the word are not', () => {
    expect(categoryFromSource('STARTUP')).toBeNull();
    expect(labelOf(categoryFromSource('VENTURE BUILDER/STARTUP STUDIO')!).en).toBe('VENTURE BUILDER / STARTUP STUDIO');
    expect(labelOf(categoryFromSource('STARTUP STUDIO')!).en).toBe('VENTURE BUILDER / STARTUP STUDIO');
    expect(labelOf(categoryFromSource('BANCHE PER STARTUP')!).en).toBe('STARTUP BANKS');
  });

  it('public snapshot: every player classified in one of the 20 types, counts add up per type and per kind', () => {
    const snap = JSON.parse(readFileSync('data/snapshot/irf-records.json', 'utf8')) as { records: RawRecord[] };
    const players = buildPublicDataset(snap.records, { logos: {}, geo: {} } as never).players;
    const twenty = new Set<string>(CATEGORY_FAMILIES.flatMap((f) => f.categories));
    expect(players.filter((p) => p.categories.length !== 1 || !twenty.has(p.categories[0]!)).map((p) => p.name)).toEqual([]);
    const stats = computeStats({
      players,
      updatedAt: '2026-11-24T00:00:00Z',
      source: 'snapshot',
      hasDemoGeo: false,
      warnings: [],
    } as never);
    expect(stats.categoryCounts.reduce((s, c) => s + c.count, 0)).toBe(stats.total);
    expect(Object.values(stats.familyCounts as Record<string, number>).reduce((s, n) => s + n, 0)).toBe(stats.total);
  });
});

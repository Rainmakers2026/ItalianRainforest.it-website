/**
 * ABROAD in the region filter (owner request 2026-12-09): abroad players carry their country in the
 * master's REGION ("FRANCE", "USA"); the shaper keeps it as COUNTRY, the region filter offers ABROAD
 * (last option), and an abroad player never counts for an Italian region.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { createShaper } from '@/lib/data/shape-record.mjs';
import { normalizeRecord, type RawRecord } from '@/lib/data/normalize';
import type { PublicPlayer } from '@/lib/data/schema';
import { assessLive } from '@/lib/data/provider';
import { exportTable } from '@/lib/export';
import { ABROAD_REGION, applyFilters, DEFAULT_FILTERS, facetCounts, parseFilters, playerRegion } from '@/lib/filters';
import { PROVINCES, REGIONS } from '@/lib/geo/territories';

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ revalidateTag: () => {}, revalidatePath: () => {}, unstable_cache: (fn: () => unknown) => fn }));

const displayText = JSON.parse(readFileSync('data/source/display-text.json', 'utf8')).entries;
const typeMap = JSON.parse(readFileSync('data/source/player-type-overrides.json', 'utf8'));
const { shapeRows } = createShaper({ regions: REGIONS, provinces: PROVINCES, displayText, typeMap });

const row = (name: string, region: string | null, extra: Record<string, unknown> = {}) => ({
  name,
  website: `https://${name.toLowerCase().replace(/\W+/g, '')}.example`,
  description: 'A test enabler.',
  type: 'VC FUNDS',
  address: null,
  region,
  city: null,
  industry: 'Fintech',
  status: 'ATTIVO',
  ...extra,
});

function shape(rows: ReturnType<typeof row>[]): PublicPlayer[] {
  const { records } = shapeRows(rows);
  return records.map((r: RawRecord) => normalizeRecord(r)).filter((p): p is PublicPlayer => !!p);
}

describe('abroad players (country in REGION)', () => {
  const players = shape([
    row('Alpha Capital', 'LOMBARDIA', { city: 'Milano' }),
    row('Beta Ventures', 'FRANCE', { city: 'Paris', address: 'PARIS EXPO, 75015 PARIS, FRANCE' }),
    row('Gamma Fund', 'UNITED KINGDOM', { city: 'London' }),
    row('Delta Partners', 'USA'),
    // A German address mentioning an Italian-looking token must not become an Italian region.
    row('Epsilon Hub', 'GERMANY', { address: 'Hauptstrasse 1, 67433 Neustadt, MI' }),
    row('Zeta Lab', null, { city: 'Torino' }),
  ]);
  const by = (n: string) => players.find((p) => p.name === n)!;

  it('keeps the country, never an Italian region, never coordinates', () => {
    expect(by('Beta Ventures').location).toMatchObject({ country: 'France', region: null, city: 'Paris' });
    expect(by('Gamma Fund').location?.country).toBe('United Kingdom');
    expect(by('Delta Partners').location).toMatchObject({ country: 'USA', region: null, lat: null, lng: null });
    expect(by('Epsilon Hub').location).toMatchObject({ country: 'Germany', region: null, province: null });
    expect(by('Alpha Capital').location?.country).toBe('Italy');
  });

  it('region filter: ABROAD (exclusive) and the Italian regions', () => {
    expect(players.map(playerRegion)).toEqual(['lombardia', 'abroad', 'abroad', 'abroad', 'abroad', null]);
    const abroad = applyFilters(players, { ...DEFAULT_FILTERS, region: ABROAD_REGION }).map((p) => p.name);
    expect(abroad).toEqual(['Beta Ventures', 'Gamma Fund', 'Delta Partners', 'Epsilon Hub']);
    expect(facetCounts(players, DEFAULT_FILTERS, 'region').get(ABROAD_REGION)).toBe(4);
    expect(parseFilters(new URLSearchParams('region=abroad')).region).toBe('abroad');
    expect(parseFilters(new URLSearchParams('region=atlantis')).region).toBeNull();
  });

  it('CSV / XLSX REGION cell carries the country of abroad players', () => {
    const [italy, france] = exportTable([by('Alpha Capital'), by('Beta Ventures')], ['REGION']);
    expect(italy).toEqual(['LOMBARDIA']);
    expect(france).toEqual(['FRANCE']);
  });

  it('live validation: ABROAD / TO VERIFY emptied by the owner is not a refusal; a real type is', () => {
    const p = (id: string, k: PublicPlayer['categories'][number]) => ({ ...by('Alpha Capital'), id, categories: [k] }) as PublicPlayer;
    const ref = [...Array.from({ length: 60 }, (_, i) => p(`v${i}`, 'vc')), ...Array.from({ length: 12 }, (_, i) => p(`a${i}`, 'abroad'))];
    const live = [...ref.slice(0, 60), ...Array.from({ length: 12 }, (_, i) => p(`n${i}`, 'vc'))];
    expect(assessLive(live, ref)).toEqual([]);
    const noVc = ref.map((x) => (x.categories[0] === 'vc' ? { ...x, categories: ['angels'] } : x)) as PublicPlayer[];
    expect(assessLive(noVc, ref)).toContain('type-missing:vc');
  });

  it('MAIN TYPE ABROAD and TO VERIFY are never public (map, database, charts, counts, files)', () => {
    const out = shape([
      row('Kappa Abroad', 'FRANCE', { type: 'ABROAD' }),
      row('Lambda Verify', 'LAZIO', { type: 'TO VERIFY' }),
      row('Mu Unknown', 'LAZIO', { type: 'SOMETHING NEW' }),
      row('Nu Fund', 'FRANCE'),
    ]);
    expect(out.map((p) => p.name)).toEqual(['Nu Fund']);
    expect(out[0]!.categories).toEqual(['vc']);
  });
});

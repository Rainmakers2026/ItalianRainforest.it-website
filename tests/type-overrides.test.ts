/**
 * Live source parity: the Italian Rainforest type rules applied to the master values give
 * exactly the snapshot's types and numbers (so switching to the live Airtable source changes
 * no category, KPI or count). Reads only the public snapshot.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildPublicDataset, type RawRecord } from '@/lib/data/normalize';
import { computeStats } from '@/lib/data/stats';
import { applyTypeOverrides } from '@/lib/data/type-overrides';

const snap = JSON.parse(readFileSync('data/snapshot/irf-records.json', 'utf8')) as { records: RawRecord[] };
const lookups = { logos: {}, geo: {} } as never;

/** The records as the master serves them: MAIN TYPE = the master value, no importer field. */
const asMaster = (records: RawRecord[]): RawRecord[] =>
  records.map((r) => {
    const { 'MAIN TYPE (EXPORT)': exported, ...rest } = r.fields;
    return { ...r, fields: { ...rest, 'MAIN TYPE': exported ?? r.fields['MAIN TYPE'] } };
  });

describe('live source: type overrides', () => {
  it('every record gets the same MAIN TYPE as the snapshot', () => {
    const live = applyTypeOverrides(asMaster(snap.records));
    const diff = live.filter((r, i) => r.fields['MAIN TYPE'] !== snap.records[i]!.fields['MAIN TYPE']);
    expect(diff.map((r) => r.fields['COMPANY NAME'])).toEqual([]);
  });

  it('same public dataset numbers (total, per type, Eventi = 15)', () => {
    const ds = (players: ReturnType<typeof buildPublicDataset>['players']) =>
      ({ players, updatedAt: '2026-11-24T00:00:00Z', source: 'snapshot', hasDemoGeo: false, warnings: [] }) as never;
    const a = computeStats(ds(buildPublicDataset(snap.records, lookups).players));
    const b = computeStats(ds(buildPublicDataset(applyTypeOverrides(asMaster(snap.records)), lookups).players));
    expect(b.total).toBe(a.total);
    expect(b.categoryCounts).toEqual(a.categoryCounts);
    expect(b.categoryCounts.find((c) => c.key === 'events')?.count).toBe(15);
  });

  it('STARTUP is never overridden (and stays excluded); the master value is kept for the files', () => {
    const recs: RawRecord[] = [
      { id: 'r1', fields: { 'COMPANY NAME': 'Startup Weekend Bari', 'MAIN TYPE': 'STARTUP' } },
      { id: 'r2', fields: { 'COMPANY NAME': 'Any Coworking', 'MAIN TYPE': 'COWORKING' } },
      { id: 'r3', fields: { 'COMPANY NAME': 'Studio X', 'MAIN TYPE': 'VENTURE BUILDER / STARTUP STUDIO' } },
    ];
    const out = applyTypeOverrides(recs);
    expect(out[0]!.fields['MAIN TYPE']).toBe('STARTUP');
    expect(out[1]!.fields).toMatchObject({ 'MAIN TYPE': 'COWORKING', 'MAIN TYPE (EXPORT)': 'COWORKING' });
    expect(out[2]!.fields['MAIN TYPE']).toBe('VENTURE BUILDER / STARTUP STUDIO');
    expect(buildPublicDataset(out, lookups).players.map((p) => p.name)).not.toContain('Startup Weekend Bari');
  });
});

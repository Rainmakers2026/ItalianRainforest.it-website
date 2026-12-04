/**
 * Live source parity: the Italian Rainforest type rules applied to the master values give
 * exactly the snapshot's types and numbers (so switching to the live Airtable source changes
 * no category, KPI or count). Reads only the public snapshot.
 */
import { describe, expect, it } from 'vitest';
import { buildPublicDataset, type RawRecord } from '@/lib/data/normalize';
import { applyTypeOverrides } from '@/lib/data/type-overrides';

const lookups = { logos: {}, geo: {} } as never;

describe('live source: type overrides', () => {
  // Parity of the live source with the snapshot is now guarded end to end by
  // tests/live-source.test.ts (both sources go through src/lib/data/shape-record.mjs).

  it('STARTUP is never overridden (and stays excluded); the master value is kept for the files', () => {
    const recs: RawRecord[] = [
      { id: 'r1', fields: { 'COMPANY NAME': 'Startup Weekend Bari', 'MAIN TYPE': 'STARTUP' } },
      { id: 'r2', fields: { 'COMPANY NAME': 'Any Coworking', 'MAIN TYPE': 'COWORKING' } },
      { id: 'r3', fields: { 'COMPANY NAME': 'Studio X', 'MAIN TYPE': 'VENTURE BUILDER / STARTUP STUDIO' } },
    ];
    const out = applyTypeOverrides(recs);
    expect(out[0]!.fields['MAIN TYPE']).toBe('STARTUP');
    expect(out[1]!.fields).toMatchObject({ 'MAIN TYPE': 'COWORKING SPACES', 'MAIN TYPE (EXPORT)': 'COWORKING' });
    expect(out[2]!.fields['MAIN TYPE']).toBe('VENTURE BUILDERS / STARTUP STUDIOS');
    expect(buildPublicDataset(out, lookups).players.map((p) => p.name)).not.toContain('Startup Weekend Bari');
  });
});

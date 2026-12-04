/**
 * The public records of the master export fixture (data/source/irf-database.csv, with its public
 * view overlaid), shaped in memory by the importer's rules (scripts/import-irf-csv.mjs →
 * src/lib/data/shape-record.mjs). Since the published snapshot is written from the live view
 * (`npm run data:sync`), the tests that compare "master → public dataset" use this instead of
 * data/snapshot/irf-records.json; the published snapshot is guarded separately (no startup,
 * no reserved value, parity with the live rules).
 */
import { existsSync, readFileSync } from 'node:fs';
import type { RawRecord } from '@/lib/data/normalize';
import { createShaper, normName } from '@/lib/data/shape-record.mjs';
import { PROVINCES, REGIONS } from '@/lib/geo/territories';
// @ts-expect-error plain ESM helper shared with the importer
import { overlayPublicView, VIEW_FILE } from '../../scripts/lib/public-view.mjs';

export function parseCsv(t: string): string[][] {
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

export const MASTER_FILE = 'data/source/irf-database.csv';
const read = (f: string) => parseCsv(readFileSync(f, 'utf8').replace(/^﻿/, ''));

/** Header and rows of the master fixture, the public view overlaid exactly as the importer does. */
export function masterFixture(): { header: string[]; rows: string[][] } {
  const [h, ...rows] = read(MASTER_FILE);
  const header = h!.map((c) => c.trim());
  return { header, rows: existsSync(VIEW_FILE) ? overlayPublicView(header, rows, read(VIEW_FILE), normName).rows : rows };
}

/** The importer's public records of the master fixture (no logo / geo fields: lookups add them). */
export function csvPublicSnapshot(): { exportDate: string; records: RawRecord[] } {
  const { header, rows } = masterFixture();
  const col = (n: string) => header.findIndex((c) => c.toUpperCase() === n);
  const type = col('MAIN TYPE') >= 0 ? col('MAIN TYPE') : col('PLAYER TYPE');
  const secondary = col('SECONDARY TYPE');
  const displayText = JSON.parse(readFileSync('data/source/display-text.json', 'utf8')).entries;
  const typeMap = JSON.parse(readFileSync('data/source/player-type-overrides.json', 'utf8'));
  const { shapeRows } = createShaper({ regions: REGIONS, provinces: PROVINCES, displayText, typeMap });
  const { records } = shapeRows(
    rows.map((r) => ({
      name: r[header[0] === 'Map' ? 0 : col('COMPANY NAME')],
      website: r[col('WEBSITE')],
      description: r[col('SHORT DESCRIPTION')],
      type: r[type],
      address: r[col('ADDRESS')],
      region: r[col('REGION')],
      city: r[col('CITY')],
      industry: r[col('INDUSTRY')],
      status: r[col('STATUS')],
      secondaryType: secondary >= 0 ? r[secondary] : null,
    })),
  );
  return { exportDate: '2026-12-02', records: records.map((r) => ({ id: r.id, fields: r.fields })) as RawRecord[] };
}

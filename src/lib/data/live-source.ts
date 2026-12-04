import 'server-only';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import displayText from '../../../data/source/display-text.json' with { type: 'json' };
import typeMap from '../../../data/source/player-type-overrides.json' with { type: 'json' };
import { PROVINCES, REGIONS } from '../geo/territories';
import { readAllRecords, readTableColumns, requestCounter, type AirtableConfig } from './airtable-readonly';
import type { RawRecord } from './normalize';
import { keepAllowlisted, LIVE_REQUIRED_FIELDS, liveRequestFields } from './public-fields';
import { createShaper, type ShapeReport } from './shape-record.mjs';

/**
 * Live source: the Airtable view "IRF Public" of RAINMAKERS OS, read-only, server-side only.
 *
 *  1. columns of the table (Metadata API, names only) → the allowlisted fields that exist;
 *  2. every record of the view, paginated, ONLY the allowlisted fields requested;
 *  3. second filter: whatever the source returned, only allowlisted fields are kept;
 *  4. the shared shaping rules (src/lib/data/shape-record.mjs, the same as the CSV importer):
 *     empty / header / credential-like rows dropped, dedupe, STARTUP (exact) and INACTIVE
 *     excluded, CRM notes removed, re-casing, address/REGION check, MAIN TYPE → taxonomy;
 *  5. position from the local geocoding caches (no runtime call to any geocoder).
 *
 * The result has exactly the shape of data/snapshot/irf-records.json, so the same normaliser,
 * filters, statistics and downloads apply to both sources. Validation against the last good
 * dataset and caching are done by the data provider.
 */

export type LiveReport = ShapeReport & {
  /** Records returned by the view (before any rule). */
  read: number;
  /** Records kept after shaping (before the public normaliser). */
  shaped: number;
  /** Fields requested from Airtable (names only). */
  fields: string[];
  /** Read-only GET requests used for this read. */
  requests: number;
  geo: { address: number; city: number; region: number; none: number };
};

const { shapeRows } = createShaper({
  regions: REGIONS,
  provinces: PROVINCES,
  displayText: (displayText as unknown as { entries: Parameters<typeof createShaper>[0]['displayText'] }).entries,
  typeMap: typeMap as Parameters<typeof createShaper>[0]['typeMap'],
});

const dataFile = (...p: string[]) => path.join(process.cwd(), 'data', ...p);
async function readJson<T>(file: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await readFile(dataFile('snapshot', file), 'utf8')) as T;
  } catch {
    return fallback;
  }
}
type GeoHit = { lat: number; lng: number } | null;
type GeoEntry = { sig?: string; lat: number | null; lng: number | null; precision: 'address' | 'city' | 'region' | null };

export async function readLiveRecords(cfg: AirtableConfig): Promise<{ records: RawRecord[]; columns: string[] | null; report: LiveReport }> {
  const before = requestCounter.count;
  const columns = await readTableColumns(cfg);
  if (columns) {
    const missing = LIVE_REQUIRED_FIELDS.filter((f) => !columns.includes(f));
    if (missing.length) throw new Error(`Airtable view unusable: required field(s) missing: ${missing.join(', ')}`);
  }
  const fields = liveRequestFields(columns);
  const raw = await readAllRecords(cfg, fields);

  const { records: shaped, report } = shapeRows(
    raw.map((r) => {
      const f = keepAllowlisted(r.fields);
      return {
        sourceId: r.id,
        name: f['COMPANY NAME'],
        website: f.WEBSITE,
        description: f['SHORT DESCRIPTION'],
        type: f['MAIN TYPE'],
        address: f.ADDRESS,
        region: f.REGION,
        city: f.CITY,
        industry: f.INDUSTRY,
        status: f.STATUS,
        secondaryType: f['SECONDARY TYPE'],
      };
    }),
  );

  // Positions: the address-level cache of scripts/geocode-irf.mjs when the record's address,
  // city and region are unchanged; otherwise city, then region, from the query cache.
  const geoCache = await readJson<Record<string, GeoEntry>>('geocode-cache.json', {});
  const queries = await readJson<Record<string, GeoHit>>('geocode-queries.json', {});
  const geo = { address: 0, city: 0, region: 0, none: 0 };
  const records: RawRecord[] = shaped.map(({ _key: _k, _logoFlag: _l, ...r }) => {
    const f = r.fields as Record<string, unknown>;
    const sig = [f.ADDRESS, f['ADDRESS CHECK'], f.CITY, f.REGION].join('|');
    const cached = geoCache[r.id];
    let hit: { lat: number; lng: number; precision: 'address' | 'city' | 'region' } | null = null;
    if (cached?.sig === sig && cached.lat != null && cached.lng != null && cached.precision) hit = { lat: cached.lat, lng: cached.lng, precision: cached.precision };
    if (!hit && f.CITY && f.REGION) {
      const q = queries[JSON.stringify({ city: f.CITY, state: f.REGION })];
      if (q) hit = { ...q, precision: 'city' };
    }
    if (!hit && f.REGION) {
      const q = queries[JSON.stringify({ state: f.REGION })];
      if (q) hit = { ...q, precision: 'region' };
    }
    if (hit) {
      geo[hit.precision]++;
      return { ...r, fields: { ...f, Latitude: hit.lat, Longitude: hit.lng, 'GEO PRECISION': hit.precision } };
    }
    geo.none++;
    return { ...r, fields: f };
  });

  return {
    records,
    columns,
    report: { ...report, read: raw.length, shaped: records.length, fields, requests: requestCounter.count - before, geo },
  };
}

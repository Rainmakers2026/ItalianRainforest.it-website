/**
 * P0 public data rules (CLAUDE.md "Public data rules"). These tests read the real
 * master export (data/source/irf-database.csv, with its public view overlaid when present)
 * shaped by the importer's rules (tests/support/csv-master.ts), and the published snapshot
 * (data/snapshot/irf-records.json, written from the live view by `npm run data:sync`), so
 * they keep guarding the site after every database update:
 *   - no record with MAIN TYPE = STARTUP is public (exact match, spaces/case normalised);
 *   - VENTURE BUILDER/STARTUP STUDIO and every other enabler type stays public;
 *   - reserved fields (REFERENCE, INFORMATION SOURCE, SECONDARY TYPE, PHONE, EMAIL) never
 *     reach the snapshot, the public player, the API payload or the downloads;
 *   - one MAIN TYPE per player, counted once; per-type counts add up to the total.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
// @ts-expect-error plain ESM helper shared with the importer
import { overlayPublicView, VIEW_FILE } from '../scripts/lib/public-view.mjs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { dedupe, isStartup, normalizeRecord, RESERVED_FIELDS, type Lookups, type RawRecord } from '@/lib/data/normalize';
import { PublicPlayerSchema, type PublicPlayer } from '@/lib/data/schema';
import { computeStats } from '@/lib/data/stats';
import { CATEGORY_FAMILIES, categoryFromSource } from '@/lib/data/taxonomy';
import { exportTable, RESERVED_EXPORT_COLUMNS, toCsv } from '@/lib/export';
import { toXlsx } from '@/lib/xlsx';
import { inflateRawSync } from 'node:zlib';
import { applyFilters, DEFAULT_FILTERS } from '@/lib/filters';
import { csvPublicSnapshot } from './support/csv-master';

/** One file of a zip (the XLSX container). */
function unzipEntry(zip: Buffer, name: string): string {
  let i = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = zip.readUInt16LE(i + 10);
  let p = zip.readUInt32LE(i + 16);
  for (let n = 0; n < count; n++) {
    const nameLen = zip.readUInt16LE(p + 28);
    const extra = zip.readUInt16LE(p + 30) + zip.readUInt16LE(p + 32);
    const entry = zip.toString('utf8', p + 46, p + 46 + nameLen);
    if (entry === name) {
      const off = zip.readUInt32LE(p + 42);
      const size = zip.readUInt32LE(p + 20);
      i = off + 30 + zip.readUInt16LE(off + 26) + zip.readUInt16LE(off + 28);
      return inflateRawSync(zip.subarray(i, i + size)).toString('utf8');
    }
    p += 46 + nameLen + extra;
  }
  throw new Error(`${name} not in zip`);
}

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
const normName = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '');

// ---------- master export (first occurrence of each name, like the importer) ----------
const [headerRow, ...masterRows] = parseCsv(readFileSync('data/source/irf-database.csv', 'utf8').replace(/^﻿/, ''));
const header = headerRow!;
// The source rows exactly as the importer reads them: the public view of RAINMAKERS OS overlaid
// on the master export (scripts/lib/public-view.mjs), in the master layout.
const rows: string[][] = existsSync(VIEW_FILE)
  ? overlayPublicView(header, masterRows, parseCsv(readFileSync(VIEW_FILE, 'utf8').replace(/^﻿/, '')), normName).rows
  : masterRows;
const col = (n: string) => header!.findIndex((h) => h.trim().toUpperCase() === n);
const typeCol = col('MAIN TYPE') >= 0 ? col('MAIN TYPE') : col('PLAYER TYPE');
const statusCol = col('STATUS');
const master = new Map<string, { name: string; mainType: string; inactive: boolean; row: string[] }>();
for (const r of rows) {
  const name = (r[0] ?? '').trim();
  if (!name || /^nome( azienda)?$/i.test(name) || master.has(normName(name))) continue;
  master.set(normName(name), { name, mainType: (r[typeCol] ?? '').split(';')[0]!, inactive: /^\s*INACTIVE\b/i.test(r[statusCol] ?? ''), row: r });
}
const startupKeys = [...master].filter(([, m]) => isStartup(m.mainType)).map(([k]) => k);
// Publishable enablers: not a startup and not marked INACTIVE.
const enablerKeys = [...master].filter(([, m]) => !isStartup(m.mainType) && !m.inactive).map(([k]) => k);

// ---------- public dataset of the master fixture (importer rules, same path as the data provider) ----------
const snapshot = csvPublicSnapshot();
// The published snapshot (live view, `npm run data:sync`): guarded by the same rules.
const published = JSON.parse(readFileSync('data/snapshot/irf-records.json', 'utf8')) as { exportDate: string; records: RawRecord[] };
const lookups: Lookups = {
  logos: { ...JSON.parse(readFileSync('data/snapshot/logos-scraped.json', 'utf8')).logos, ...JSON.parse(readFileSync('data/snapshot/logos.json', 'utf8')).logos },
  geo: JSON.parse(readFileSync('data/snapshot/geocode-cache.json', 'utf8')),
};
const { players } = dedupe(snapshot.records.map((r) => normalizeRecord(r, lookups)).filter((p): p is PublicPlayer => !!p));
const publicKeys = new Set(players.map((p) => normName(p.name)));
const stats = computeStats({ players, updatedAt: snapshot.exportDate, source: 'snapshot', hasDemoGeo: false, warnings: [] });

describe('startup exclusion (MAIN TYPE = STARTUP, exact match)', () => {
  it('the master export still holds the startups (nothing is deleted at the source)', () => {
    expect(startupKeys.length).toBeGreaterThan(0);
  });

  it('no startup is in the public dataset', () => {
    for (const k of startupKeys) expect(publicKeys.has(k), master.get(k)!.name).toBe(false);
    for (const s of [snapshot, published]) expect(s.records.some((r) => isStartup(String(r.fields['MAIN TYPE (EXPORT)'] ?? r.fields['MAIN TYPE'] ?? '')))).toBe(false);
  });

  it('every enabler of the master is public, once', () => {
    for (const k of enablerKeys) expect(publicKeys.has(k), master.get(k)!.name).toBe(true);
    expect(players).toHaveLength(enablerKeys.length);
    expect(publicKeys.size).toBe(players.length);
  });

  it('keeps VENTURE BUILDER/STARTUP STUDIO and every other type containing "STARTUP"', () => {
    const ventureBuilders = enablerKeys.filter((k) => /STARTUP/i.test(master.get(k)!.mainType));
    expect(ventureBuilders.length).toBeGreaterThan(0);
    for (const k of ventureBuilders) expect(publicKeys.has(k)).toBe(true);
  });

  it('matches exactly, after normalising spaces and case', () => {
    for (const v of ['STARTUP', 'startup', '  Startup ']) expect(isStartup(v)).toBe(true);
    for (const v of ['VENTURE BUILDER/STARTUP STUDIO', 'VENTURE BUILDER / STARTUP STUDIO', 'STARTUP STUDIO', 'BANCHE PER STARTUP', 'INCUBATOR/ACCELERATOR', 'VC', 'CVC', '', null])
      expect(isStartup(v)).toBe(false);
    const base = { 'COMPANY NAME': 'Test Studio', REGION: 'Lazio' };
    expect(normalizeRecord({ id: 'a', fields: { ...base, 'MAIN TYPE': ' startup ' } })).toBeNull();
    expect(normalizeRecord({ id: 'b', fields: { ...base, 'MAIN TYPE': 'VENTURE BUILDER/STARTUP STUDIO' } })?.categories).toEqual(['venture-builder']);
    expect(normalizeRecord({ id: 'c', fields: { ...base, 'MAIN TYPE': 'INCUBATOR / ACCELERATOR' } })?.categories).toEqual(['incubator']);
  });

  it('never excludes an enabler because of SECONDARY TYPE or its description', () => {
    const p = normalizeRecord({
      id: 'd',
      fields: { 'COMPANY NAME': 'Acme VC', 'MAIN TYPE': 'VC', 'SECONDARY TYPE': 'STARTUP', 'SHORT DESCRIPTION': 'Invests in startup companies.' },
    });
    expect(p?.categories).toEqual(['vc']);
  });
});

describe('reserved fields never reach the browser', () => {
  // Reserved values come from the ORIGINAL master rows (the overlay leaves them empty) and from
  // the EMAIL column of the public view: none of them may reach the payload or the files.
  const original = new Map<string, string[]>();
  for (const r of masterRows) {
    const k = normName((r[0] ?? '').trim());
    if (k && !original.has(k)) original.set(k, r);
  }
  const reservedValues = new Set<string>();
  const addValue = (raw: string | undefined) => {
    const v = (raw ?? '').trim();
    // Long enough to be meaningful; short values like "VC" also appear in public text.
    // Skip public URLs (INFORMATION SOURCE often repeats the website) and single words.
    if (v.length >= 8 && /[\s@\d]/.test(v) && !/^https?:\/\/\S+$/i.test(v)) reservedValues.add(v.toUpperCase());
  };
  for (const k of enablerKeys) {
    const row = original.get(k);
    if (row) for (const f of RESERVED_FIELDS) if (col(f) >= 0) addValue(row[col(f)]);
  }
  if (existsSync(VIEW_FILE)) {
    const [vh, ...vr] = parseCsv(readFileSync(VIEW_FILE, 'utf8').replace(/^﻿/, ''));
    const email = vh!.findIndex((h) => h.trim().toUpperCase() === 'EMAIL');
    const enablers = new Set(enablerKeys);
    for (const r of vr) if (enablers.has(normName((r[0] ?? '').trim()))) addValue(r[email]);
  }
  const secondaryOnly = new Set<string>();
  for (const k of enablerKeys) secondaryOnly.add((original.get(k)?.[col('SECONDARY TYPE')] ?? '').trim().toUpperCase());

  it('the snapshot (fixture and published) only holds allowlisted fields', () => {
    const allowed = new Set(['COMPANY NAME', 'WEBSITE', 'SHORT DESCRIPTION', 'MAIN TYPE', 'MAIN TYPE (EXPORT)', 'ADDRESS', 'ADDRESS CHECK', 'REGION', 'COUNTRY', 'PROVINCE', 'CITY', 'INDUSTRY', 'STATUS', 'SECONDARY TYPE', 'LOGO FLAG', 'LOGO', 'Latitude', 'Longitude', 'GEO PRECISION']);
    const both = [...snapshot.records, ...published.records];
    for (const r of both) for (const k of Object.keys(r.fields)) expect(allowed.has(k), k).toBe(true);
    // SECONDARY TYPE (profile only, owner decision 2026-12-04): official public types only, never STARTUP(S).
    for (const r of both) {
      for (const v of (r.fields['SECONDARY TYPE'] as string[] | undefined) ?? []) {
        expect(categoryFromSource(v), v).not.toBeNull();
        expect(v).not.toMatch(/^STARTUPS?$/i);
      }
    }
  });

  it('published snapshot: no email address or phone number in any value (not even inside a description)', () => {
    const values = published.records.flatMap((r) => Object.entries(r.fields).filter(([k]) => k !== 'LOGO').flatMap(([, v]) => (Array.isArray(v) ? v : [v])).filter((v): v is string => typeof v === 'string'));
    expect(values.filter((v) => /[\w.+-]+@[\w-]+\.[a-z]{2,}/i.test(v) && !/^https?:\/\//i.test(v))).toEqual([]);
    expect(values.filter((v) => /(?:\+|00)39[\s./-]?\d{2,4}[\s./-]?\d{3,4}/.test(v))).toEqual([]);
  });

  it('public players carry only schema fields', () => {
    const keys = Object.keys(PublicPlayerSchema.shape).sort();
    for (const p of players) expect(Object.keys(p).sort()).toEqual(keys);
  });

  it('no phone, reference, email, information source or secondary type value in the public payload or the downloads', () => {
    const payload = JSON.stringify({ players }).toUpperCase();
    const table = exportTable(players, header);
    const sheet = unzipEntry(toXlsx(header, table), 'xl/worksheets/sheet1.xml').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"');
    const download = toCsv(header, table).toUpperCase() + sheet.toUpperCase();
    expect(reservedValues.size).toBeGreaterThan(100);
    const leaks = [...reservedValues].filter((v) => !secondaryOnly.has(v) && (payload.includes(v) || download.includes(v)));
    expect(leaks).toEqual([]);
    for (const k of RESERVED_FIELDS) expect(payload).not.toContain(`"${k}"`);
    // SECONDARY TYPE reaches the browser only as taxonomy keys (`secondaryCategories`), never by name.
    expect(payload).not.toContain('SECONDARY TYPE');
    for (const p of players) for (const k of p.secondaryCategories) expect(['unclassified', 'abroad', 'other', p.categories[0]]).not.toContain(k);
    // Reserved columns are in the files as headers only: every cell is empty.
    for (const c of RESERVED_EXPORT_COLUMNS) {
      const i = header.findIndex((h) => h.trim().toUpperCase() === c);
      expect(i, c).toBeGreaterThanOrEqual(0);
      expect(table.every((r) => r[i] === '')).toBe(true);
    }
  });

  it('a raw record with reserved fields is sanitised', () => {
    const p = normalizeRecord({
      id: 'recX',
      fields: { 'COMPANY NAME': 'Acme', 'MAIN TYPE': 'VC', REFERENCE: 'Mario Rossi', PHONE: '+39 333 1234567', EMAIL: 'mario@acme.it', 'INFORMATION SOURCE': 'Chelonia note', 'SECONDARY TYPE': 'CVC' },
    })!;
    const json = JSON.stringify(p);
    for (const v of ['Mario Rossi', '1234567', 'mario@acme.it', 'Chelonia', 'recX', 'SECONDARY']) expect(json).not.toContain(v);
    expect(p.secondaryCategories).toEqual(['cvc']); // profile tag only (owner decision 2026-12-04)
  });

  it('no public static file (public/) contains reserved columns', () => {
    const walk = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(path.join(d, f)).isDirectory() ? walk(path.join(d, f)) : [path.join(d, f)]));
    for (const f of walk('public').filter((f) => /\.(json|csv|txt|js|html)$/i.test(f))) {
      const t = readFileSync(f, 'utf8');
      expect(t, f).not.toMatch(/SECONDARY TYPE|INFORMATION SOURCE|"REFERENCE"|"PHONE"/);
    }
  });
});

describe('MAIN TYPE is the only public classification', () => {
  it('no inactive organisation is public', () => {
    expect(players.some((p) => p.status === 'inactive')).toBe(false);
  });

  it('every player has exactly one type', () => {
    for (const p of players) expect(p.categories).toHaveLength(1);
    expect(players.some((p) => p.categories[0] === 'unclassified')).toBe(false);
  });

  it('counts add up: per-type and per-family totals equal the number of enablers', () => {
    const sum = stats.categoryCounts.reduce((a, c) => a + c.count, 0);
    expect(sum).toBe(stats.total);
    const fam = CATEGORY_FAMILIES.reduce((a, f) => a + stats.familyCounts[f.key], 0);
    const other = stats.categoryCounts.filter((c) => c.key === 'other' || c.key === 'unclassified' || c.key === 'abroad').reduce((a, c) => a + c.count, 0);
    expect(fam + other).toBe(stats.total);
  });

  it('region and type filters combine on the same perimeter', () => {
    const both = applyFilters(players, { ...DEFAULT_FILTERS, categories: ['vc'], region: 'lombardia' });
    expect(both.length).toBeGreaterThan(0);
    expect(both.every((p) => p.categories[0] === 'vc' && p.location?.region === 'lombardia')).toBe(true);
  });

  it('downloads keep the master structure: same names, number and order of columns', () => {
    const csv = toCsv(header, exportTable(players, header));
    const first = parseCsv(csv.replace(/^\uFEFF/, ''))[0]!;
    expect(first).toEqual(header);
    expect(header).toContain('MAIN TYPE'); // not renamed PLAYER TYPE in the file
  });

  it('downloads use one MAIN TYPE per row, as written in the master', () => {
    const i = header.indexOf('MAIN TYPE');
    const masterTypes = new Set(rows.map((r) => (r[i] ?? '').split(';')[0]!.trim().toUpperCase()));
    for (const r of exportTable(players, header)) {
      expect(r[i]).not.toContain(';');
      expect(masterTypes.has(r[i]!)).toBe(true);
    }
  });
});

import { REGIONS } from '@/lib/geo/territories';
import type { PublicPlayer } from '@/lib/data/schema';
import { applyFilters, parseFilters } from '@/lib/filters';

/**
 * Downloadable files (CLAUDE.md "Downloads", PRD § "Public database download").
 *
 * Definitive layout (owner decision, EXPORT_COLUMNS=public): the files contain ONLY the
 * approved public columns of the Rainmakers OS master, with their original names and in
 * the master's relative order (read from the import / Airtable, `getExportColumns()`).
 * MAIN TYPE keeps its master name even though the interface says PLAYER TYPE.
 *
 * Private columns (REFERENCE, INFORMATION SOURCE, SECONDARY TYPE, PHONE, EMAIL, LOGO) and
 * every column not in the allowlist below — including future ones — are removed from the
 * structure: no header, no empty or hidden column, no metadata. A column becomes public
 * only through an explicit, approved change to PUBLIC_VALUES (frozen by the tests).
 */

/**
 * The documented structure of the master (Airtable RAINMAKERS OS, 2026-12-04; fallback when the
 * schema metadata is missing). Names only; the files keep only the approved public columns.
 */
export const MASTER_COLUMNS = [
  'COMPANY NAME',
  'WEBSITE',
  'REFERENCE SURNAME',
  'REFERENCE NAME',
  'SHORT DESCRIPTION',
  'INFORMATION SOURCE',
  'MAIN TYPE',
  'SECONDARY TYPE',
  'ADDRESS',
  'REGION',
  'CITY',
  'EMAIL',
  'PHONE',
  'INDUSTRY',
  'STATUS',
  'GOOGLE MAPS LINK',
  'LOGO',
  'Pasted field 1',
] as const;

/** Private master columns: never in the files (nor anywhere public). Everything outside PUBLIC_VALUES is private too. */
export const RESERVED_EXPORT_COLUMNS = ['REFERENCE', 'INFORMATION SOURCE', 'SECONDARY TYPE', 'PHONE', 'EMAIL'] as const;

/** Public Google Maps link of a player: its coordinates, or a search on name + place. */
export function googleMapsLink(name: string, loc: { lat: number | null; lng: number | null; city: string | null; address: string | null } | null): string {
  const q = loc?.lat != null && loc.lng != null ? `${loc.lat},${loc.lng}` : [name, loc?.address ?? loc?.city, 'Italia'].filter(Boolean).join(', ');
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
}

const REGION_NAME = new Map(REGIONS.map((r) => [r.slug, r.it.toUpperCase()]));
/** Master STATUS vocabulary: ACTIVE, or empty when not verified (INACTIVE is never public). */
const STATUS_VALUE = { active: 'ACTIVE', unverified: '', inactive: 'INACTIVE' } as const;

/**
 * The allowlist: master column (normalised name) → public value. Same meaning as in the
 * master. Private by default: a column is published only when it is listed here, by an
 * explicit, approved code change (guarded by tests/public-rules.test.ts). New master
 * columns are never added automatically: they are left out of the files.
 */
const PUBLIC_VALUES: Record<string, (p: PublicPlayer) => string> = {
  'COMPANY NAME': (p) => p.name,
  WEBSITE: (p) => p.website ?? '',
  'SHORT DESCRIPTION': (p) => p.description ?? '',
  'MAIN TYPE': (p) => p.mainType ?? '',
  'PLAYER TYPE': (p) => p.mainType ?? '', // older exports: same column, older name
  ADDRESS: (p) => (p.location?.source === 'data' ? p.location.address : null) ?? '',
  // Abroad players: the country written in the master's REGION, in its style (e.g. FRANCE).
  REGION: (p) => (p.location?.region && REGION_NAME.get(p.location.region)) ?? (p.location?.country && p.location.country !== 'Italy' ? p.location.country.toUpperCase() : null) ?? '',
  CITY: (p) => p.location?.city ?? '',
  INDUSTRY: (p) => p.industries.join('; '),
  STATUS: (p) => STATUS_VALUE[p.status],
  'GOOGLE MAPS LINK': (p) => {
    if (!p.location) return '';
    const loc = p.location.source === 'data' ? p.location : { ...p.location, lat: null, lng: null };
    return googleMapsLink(p.name, loc);
  },
  // LOGO is a private column of the master (owner decision, live source "IRF Public"): left
  // out of the files — like REFERENCE, INFORMATION SOURCE, SECONDARY TYPE, PHONE, EMAIL.
};

const norm = (c: string) => c.replace(/\s+/g, ' ').trim().toUpperCase();
const RESERVED = new Set<string>(RESERVED_EXPORT_COLUMNS);

/** Master columns approved for publication (read-only view of the allowlist). */
export const PUBLIC_EXPORT_COLUMNS: readonly string[] = Object.freeze(Object.keys(PUBLIC_VALUES));

/** Value getter of a master column, or null when the cell must stay empty. */
export function columnValue(column: string): ((p: PublicPlayer) => string) | null {
  const c = norm(column);
  if (RESERVED.has(c)) return null;
  return PUBLIC_VALUES[c] ?? null;
}

/**
 * Authorised schema metadata = column names only. Rejects anything that is not a non-empty
 * list of unique, non-empty names containing the identity and classification columns.
 */
export function validateExportSchema(columns: unknown): string[] {
  if (!Array.isArray(columns) || !columns.length) throw new Error('schema: no columns');
  const names = columns.map((c) => (typeof c === 'string' ? c.trim() : ''));
  if (names.some((n) => !n)) throw new Error('schema: empty column name');
  if (new Set(names.map(norm)).size !== names.length) throw new Error('schema: duplicate column');
  if (!names.some((n) => norm(n) === 'COMPANY NAME')) throw new Error('schema: COMPANY NAME missing');
  if (!names.some((n) => norm(n) === 'MAIN TYPE' || norm(n) === 'PLAYER TYPE')) throw new Error('schema: MAIN TYPE missing');
  return names;
}

/** One row per player, one cell per column, in the given order (private columns would be empty). */
export function exportTable(players: PublicPlayer[], columns: readonly string[] = MASTER_COLUMNS): string[][] {
  const getters = columns.map(columnValue);
  return players.map((p) => getters.map((g) => (g ? g(p) : '')));
}

/** The download modes (CLAUDE.md "Downloads"): the whole public dataset, or the active filters + search. */
export type ExportScope = 'all' | 'filtered';

export const parseExportScope = (sp: URLSearchParams): ExportScope => (sp.get('scope') === 'all' ? 'all' : 'filtered');

/**
 * The players a download contains. Input is always the public dataset (getDataset(): STARTUP and
 * the other non-publishable rows are already out). "all" ignores every filter param; "filtered"
 * applies exactly the same applyFilters() as map and database (every public filter, present and
 * future, plus the text search), with no pagination. Count = results on screen.
 */
export function selectForExport(players: PublicPlayer[], sp: URLSearchParams): { scope: ExportScope; list: PublicPlayer[] } {
  const scope = parseExportScope(sp);
  return { scope, list: scope === 'all' ? players : applyFilters(players, parseFilters(sp)) };
}

export type ExportFile = { scope: ExportScope; columns: string[]; rows: string[][] };

/**
 * Steps 7–11 of the export pipeline (CLAUDE.md "Export pipeline"), on the public dataset
 * only: user filters → master column order → approved public columns only → public
 * values → validation. Private values are never fetched: the only inputs are the public
 * players and the schema metadata (column names). Throws instead of producing a file that
 * breaks the rules.
 */
export function buildExport(players: PublicPlayer[], schema: readonly string[], sp: URLSearchParams): ExportFile {
  const columns = validateExportSchema(schema).filter((c) => columnValue(c));
  if (!columns.length) throw new Error('export: no public column');
  const { scope, list } = selectForExport(players, sp);
  const rows = exportTable(list, columns);
  // Validation of the file content before it is generated.
  if (rows.length !== list.length) throw new Error('export: row count differs from the selection');
  if (columns.some((c) => !columnValue(c))) throw new Error('export: private column in the file');
  for (const r of rows) if (r.length !== columns.length) throw new Error('export: row width differs from the schema');
  return { scope, columns, rows };
}

/**
 * CSV / formula injection: a cell a spreadsheet could evaluate — starting with = + - @
 * (also their full-width forms), possibly after spaces, or with a tab / CR / LF — gets a
 * leading apostrophe, so Excel, Google Sheets and LibreOffice show it as plain text.
 */
const FORMULA_START = /^[\s\u00A0]*[=+\-@\uFF1D\uFF0B\uFF0D\uFF20]|^[\t\r\n]/;
export const neutralizeFormula = (v: string) => (FORMULA_START.test(v) ? `'${v}` : v);

const csvCell = (v: string) => {
  const s = neutralizeFormula(v);
  return /[",\n\r;]|^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** The table without any column outside the public allowlist (defensive filter, also used by the map PDF list). */
export function publicColumnsOnly(columns: readonly string[], rows: string[][]): { columns: string[]; rows: string[][] } {
  const keep = columns.map((c, i) => (columnValue(c) ? i : -1)).filter((i) => i >= 0);
  return { columns: keep.map((i) => columns[i]!), rows: rows.map((r) => keep.map((i) => r[i] ?? '')) };
}

/** CSV UTF-8 (BOM, CRLF): the public header row, then the rows. An empty result still has the header. */
export function toCsv(columns: readonly string[], rows: string[][]): string {
  const lines = [columns.map(csvCell).join(','), ...rows.map((r) => r.map(csvCell).join(','))];
  return `﻿${lines.join('\r\n')}\r\n`;
}

/** Download formats (CLAUDE.md "Downloads" 7): CSV UTF-8 and Excel. */
export const EXPORT_FORMATS = ['csv', 'xlsx'] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

/** Generation date (Europe/Rome) as YYYY-MM-DD. */
export function generationDate(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** Italian_Rainforest_Database_YYYY-MM-DD.ext / Italian_Rainforest_Database_Filtered_YYYY-MM-DD.ext */
export function exportFilename(scope: ExportScope, format: ExportFormat, now: Date = new Date()): string {
  return `Italian_Rainforest_Database_${scope === 'filtered' ? 'Filtered_' : ''}${generationDate(now)}.${format}`;
}

// Public view of RAINMAKERS OS ("DB - IRF vista pubblica (MapMe_DB)", copied as-is to
// data/source/irf-public-view.csv) overlaid on the master export (data/source/irf-database.csv).
// Shared by scripts/import-irf-csv.mjs and the tests, so both read the sources the same way.
//
// - The view is the latest list of players and of their public fields: COMPANY NAME, WEBSITE,
//   SHORT DESCRIPTION, MAIN TYPE, ADDRESS, REGION, CITY. Its EMAIL and GOOGLE MAPS LINK columns
//   are never read.
// - The master keeps the structure (its 16 columns stay the download schema) and the columns
//   the view does not have: INDUSTRY, STATUS, LOGO, matched by normalised company name.
//   SECONDARY TYPE (player profile only, owner decision 2026-12-04) is carried over too.
//   Reserved columns (REFERENCE, INFORMATION SOURCE, EMAIL, PHONE) are never read: the rows
//   built here leave them empty.
// - Startups: the view writes them in the layout of the startup sheet (NAME, WEBSITE, STARTUP,
//   REGION, …), so their MAIN TYPE sits one column early, in SHORT DESCRIPTION. Recognised by
//   that structure (the cell is exactly "STARTUP" and the last column is empty). The same
//   startups also appear on a second row typed "VENTURE BUILDER / STARTUP STUDIO": a company
//   with a STARTUP row in the view, or MAIN TYPE = STARTUP in the master, is a startup and is
//   never published. Nothing is changed in either source file.

export const VIEW_FILE = 'data/source/irf-public-view.csv';

const up = (s) => (s ?? '').replace(/\s+/g, ' ').trim().toUpperCase();
const isStartupType = (s) => up(s) === 'STARTUP';
const VIEW_COLUMNS = { name: 'COMPANY NAME', website: 'WEBSITE', description: 'SHORT DESCRIPTION', type: 'MAIN TYPE', address: 'ADDRESS', region: 'REGION', city: 'CITY' };
const MASTER_COLUMNS = { ...VIEW_COLUMNS, industry: 'INDUSTRY', status: 'STATUS', logo: 'LOGO' };

function indexes(header, wanted, file) {
  const h = header.map((x) => up(x));
  return Object.fromEntries(
    Object.entries(wanted).map(([k, name]) => {
      const i = h.indexOf(name);
      if (i < 0) throw new Error(`Column "${name}" not found in ${file}`);
      return [k, i];
    }),
  );
}

/**
 * @param {string[]} masterHeader  header of the master export
 * @param {string[][]} masterRows  master rows (no header)
 * @param {string[][]} view        the public view, header included
 * @param {(s: string) => string} normName
 * @returns {{ rows: string[][], report: Record<string, unknown> }} rows in the master layout
 */
export function overlayPublicView(masterHeader, masterRows, view, normName) {
  const [viewHeader, ...viewRows] = view.filter((r) => r.length > 1);
  const V = indexes(viewHeader, VIEW_COLUMNS, VIEW_FILE);
  const M = indexes(masterHeader, MASTER_COLUMNS, 'the master export');
  const secondaryCol = masterHeader.map((x) => up(x)).indexOf('SECONDARY TYPE');
  const last = viewHeader.length - 1;
  const shifted = (r) => isStartupType(r[V.description]) && !(r[last] ?? '').trim();

  const master = new Map();
  const startups = new Map(); // key → where the STARTUP type was found
  for (const r of masterRows) {
    const name = (r[M.name] ?? '').trim();
    if (!name) continue;
    const key = normName(name);
    if (isStartupType((r[M.type] ?? '').split(';')[0])) startups.set(key, 'master');
    if (!master.has(key)) master.set(key, r);
  }
  let shiftedRows = 0;
  for (const r of viewRows) {
    const name = (r[V.name] ?? '').trim();
    if (!name) continue;
    if (shifted(r) || isStartupType(r[V.type])) {
      if (shifted(r)) shiftedRows++;
      startups.set(normName(name), startups.has(normName(name)) ? 'master+view' : 'view');
    }
  }

  const rows = [];
  const seen = new Set();
  const report = { viewRows: viewRows.length, shiftedStartupRows: shiftedRows, newPlayers: [], dropped: [], startupOnlyInMaster: [], startupDespiteEnablerRow: [] };
  for (const r of viewRows) {
    const name = (r[V.name] ?? '').trim();
    if (!name) continue;
    const key = normName(name);
    if (seen.has(key)) continue;
    seen.add(key);
    const row = new Array(masterHeader.length).fill('');
    row[M.name] = name;
    if (startups.has(key)) {
      // Only the name and the type: nothing else of a startup is read.
      row[M.type] = 'STARTUP';
      const enablerRow = viewRows.find((x) => normName((x[V.name] ?? '').trim()) === key && !shifted(x) && !isStartupType(x[V.type]));
      const m = master.get(key);
      if (enablerRow && m && !isStartupType((m[M.type] ?? '').split(';')[0])) report.startupDespiteEnablerRow.push(`${name} (master: ${up(m[M.type])}, view: STARTUP + ${up(enablerRow[V.type])})`);
      if (startups.get(key) === 'master') report.startupOnlyInMaster.push(name);
      rows.push(row);
      continue;
    }
    for (const k of Object.keys(VIEW_COLUMNS)) row[M[k]] = r[V[k]] ?? '';
    const m = master.get(key);
    if (m) {
      for (const k of ['industry', 'status', 'logo']) row[M[k]] = m[M[k]] ?? '';
      if (secondaryCol >= 0) row[secondaryCol] = m[secondaryCol] ?? '';
    }
    else report.newPlayers.push(name);
    rows.push(row);
  }
  for (const [key, m] of master) if (!seen.has(key) && !startups.has(key)) report.dropped.push((m[M.name] ?? '').trim());
  return { rows, report };
}

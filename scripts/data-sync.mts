/**
 * THE data synchronisation of the site: one pipeline for the extraordinary pre-launch sync
 * (2026-12-04) and for every monthly sync (1st of the month, 03:00 UTC — see
 * docs/data-sync.md). Source: Airtable base "RAINMAKERS_OS_PUSH DA SUPABASE"
 * (appvqTL4nbC6uzOQ6), table RAINMAKERS OS, view "IRF Public" — read-only GET, allowlisted
 * fields only, exactly the code path of the site (live-source.ts → shape-record.mjs →
 * normalize.ts → provider validation).
 *
 *   npm run data:sync                 dry run: validates the live view, prints the report, writes nothing
 *   npm run data:sync -- --write      1. data/snapshot/irf-records.json + export-schema.json from the
 *                                        validated live view (the site's fallback and reference);
 *                                     2. coordinates of new / changed players (scripts/geocode-irf.mjs,
 *                                        OpenStreetMap Nominatim, public organisation addresses only, cached);
 *                                     3. logos of players without one (scripts/scrape-logos.mjs, the
 *                                        players' own websites, never overriding curated logos);
 *                                     4. the snapshot again, with the new coordinates;
 *                                     5. the infographic PNG / PDF (scripts/build-infographic.mts);
 *                                     6. the monthly statistics perimeter of the current month;
 *                                     7. docs/data-sync-report.md (validation report, public data only).
 *   --no-geocode / --no-logos         skip step 2 / 3 (no external call except Airtable).
 *
 * A refused live read (assessLive: < 50 players, < 85 % of the reference, a type dropping to 0)
 * stops the sync before anything is written: the site keeps the last good dataset.
 * Never writes to Airtable, Supabase or Brevo; never reads a reserved field.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { airtableConfigFromEnv, requestCounter } from '../src/lib/data/airtable-readonly';
import { MONTHLY_FILE, romeMonth, snapshotOf } from '../src/lib/data/monthly';
import { buildPublicDataset } from '../src/lib/data/normalize';
import { loadLookups, readValidatedLive, LiveDatasetRejected, SnapshotProvider } from '../src/lib/data/provider';
import { computeStats } from '../src/lib/data/stats';
import { CATEGORIES, CATEGORY_FAMILIES } from '../src/lib/data/taxonomy';
// @ts-expect-error — plain JS helper shared with scripts/import-irf-csv.mjs
import { parkUnusedLogos } from './lib/logo-park.mjs';

if (existsSync('.env.local')) {
  for (const line of readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && process.env[m[1]!] === undefined) process.env[m[1]!] = m[2]!.replace(/^"(.*)"$/, '$1');
  }
}
const write = process.argv.includes('--write');
const geocode = write && !process.argv.includes('--no-geocode');
const logos = write && !process.argv.includes('--no-logos');
const root = process.cwd();
const SNAPSHOT = path.join(root, 'data/snapshot/irf-records.json');
const SCHEMA = path.join(root, 'data/snapshot/export-schema.json');
const REPORT = path.join(root, 'docs/data-sync-report.md');
// Same final gate as scripts/import-irf-csv.mjs: only these keys may be written to the snapshot.
const PUBLIC_FIELDS = new Set(['COMPANY NAME', 'WEBSITE', 'SHORT DESCRIPTION', 'MAIN TYPE', 'MAIN TYPE (EXPORT)', 'ADDRESS', 'ADDRESS CHECK', 'REGION', 'COUNTRY', 'PROVINCE', 'CITY', 'INDUSTRY', 'STATUS', 'SECONDARY TYPE', 'Latitude', 'Longitude', 'GEO PRECISION']);

const cfg = airtableConfigFromEnv();
if (!cfg) {
  console.error('Live source not configured (AIRTABLE_TOKEN / AIRTABLE_BASE_ID / AIRTABLE_TABLE / AIRTABLE_VIEW): nothing to sync.');
  process.exit(1);
}
const romeDate = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(new Date());
const run = (label: string, args: string[]) => {
  console.log(`\n== ${label}`);
  const r = spawnSync(process.execPath, args, { stdio: 'inherit', cwd: root, env: process.env });
  if (r.status !== 0) throw new Error(`${label} failed (exit ${r.status})`);
};

async function readLive() {
  try {
    return await readValidatedLive(cfg!);
  } catch (err) {
    if (err instanceof LiveDatasetRejected) {
      console.error(`Live view REFUSED (${err.problems.join(', ')}; ${err.players} players): nothing written, the site keeps the last good dataset.`);
      process.exit(2);
    }
    throw err;
  }
}

function writeSnapshot(live: Awaited<ReturnType<typeof readLive>>) {
  const records = live.records.map((r) => {
    const fields = Object.fromEntries(Object.entries(r.fields).filter(([k]) => PUBLIC_FIELDS.has(k)));
    return { id: r.id, fields };
  });
  const bad = records.flatMap((r) => Object.keys(r.fields).filter((k) => !PUBLIC_FIELDS.has(k)));
  if (bad.length) throw new Error(`non-public field in the snapshot: ${[...new Set(bad)].join(', ')}`);
  writeFileSync(SNAPSHOT, `${JSON.stringify({ source: 'airtable:IRF Public (RAINMAKERS OS)', importedAt: live.readAt, exportDate: romeDate(), records }, null, 1)}\n`);
  if (live.columns?.length) {
    writeFileSync(SCHEMA, `${JSON.stringify({ _about: 'Column names and order of the Rainmakers OS master (Airtable table, Metadata API), written by scripts/data-sync.mts. Names only: no values.', source: 'airtable', columns: live.columns }, null, 1)}\n`);
  }
  console.log(`Snapshot written: ${records.length} records.`);
}

// ---------- 1. validated live read ----------
const before = (await new SnapshotProvider().readRecords()).records.length;
let live = await readLive();
console.log(`Live view: ${live.report.read} records read, ${live.players.length} publishable (snapshot before: ${before} records).`);

if (write) {
  writeSnapshot(live);
  if (geocode) run('Coordinates (Nominatim, cached)', ['scripts/geocode-irf.mjs']);
  if (logos) run('Logos (players’ own websites)', ['scripts/scrape-logos.mjs']);
  if (geocode || logos) {
    live = await readLive(); // re-read: positions come from the refreshed caches
    writeSnapshot(live);
  }
  // Logo files: those of public players in public/logos/players, the others parked (same rule as the importer).
  const syncLookups = await loadLookups();
  const parked = await parkUnusedLogos(root, buildPublicDataset(live.records, syncLookups).players.map((p) => p.logo));
  console.log(`Logo files: ${parked.restored} restored, ${parked.unpublished} parked.`);
  run('Infographic', ['--import', './scripts/register-ts.mjs', 'scripts/build-infographic.mts']);
}

// ---------- validation report (public data only) ----------
const lookups = await loadLookups();
const players = buildPublicDataset(live.records, lookups).players;
const dataset = { players, updatedAt: live.readAt, source: 'airtable' as const, hasDemoGeo: false, warnings: [] };
const stats = computeStats(dataset);
const month = romeMonth();
if (write) {
  mkdirSync(path.dirname(MONTHLY_FILE), { recursive: true });
  writeFileSync(MONTHLY_FILE, `${JSON.stringify(snapshotOf(dataset, month), null, 2)}\n`);
}
const noCoords = players.filter((p) => p.location?.lat == null).map((p) => p.name);
const noLogo = players.filter((p) => !p.logo).map((p) => p.name);
const noDesc = players.filter((p) => !p.description).map((p) => p.name);
const noSite = players.filter((p) => !p.website).map((p) => p.name);
const noRegion = players.filter((p) => !p.location?.region).map((p) => p.name);
const sumTypes = stats.categoryCounts.reduce((s, c) => s + c.count, 0);
const list = (a: string[]) => (a.length ? a.map((n) => `- ${n}`).join('\n') : '—');
const r = live.report;
const report = `# Data sync report — ${romeDate()}

Generated by \`scripts/data-sync.mts\` (${write ? 'written' : 'dry run'}). Source: Airtable base
"RAINMAKERS_OS_PUSH DA SUPABASE", table RAINMAKERS OS, view "IRF Public" (read-only GET,
allowlisted fields: ${r.fields.join(', ')}). Public data only.

## Records

| Step | Count |
|---|---|
| Records read from the view | ${r.read} |
| Empty / header / credential-like rows dropped | ${r.empty} / ${r.header} / ${r.secretLike.length} |
| Duplicate names collapsed | ${r.duplicateRows.length} |
| MAIN TYPE STARTUP / STARTUPS excluded | ${r.startups.length} |
| STATUS INATTIVO / INACTIVE excluded | ${r.inactive.length} |
| **Published players** | **${players.length}** |
| Sum of the per-type counts | ${sumTypes} ${sumTypes === stats.total ? '(= total)' : '(MISMATCH)'} |
| Monthly statistics perimeter (${month}) | ${write ? `${players.length} ids frozen` : 'not written (dry run)'} |
| Airtable GET requests | ${requestCounter.count} |

## By family and player type

${CATEGORY_FAMILIES.map((f) => `- **${f.key}**: ${stats.familyCounts[f.key]}\n${f.categories.map((k) => `  - ${CATEGORIES.find((c) => c.key === k)!.label.en}: ${stats.categoryCounts.find((c) => c.key === k)?.count ?? 0}`).join('\n')}`).join('\n')}
- **outside the families**: TO VERIFY ${stats.categoryCounts.find((c) => c.key === 'unclassified')?.count ?? 0}, ABROAD ${stats.categoryCounts.find((c) => c.key === 'abroad')?.count ?? 0}

## Completeness

| Missing | Players |
|---|---|
| Coordinates | ${noCoords.length} |
| Region | ${noRegion.length} |
| Logo | ${noLogo.length} |
| Description | ${noDesc.length} |
| Website | ${noSite.length} |
| Address / REGION mismatch (address not used for the map) | ${r.addressMismatch.length} |

### Without coordinates (not on the map; listed in the database)
${list(noCoords)}

### Without logo (initials badge)
${list(noLogo)}

### Without description
${list(noDesc)}
`;
if (write) writeFileSync(REPORT, report);
console.log(`\nPublished players: ${players.length} · per-type sum ${sumTypes} · geolocated ${stats.geolocated} · with logo ${stats.withLogo}`);
console.log(`Missing — coordinates ${noCoords.length}, logo ${noLogo.length}, description ${noDesc.length}, website ${noSite.length}`);
console.log(write ? `Report: ${path.relative(root, REPORT)}` : 'Dry run: nothing written (use --write).');

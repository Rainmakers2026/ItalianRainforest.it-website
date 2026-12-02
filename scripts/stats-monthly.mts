/**
 * Freezes the monthly statistics for the current month (Europe/Rome):
 * writes data/stats/monthly-snapshot.json = the public player ids of the dataset served now
 * (live view "IRF Public" when configured and valid, otherwise the snapshot). Ids only:
 * pseudonymous hashes, no name, no field value.
 *
 *   npm run stats:monthly                 (proposal: prints the numbers, writes nothing)
 *   npm run stats:monthly -- --write      (writes the file; commit it to publish the month)
 *
 * The deployed site freezes the month automatically on its first read of the month (Next.js
 * data cache); the committed file, when present for the current month, takes precedence.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { getDatasetStatus } from '../src/lib/data/provider';
import { MONTHLY_FILE, romeMonth, snapshotOf } from '../src/lib/data/monthly';
import { computeStats } from '../src/lib/data/stats';
import { CATEGORY_FAMILIES } from '../src/lib/data/taxonomy';

if (existsSync('.env.local')) {
  for (const line of readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && process.env[m[1]!] === undefined) process.env[m[1]!] = m[2]!.replace(/^"(.*)"$/, '$1');
  }
}

const write = process.argv.includes('--write');
const month = romeMonth();
const { dataset } = await getDatasetStatus(true);
const snap = snapshotOf(dataset, month);
const stats = computeStats(dataset);

console.log(`Month ${month} (Europe/Rome) — source: ${dataset.source}${dataset.warnings.length ? ` (warnings: ${dataset.warnings.join(', ')})` : ''}`);
console.log(`Players: ${stats.total} · geolocated: ${stats.geolocated} · regions: ${stats.regions}`);
for (const f of CATEGORY_FAMILIES) console.log(`  ${f.key}: ${stats.familyCounts[f.key]}`);
for (const c of stats.categoryCounts) if (c.count) console.log(`  ${c.key}: ${c.count}`);

if (!write) {
  console.log('\nProposal only. Run with --write to freeze this month.');
} else {
  mkdirSync(path.dirname(MONTHLY_FILE), { recursive: true });
  writeFileSync(MONTHLY_FILE, `${JSON.stringify(snap, null, 2)}\n`);
  console.log(`\nWritten ${path.relative(process.cwd(), MONTHLY_FILE)} (${snap.ids.length} ids).`);
}

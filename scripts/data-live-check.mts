/**
 * Read-only check of the live source (Airtable view "IRF Public"), through exactly the code
 * path of the site: allowlist → second filter → shared shaping → public normaliser →
 * validation against the reference snapshot.
 *
 *   npm run data:live-check            (uses AIRTABLE_* from the environment / .env.local)
 *
 * Prints counts only: no field value, no record content, no credential. Never writes anything
 * to Airtable (GET requests only, guarded by scripts/check-airtable-readonly.mjs).
 */
import { readFileSync, existsSync } from 'node:fs';
import { airtableConfigFromEnv, requestCounter } from '../src/lib/data/airtable-readonly';
import { assessLive, loadLookups, MIN_RATIO, REVALIDATE_SECONDS, SnapshotProvider } from '../src/lib/data/provider';
import { readLiveRecords } from '../src/lib/data/live-source';
import { buildPublicDataset } from '../src/lib/data/normalize';
import { computeStats } from '../src/lib/data/stats';
import { CATEGORIES, CATEGORY_FAMILIES } from '../src/lib/data/taxonomy';
import { LIVE_PUBLIC_FIELDS } from '../src/lib/data/public-fields';

// .env.local, without printing anything from it (values are never echoed).
if (existsSync('.env.local')) {
  for (const line of readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && process.env[m[1]!] === undefined) process.env[m[1]!] = m[2]!.replace(/^"(.*)"$/, '$1');
  }
}
const cfg = airtableConfigFromEnv();
if (!cfg) {
  console.log('Live source not configured (AIRTABLE_TOKEN / AIRTABLE_BASE_ID / AIRTABLE_TABLE): the site uses the snapshot.');
  process.exit(0);
}
console.log(`Base ${cfg.baseId}, table ${cfg.table}, view ${cfg.view ?? '(none)'} — read-only GET`);

const { records, columns, report } = await readLiveRecords(cfg);
const lookups = await loadLookups();
const { players, duplicates } = buildPublicDataset(records, lookups);
const reference = buildPublicDataset((await new SnapshotProvider().readRecords()).records, lookups).players;
const problems = assessLive(players, reference);
const stats = computeStats({ players, updatedAt: new Date().toISOString(), source: 'airtable', hasDemoGeo: false, warnings: [] });

const nonAllowlisted = (columns ?? []).filter((c) => !(LIVE_PUBLIC_FIELDS as readonly string[]).includes(c));
console.log(`\nColumns of the table: ${columns?.length ?? 'unknown'}; requested (allowlist): ${report.fields.join(', ')}`);
console.log(`Never requested (private by default): ${nonAllowlisted.join(', ') || '—'}`);
console.log(`\nRecords read from the view: ${report.read}`);
console.log(`  empty rows: ${report.empty} · header rows: ${report.header} · credential-like rows: ${report.secretLike.length}${report.secretLike.length ? ` (record ids: ${report.secretLike.join(', ')})` : ''}`);
console.log(`  duplicates: ${report.duplicateRows.length} · STARTUP (exact) excluded: ${report.startups.length} · INACTIVE excluded: ${report.inactive.length}`);
console.log(`  junk descriptions removed: ${report.junkDescription.length} · address/REGION mismatches: ${report.addressMismatch.length} · without region: ${report.noRegion.length}`);
console.log(`Publishable players: ${players.length} (normaliser duplicates: ${duplicates.length}); reference snapshot: ${reference.length}`);
console.log(`Geolocated: ${stats.geolocated} (address ${report.geo.address}, city ${report.geo.city}, region ${report.geo.region}, none ${report.geo.none})`);
console.log(`\nBy family:`);
for (const f of CATEGORY_FAMILIES) console.log(`  ${f.key}: ${stats.familyCounts[f.key]}`);
console.log(`By player type (live / reference):`);
const refCount = (k: string) => reference.filter((p) => p.categories[0] === k).length;
for (const c of CATEGORIES) {
  const n = stats.categoryCounts.find((x) => x.key === c.key)?.count ?? 0;
  if (n || refCount(c.key)) console.log(`  ${c.key}: ${n} / ${refCount(c.key)}`);
}
console.log(`\nValidation (min ratio ${MIN_RATIO}): ${problems.length ? `REFUSED — ${problems.join(', ')} (the site keeps the last good dataset)` : 'OK — publishable'}`);
console.log(`Requests used: ${requestCounter.count} (refresh period ${REVALIDATE_SECONDS}s → ~${Math.round((86400 / REVALIDATE_SECONDS) * 30 * requestCounter.count)} requests/month for scheduled refreshes)`);

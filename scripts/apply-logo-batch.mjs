// Applies a folder of owner-approved player logos (one file per player, named after the
// COMPANY NAME, e.g. "2100-VENTURES.webp") as curated logos: they replace any earlier
// curated or scraped logo of the same player on the map, database, profiles and infographic.
//
//   node scripts/apply-logo-batch.mjs --dir "<folder>" --source "<label>" [--approved YYYY-MM-DD] [--write]
//
// Without --write: dry run (matches only). Matching: exact normName, then a looser key for
// file names that dropped accented letters / "&" or were truncated (unique match only).
// Files of non-public players (startups, inactive, unknown) are never published.
// Writes public/logos/players/<hash>.webp, data/snapshot/logos.json and a batch in
// data/snapshot/logo-provenance.json (supplied file names + sha256 only), then parks the
// logo files no public player uses. Rebuild the infographic afterwards
// (node --import ./scripts/register-ts.mjs scripts/build-infographic.mts).
import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normName } from '../src/lib/data/shape-record.mjs';
import { logoHash, processLogo } from './lib/logo-image.mjs';
import { parkUnusedLogos } from './lib/logo-park.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k) => {
  const i = process.argv.indexOf(k);
  return i > 0 ? process.argv[i + 1] : null;
};
const dir = arg('--dir');
const source = arg('--source');
const approvedOn = arg('--approved') ?? new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(new Date());
const write = process.argv.includes('--write');
if (!dir || !source) {
  console.error('Usage: node scripts/apply-logo-batch.mjs --dir "<folder>" --source "<label>" [--approved YYYY-MM-DD] [--write]');
  process.exit(1);
}

const json = async (f) => JSON.parse(await readFile(path.join(root, f), 'utf8'));
const records = (await json('data/snapshot/irf-records.json')).records;
const manifest = await json('data/snapshot/logos.json');
const scraped = (await json('data/snapshot/logos-scraped.json')).logos;
const provenance = await json('data/snapshot/logo-provenance.json');

const loose = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');
const exact = new Map();
for (const r of records) {
  const k = normName(r.fields['COMPANY NAME']);
  exact.set(k, exact.has(k) ? null : r); // null = ambiguous
}
function match(file) {
  const base = file.replace(/\.[^.]+$/, '');
  const e = exact.get(normName(base));
  if (e) return e;
  const k = loose(base);
  let m = records.filter((r) => loose(r.fields['COMPANY NAME']) === k);
  if (!m.length && k.length >= 60) m = records.filter((r) => loose(r.fields['COMPANY NAME']).startsWith(k));
  return m.length === 1 ? m[0] : null;
}

const files = (await readdir(dir)).filter((f) => /\.(webp|png|jpe?g|svg)$/i.test(f)).sort();
const outDir = path.join(root, 'public/logos/players');
const batch = {};
const unmatched = [];
const twice = [];
for (const file of files) {
  const rec = match(file);
  if (!rec) {
    unmatched.push(file);
    continue;
  }
  if (batch[rec.id]) {
    twice.push(`${file} (${rec.fields['COMPANY NAME']})`);
    continue;
  }
  const buf = await readFile(path.join(dir, file));
  const previous = manifest.logos[rec.id]?.src ?? scraped[rec.id]?.src ?? null;
  if (write) {
    const entry = await processLogo(buf, outDir, logoHash(buf));
    manifest.logos[rec.id] = entry;
  }
  batch[rec.id] = {
    name: rec.fields['COMPANY NAME'],
    file,
    sha256: createHash('sha256').update(buf).digest('hex'),
    ...(previous ? { replaced: previous } : {}),
  };
}

const ids = new Set(Object.keys(batch));
console.log(`${files.length} files · ${ids.size} public players matched · ${unmatched.length} not public / unmatched · ${twice.length} second file for the same player`);
if (unmatched.length) console.log(`Not published: ${unmatched.join(', ')}`);
if (twice.length) console.log(`Ignored (player already matched): ${twice.join(', ')}`);
console.log(`Public players without a file in this batch: ${records.filter((r) => !ids.has(r.id)).length} (they keep their current logo or initials)`);

if (write) {
  await writeFile(path.join(root, 'data/snapshot/logos.json'), JSON.stringify(manifest, null, 1));
  provenance.batches.push({ source, approvedOn, logos: batch });
  await writeFile(path.join(root, 'data/snapshot/logo-provenance.json'), JSON.stringify(provenance, null, 1));
  const shown = records.map((r) => manifest.logos[r.id] ?? scraped[r.id]);
  const parked = await parkUnusedLogos(root, shown);
  console.log(`Written. Logo files: ${parked.restored} restored, ${parked.unpublished} parked.`);
}

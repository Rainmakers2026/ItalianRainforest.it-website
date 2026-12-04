import overrides from '../../../data/source/player-type-overrides.json';
import { FIELDS, isStartup, mainTypeOf, type RawRecord } from './normalize';

/**
 * Italian Rainforest type rules (data/source/player-type-overrides.json) for the LIVE source
 * (Airtable RAINMAKERS OS, read-only): the same mapping scripts/import-irf-csv.mjs applies to
 * the snapshot, so switching source changes no category or number.
 *   "rename"  MAIN TYPE value of the master → value of the site taxonomy
 *   "byName"  single organisations refined into a sub-type (e.g. the Startup Weekend → EVENTI)
 * Never applied to MAIN TYPE = STARTUP(S) (excluded anyway), never more than one type. SECONDARY
 * TYPE never classifies (it is only mapped for the player profile, in shape-record.mjs). Only this JSON is bundled (static import) — never the master export.
 * The master value is kept in "MAIN TYPE (EXPORT)" (it is what the downloadable files show).
 */

/** Same as normName() in scripts/import-irf-csv.mjs. */
export const normName = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '');
const typeKey = (s: string) => s.replace(/\s+/g, ' ').trim().toUpperCase().replace(/\s*\/\s*/g, '/');

const rename = new Map(Object.entries((overrides as { rename: Record<string, string> }).rename).map(([k, v]) => [typeKey(k), v]));
/** Official PLAYER TYPEs: an exported value already in this set is never overridden by name. */
const official = new Set([...rename.values(), ...((overrides as { officialAliases?: string[] }).officialAliases ?? [])].map(typeKey));
const byName = new Map(
  Object.entries((overrides as { byName: Record<string, string | string[]> }).byName).map(([k, v]) => [normName(k), Array.isArray(v) ? v[0]! : v]),
);

export function applyTypeOverrides(records: RawRecord[]): RawRecord[] {
  return records.map((r) => {
    const exported = mainTypeOf(r.fields);
    if (isStartup(exported)) return r;
    const name = typeof r.fields[FIELDS.name] === 'string' ? (r.fields[FIELDS.name] as string) : '';
    const own = name && !(exported && official.has(typeKey(exported))) ? byName.get(normName(name)) : undefined;
    const next = own ?? (exported ? (rename.get(typeKey(exported)) ?? exported) : null);
    return { ...r, fields: { ...r.fields, [FIELDS.exportType]: exported, [FIELDS.types]: next } };
  });
}

import 'server-only';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { airtableConfigFromEnv, type AirtableConfig } from './airtable-readonly';
import { applyDemoGeo, isGeoDemoEnabled } from './demo-geo';
import { readLiveRecords, type LiveReport } from './live-source';
import { buildPublicDataset, type Lookups, type RawRecord } from './normalize';
import type { Dataset, PublicPlayer } from './schema';
import { MASTER_COLUMNS, validateExportSchema } from '@/lib/export';

/**
 * Frontend code never talks to a data source directly: it asks a DataProvider.
 * Both implementations are strictly read-only, server-side only.
 *
 *  - SnapshotProvider: data/snapshot/irf-records.json, generated from the database
 *    export by scripts/import-irf-csv.mjs (default, and fallback of the live source).
 *  - AirtableReadOnlyProvider: the view "IRF Public" of the Airtable table RAINMAKERS OS,
 *    enabled by AIRTABLE_TOKEN (dedicated read-only PAT) / AIRTABLE_BASE_ID / AIRTABLE_TABLE /
 *    AIRTABLE_VIEW. Allowlisted fields only (public-fields.ts), same shaping rules as the
 *    snapshot importer (shape-record.mjs), same normaliser: map, database, downloads, embeds
 *    and every number switch over with no code change.
 *
 * A live read is published only after validation against the reference dataset (the committed
 * snapshot): never empty, never a sudden drop, never a whole player type gone (e.g. a view
 * filter excluding VENTURE BUILDER / STARTUP STUDIO by mistake). A refused or failed read keeps
 * the last good dataset (the data cache keeps its previous entry; cold start → snapshot).
 */
export interface DataProvider {
  readonly name: Dataset['source'];
  /** `columns`: the source's column names (names only), when the source exposes them. */
  readRecords(): Promise<{ records: RawRecord[]; readAt: string; columns?: string[] | null }>;
}

const dataFile = (...p: string[]) => path.join(process.cwd(), 'data', ...p);

let schemaCache: string[] | null = null;
/**
 * Column names and order of the Rainmakers OS master — names only, never values. Used only
 * to shape the downloadable files, and follows the source automatically: the live
 * Airtable table (Metadata API) when available, otherwise the importer's
 * data/snapshot/export-schema.json. A new master column appears as an empty header until
 * its publication is approved (allowlist in src/lib/export.ts).
 */
export async function getExportColumns(): Promise<string[]> {
  const live = (await getCache()).columns;
  if (live) {
    try {
      return validateExportSchema(live);
    } catch (err) {
      console.error('[export] live schema unusable, using the snapshot schema:', (err as Error).message);
    }
  }
  if (schemaCache) return schemaCache;
  try {
    const { columns } = JSON.parse(await readFile(dataFile('snapshot', 'export-schema.json'), 'utf8')) as { columns: unknown };
    return (schemaCache = validateExportSchema(columns));
  } catch (err) {
    console.error('[export] schema metadata unusable, using the documented structure:', (err as Error).message);
  }
  return (schemaCache = [...MASTER_COLUMNS]);
}

export class SnapshotProvider implements DataProvider {
  readonly name = 'snapshot' as const;
  async readRecords() {
    const json = JSON.parse(await readFile(dataFile('snapshot', 'irf-records.json'), 'utf8')) as {
      exportDate?: string;
      importedAt: string;
      records: RawRecord[];
    };
    return { records: json.records, readAt: json.exportDate ?? json.importedAt };
  }
}

export class AirtableReadOnlyProvider implements DataProvider {
  readonly name = 'airtable' as const;
  private cfg: AirtableConfig;
  constructor(cfg: AirtableConfig) {
    this.cfg = cfg;
  }
  /** Raw live read (no validation, no cache). Allowlisted fields only. */
  async readRecords() {
    const { records, columns } = await readLiveRecords(this.cfg);
    return { records, readAt: new Date().toISOString(), columns };
  }
}

export function getProvider(): DataProvider {
  const cfg = airtableConfigFromEnv();
  return cfg ? new AirtableReadOnlyProvider(cfg) : new SnapshotProvider();
}

/** Logo files and geocoded positions prepared offline; used when the source lacks them. */
export async function loadLookups(): Promise<Lookups> {
  const read = async <T,>(file: string, pick: (j: never) => T, fallback: T): Promise<T> => {
    try {
      return pick(JSON.parse(await readFile(dataFile('snapshot', file), 'utf8')) as never);
    } catch {
      return fallback;
    }
  };
  return {
    // Logos scraped from the players' websites only fill the gaps of the curated set.
    logos: {
      ...(await read('logos-scraped.json', (j: { logos: Lookups['logos'] }) => j.logos, {})),
      ...(await read('logos.json', (j: { logos: Lookups['logos'] }) => j.logos, {})),
    },
    geo: await read('geocode-cache.json', (j: Lookups['geo']) => j, {}),
  };
}

const STALE_AFTER_DAYS = Number(process.env.DATA_STALE_AFTER_DAYS ?? 60);
/** Refresh period of the live dataset (6 hours unless configured, never below 5 minutes). */
export const REVALIDATE_SECONDS = Math.max(300, Number(process.env.DATA_REVALIDATE_SECONDS ?? 21600) || 21600);
/** In-process copy: short, the shared copy lives in the Next.js data cache. */
const MEMORY_TTL_MS = 5 * 60_000;
export const DATASET_TAG = 'irf-dataset';

/** A live read is refused when it has fewer than MIN_RATIO × the reference players. */
export const MIN_RATIO = Math.min(1, Math.max(0.5, Number(process.env.DATA_MIN_RATIO ?? 0.85) || 0.85));

/** Validation of a live read against the reference dataset: the list of problems (empty = OK). */
export function assessLive(live: PublicPlayer[], reference: PublicPlayer[]): string[] {
  const problems: string[] = [];
  if (live.length < 50) problems.push(`too-few:${live.length}`);
  if (reference.length && live.length < Math.floor(reference.length * MIN_RATIO)) problems.push(`drop:${live.length}/${reference.length}`);
  const count = (ps: PublicPlayer[]) =>
    ps.reduce<Record<string, number>>((acc, p) => {
      const k = p.categories[0]!;
      acc[k] = (acc[k] ?? 0) + 1;
      return acc;
    }, {});
  const ref = count(reference);
  const now = count(live);
  // TO VERIFY and ABROAD are not enabler types but holding buckets the owner empties by
  // reclassifying (2026-12-09: ABROAD players moved to their real type, the country to REGION).
  for (const [k, n] of Object.entries(ref)) if (k !== 'unclassified' && k !== 'abroad' && n >= 10 && !now[k]) problems.push(`type-missing:${k}`);
  return problems;
}

export type LiveResult = { records: RawRecord[]; columns: string[] | null; readAt: string; report: LiveReport };
export class LiveDatasetRejected extends Error {
  problems: string[];
  report: LiveReport;
  players: number;
  constructor(problems: string[], report: LiveReport, players: number) {
    super(`live dataset refused: ${problems.join(', ')}`);
    this.problems = problems;
    this.report = report;
    this.players = players;
  }
}

/** Reference dataset: the committed snapshot (validated import), always available. */
async function referencePlayers(lookups: Lookups): Promise<PublicPlayer[]> {
  const { records } = await new SnapshotProvider().readRecords();
  return buildPublicDataset(records, lookups).players;
}

/** Reads, shapes and validates the live view. Throws when refused: nothing invalid is ever cached. */
export async function readValidatedLive(cfg: AirtableConfig): Promise<LiveResult & { players: PublicPlayer[] }> {
  const { records, columns, report } = await readLiveRecords(cfg);
  const lookups = await loadLookups();
  const players = buildPublicDataset(records, lookups).players;
  // Unit tests with tiny fixtures may skip the comparison; never possible outside the test runner.
  const skip = process.env.NODE_ENV === 'test' && process.env.IRF_TEST_SKIP_LIVE_VALIDATION === '1';
  const problems = skip ? [] : assessLive(players, await referencePlayers(lookups));
  if (problems.length) throw new LiveDatasetRejected(problems, report, players.length);
  return { records, columns, readAt: new Date().toISOString(), report, players };
}

/**
 * Shared, persistent copy of the validated live read (Next.js data cache: across instances and
 * deployments; server-side only, allowlisted fields only). Refreshed every REVALIDATE_SECONDS;
 * a refresh that fails or is refused keeps the previous entry. Outside the Next.js runtime
 * (tests, scripts) the read is direct.
 */
async function cachedLive(cfg: AirtableConfig): Promise<LiveResult> {
  const read = async (): Promise<LiveResult> => {
    // Back-off also for background revalidations: after a failure or a refusal, no new Airtable
    // read from this process for one refresh period (the stale entry keeps being served).
    if (Date.now() < liveBlockedUntil) throw new Error('live read paused after a recent failure');
    try {
      const { records, columns, readAt, report } = await readValidatedLive(cfg);
      return { records, columns, readAt, report };
    } catch (err) {
      liveBlockedUntil = Date.now() + REVALIDATE_SECONDS * 1000;
      throw err;
    }
  };
  if (!process.env.NEXT_RUNTIME) return read();
  const { unstable_cache } = await import('next/cache');
  return unstable_cache(read, ['irf-live-v1', cfg.baseId, cfg.table, cfg.view ?? ''], { revalidate: REVALIDATE_SECONDS, tags: [DATASET_TAG] })();
}

type Cache = { at: number; dataset: Dataset; columns: string[] | null; live: LiveReport | null };
let cache: Cache | null = null;
let inflight: Promise<Cache> | null = null;
let liveBlockedUntil = 0;

async function load(): Promise<Cache> {
  const cfg = airtableConfigFromEnv();
  let raw: RawRecord[];
  let readAt: string;
  let columns: string[] | null = null;
  let source: Dataset['source'] = 'snapshot';
  let live: LiveReport | null = null;
  const warnings: string[] = [];
  if (cfg && Date.now() < liveBlockedUntil) {
    // A recent live read failed or was refused: no new attempt before one refresh period
    // (protects the Airtable API quota), the last good dataset stays.
    if (cache) return { ...cache, at: Date.now() };
    ({ records: raw, readAt } = await new SnapshotProvider().readRecords());
    warnings.push('live-paused');
  } else if (cfg) {
    try {
      ({ records: raw, readAt, columns, report: live } = await cachedLive(cfg));
      source = 'airtable';
      liveBlockedUntil = 0;
    } catch (err) {
      liveBlockedUntil = Date.now() + REVALIDATE_SECONDS * 1000;
      // Source unavailable or read refused: keep the last good copy of this process, otherwise
      // the committed snapshot. Never an empty or incomplete dataset.
      const refused = err instanceof LiveDatasetRejected;
      const reason = refused ? `live-refused:${err.problems.join('|')}` : 'source-unavailable';
      console.error(`[data] live source not used (${reason})${refused ? '' : `: ${(err as Error).message}`}`);
      if (cache?.dataset.source === 'airtable') return { ...cache, at: Date.now() };
      ({ records: raw, readAt } = await new SnapshotProvider().readRecords());
      warnings.push(reason);
    }
  } else {
    ({ records: raw, readAt } = await new SnapshotProvider().readRecords());
  }

  const lookups = await loadLookups();
  const { players: unique, duplicates } = buildPublicDataset(raw, lookups);
  if (duplicates.length) warnings.push(`duplicates:${duplicates.length}`);
  const players = isGeoDemoEnabled() ? applyDemoGeo(unique) : unique;

  const ageDays = (Date.now() - new Date(readAt).getTime()) / 86_400_000;
  if (ageDays > STALE_AFTER_DAYS) warnings.push(`stale:${Math.round(ageDays)}d`);

  return {
    at: Date.now(),
    columns,
    live,
    dataset: {
      players,
      updatedAt: readAt,
      source,
      hasDemoGeo: players.some((p) => p.location?.source === 'demo'),
      warnings,
    },
  };
}

async function getCache(force = false): Promise<Cache> {
  if (!force && cache && Date.now() - cache.at < MEMORY_TTL_MS) return cache;
  inflight ??= load()
    .then((c) => (cache = c))
    .finally(() => (inflight = null));
  return inflight;
}

export async function getDataset(): Promise<Dataset> {
  return (await getCache()).dataset;
}

/** Dataset + the last live read report (counts only). For the refresh endpoint and checks. */
export async function getDatasetStatus(force = false): Promise<{ dataset: Dataset; live: LiveReport | null }> {
  const c = await getCache(force);
  return { dataset: c.dataset, live: c.live };
}

/** Test hook: forget the in-process copy. */
export function resetDatasetCache() {
  cache = null;
  liveBlockedUntil = 0;
}

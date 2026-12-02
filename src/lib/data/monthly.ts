import 'server-only';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Dataset, PublicPlayer } from './schema';

/**
 * Monthly statistics (KPIs, player and family counts, ring chart, regions, infographic, FAQ
 * numbers). They are updated once a month, on the 1st (Europe/Rome), from the same public
 * dataset as map and database:
 *
 *  - the month's perimeter is the list of public player ids (pseudonymous, no other data)
 *    frozen at the first read of the month;
 *  - the published players = that list ∩ the current public dataset, so every number adds up,
 *    additions appear on the 1st of the next month and removals apply at once (a player taken
 *    out of the master never lingers in a statistic);
 *  - map, database, filters and their result counts always use the current dataset.
 *
 * Storage, first match wins:
 *  1. data/stats/monthly-snapshot.json for the current month (written by `npm run stats:monthly`,
 *     committed: permanent record, reviewed before publication);
 *  2. the Next.js data cache, one entry per month, never revalidated (automatic freeze, persists
 *     across instances and deployments);
 *  3. no frozen list (tests, scripts, cache unavailable): the current dataset.
 */

export type MonthlySnapshot = { month: string; frozenAt: string; source: Dataset['source']; ids: string[] };
export type PublishedPlayers = { players: PublicPlayer[]; month: string; frozenAt: string; frozen: boolean };

/** "2026-12": the current month in Europe/Rome. */
export function romeMonth(d: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit' }).formatToParts(d);
  return `${parts.find((p) => p.type === 'year')!.value}-${parts.find((p) => p.type === 'month')!.value}`;
}

export const MONTHLY_FILE = path.join(process.cwd(), 'data', 'stats', 'monthly-snapshot.json');
export const MONTHLY_TAG = 'irf-monthly-stats';

async function committed(month: string): Promise<MonthlySnapshot | null> {
  try {
    const s = JSON.parse(await readFile(MONTHLY_FILE, 'utf8')) as MonthlySnapshot;
    return s.month === month && Array.isArray(s.ids) ? s : null;
  } catch {
    return null;
  }
}

/** The ids to freeze for `month` from the dataset being served. */
export function snapshotOf(dataset: Dataset, month: string, now: Date = new Date()): MonthlySnapshot {
  return { month, frozenAt: now.toISOString(), source: dataset.source, ids: dataset.players.map((p) => p.id) };
}

export function applySnapshot(dataset: Dataset, s: MonthlySnapshot): PublishedPlayers {
  const ids = new Set(s.ids);
  return { players: dataset.players.filter((p) => ids.has(p.id)), month: s.month, frozenAt: s.frozenAt, frozen: true };
}

export async function getPublishedPlayers(dataset: Dataset, now: Date = new Date()): Promise<PublishedPlayers> {
  const month = romeMonth(now);
  const file = await committed(month);
  if (file) return applySnapshot(dataset, file);
  if (process.env.NEXT_RUNTIME) {
    try {
      const { unstable_cache } = await import('next/cache');
      const s = await unstable_cache(async () => snapshotOf(dataset, month, now), ['irf-monthly-v1', month], { revalidate: false, tags: [MONTHLY_TAG] })();
      return applySnapshot(dataset, s);
    } catch (err) {
      console.error('[stats] monthly snapshot unavailable, using the current dataset:', (err as Error).message);
    }
  }
  return { players: dataset.players, month, frozenAt: dataset.updatedAt, frozen: false };
}

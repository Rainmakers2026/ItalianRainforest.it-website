import { revalidatePath, revalidateTag } from 'next/cache';
import { timingSafeEqual } from 'node:crypto';
import { airtableConfigFromEnv } from '@/lib/data/airtable-readonly';
import { getPublishedPlayers } from '@/lib/data/monthly';
import { DATASET_TAG, getDatasetStatus, LiveDatasetRejected, readValidatedLive } from '@/lib/data/provider';

/**
 * Scheduled refresh of the public dataset (every 6 hours) — works without site visits.
 *
 * Called by a scheduler with `Authorization: Bearer <DATA_REFRESH_SECRET>` (or Vercel Cron's
 * CRON_SECRET). Disabled (503) when neither secret is set. It:
 *   1. reads and validates the Airtable view "IRF Public" (read-only, allowlisted fields);
 *   2. if valid, marks the cached dataset stale and warms it, then re-renders the pages;
 *      if refused or unavailable, changes nothing (the last good dataset stays);
 *   3. freezes the monthly statistics on the first call of each month (Europe/Rome).
 * The answer carries counts only: no record, no field value.
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function authorised(req: Request): boolean {
  const secrets = [process.env.DATA_REFRESH_SECRET, process.env.CRON_SECRET].filter((s): s is string => !!s && s.length >= 32);
  const got = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? '';
  return secrets.some((s) => s.length === got.length && timingSafeEqual(Buffer.from(s), Buffer.from(got)));
}

export async function GET(req: Request) {
  if (!process.env.DATA_REFRESH_SECRET && !process.env.CRON_SECRET) return Response.json({ ok: false, error: 'disabled' }, { status: 503 });
  if (!authorised(req)) return Response.json({ ok: false, error: 'unauthorized' }, { status: 401 });

  const cfg = airtableConfigFromEnv();
  let live: { ok: boolean; players?: number; problems?: string[]; error?: string } = { ok: false, error: 'not-configured' };
  if (cfg) {
    try {
      const r = await readValidatedLive(cfg);
      live = { ok: true, players: r.players.length };
      revalidateTag(DATASET_TAG, 'max');
    } catch (err) {
      live = err instanceof LiveDatasetRejected ? { ok: false, players: err.players, problems: err.problems } : { ok: false, error: 'source-unavailable' };
    }
  }
  const { dataset } = await getDatasetStatus(true);
  const published = await getPublishedPlayers(dataset);
  if (live.ok) revalidatePath('/[locale]', 'layout');
  return Response.json(
    {
      ok: true,
      live,
      served: { source: dataset.source, players: dataset.players.length, updatedAt: dataset.updatedAt, warnings: dataset.warnings },
      monthly: { month: published.month, frozen: published.frozen, frozenAt: published.frozenAt, players: published.players.length },
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}

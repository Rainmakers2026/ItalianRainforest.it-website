import 'server-only';
import { deploymentEnvironment } from './environment';
import { getSupabase } from './server';

/**
 * Lease lock of the CRM reconciliation (supabase/sql/12_reconcile_lock.sql). Supabase Cron
 * calls every 10 minutes and the endpoint can also be called by hand: two overlapping runs
 * must not process the same rows. A run takes the lease with a conditional update
 * (locked_until < now), or by inserting the row the first time; a concurrent run gets
 * nothing and stops before any Brevo / Airtable call. The lease expires by itself.
 *
 * One lease per environment (supabase/sql/15): the Preview and the Production reconciliations (shared
 * Supabase) never block each other, and each processes only its own rows. The legacy name 'irf-reconcile'
 * (one shared lease, before 15) is no longer taken by this code; its row is kept, never deleted.
 */
const lockName = () => `irf-reconcile-${deploymentEnvironment()}`;
const LEASE_MS = 5 * 60_000;

export type Lease = { release: () => Promise<void> } | null;

export async function acquireReconcileLock(): Promise<Lease> {
  const NAME = lockName();
  const db = getSupabase();
  const holder = crypto.randomUUID();
  const now = new Date();
  const values = { locked_until: new Date(now.getTime() + LEASE_MS).toISOString(), holder, updated_at: now.toISOString() };
  const taken = await db.from('integration_locks').update(values).eq('name', NAME).lt('locked_until', now.toISOString()).select('name');
  if (taken.error) throw new Error(`Supabase integration_locks failed (${taken.error.code || 'network'})`);
  let ok = (taken.data ?? []).length === 1;
  if (!ok) {
    // First run ever: create the row. A unique violation means another run holds it.
    const ins = await db.from('integration_locks').insert({ name: NAME, ...values }).select('name');
    if (ins.error && ins.error.code !== '23505') throw new Error(`Supabase integration_locks failed (${ins.error.code || 'network'})`);
    ok = !ins.error && (ins.data ?? []).length === 1;
  }
  if (!ok) return null;
  return {
    release: async () => {
      // Released = already expired: one second in the past, so a run starting within the same millisecond
      // (acquire requires locked_until < now) is not mistaken for a concurrent one.
      const at = Date.now();
      await db
        .from('integration_locks')
        .update({ locked_until: new Date(at - 1000).toISOString(), holder: null, updated_at: new Date(at).toISOString() })
        .eq('name', NAME)
        .eq('holder', holder);
    },
  };
}
